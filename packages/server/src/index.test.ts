import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import type { AccountStore } from './accounts.js';
import { sessionCookie } from './auth.js';
import { clientMountPath } from './client-mount.js';
import type { IdentityProvider } from './google.js';
import {
  apiRequestsPerMinute,
  authRequestsPerMinute,
  buildServer,
  readAppFiles,
  type ServerOptions,
} from './index.js';
import { defaultModel } from './mind-pricing.js';
import type { MindOptions } from './mind-service.js';
import type { PrototypeWorldStore } from './prototype-worlds.js';

const unusedGoogle: IdentityProvider = {
  authorizationUrl: () => 'https://google.test/auth',
  identify: () => Promise.reject(new Error('not signing in here')),
};

const noAccounts: AccountStore = {
  export: () => Promise.reject(new Error('no accounts here')),
  erase: () => Promise.reject(new Error('no accounts here')),
  prune: () => Promise.reject(new Error('no accounts here')),
};

const noWorlds: PrototypeWorldStore = {
  load: () => Promise.reject(new Error('no worlds here')),
  save: () => Promise.reject(new Error('no worlds here')),
  erase: () => Promise.reject(new Error('no worlds here')),
};

const noMind: MindOptions = {
  mind: {
    model: defaultModel,
    think: () => Promise.reject(new Error('no mind here')),
  },
  usage: {
    mayThink: () => Promise.reject(new Error('no mind here')),
    reserve: () => Promise.reject(new Error('no mind here')),
    settle: () => Promise.reject(new Error('no mind here')),
    release: () => Promise.reject(new Error('no mind here')),
  },
  limits: { dailyCalls: 0, monthlySpendUsd: 0 },
};

const day = 24 * 60 * 60 * 1000;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('server', () => {
  let app: FastifyInstance | undefined;
  const dirs: string[] = [];

  afterEach(async () => {
    await app?.close();
    app = undefined;
    for (const dir of dirs.splice(0)) await rm(dir, { recursive: true });
  });

  function build(options: Partial<ServerOptions> = {}): FastifyInstance {
    app = buildServer({
      checkDatabase: async () => undefined,
      logger: false,
      auth: {
        appOrigin: 'https://kith.example',
        sessionSecret: 's'.repeat(32),
        google: unusedGoogle,
        users: { signIn: () => Promise.reject(new Error('no users here')) },
        sessions: {
          start: () => Promise.reject(new Error('no sessions here')),
          find: () => Promise.reject(new Error('no sessions here')),
          end: () => Promise.reject(new Error('no sessions here')),
        },
      },
      worlds: noWorlds,
      accounts: noAccounts,
      mind: noMind,
      ...options,
    });
    return app;
  }

  it('reports liveness on /healthz', async () => {
    const res = await build().inject({ method: 'GET', url: '/healthz' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
  });

  it('no longer serves /health', async () => {
    const res = await build().inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(404);
  });

  it('reports ready when the database is reachable', async () => {
    const res = await build().inject({ method: 'GET', url: '/readyz' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ready' });
  });

  it('reports unavailable when the database is unreachable', async () => {
    const res = await build({
      checkDatabase: () => Promise.reject(new Error('connection refused')),
    }).inject({ method: 'GET', url: '/readyz' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ status: 'unavailable' });
  });

  it('echoes an incoming request id', async () => {
    const res = await build().inject({
      method: 'GET',
      url: '/healthz',
      headers: { 'x-request-id': 'upstream-id' },
    });
    expect(res.headers['x-request-id']).toBe('upstream-id');
  });

  it('generates a UUID request id when none is sent', async () => {
    const res = await build().inject({ method: 'GET', url: '/healthz' });
    expect(res.headers['x-request-id']).toMatch(uuid);
  });

  it('sends the security headers on every response', async () => {
    const server = build({
      gameDir: await staticDir({
        'welcome.html': '<p>kith-welcome</p>',
        'app-files.json': '[]',
      }),
    });
    // `/api/world` is refused by auth's hook; `/%zz` by Fastify's URL parser.
    for (const url of ['/', '/healthz', '/nowhere', '/api/world', '/%zz']) {
      const res = await server.inject({ method: 'GET', url });
      expect(res.headers, url).toMatchObject({
        'strict-transport-security': 'max-age=31536000; includeSubDomains',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'same-origin',
      });
      const policy = String(res.headers['content-security-policy']);
      for (const directive of [
        "frame-ancestors 'none'",
        "object-src 'none'",
        "base-uri 'none'",
      ]) {
        expect(policy, url).toContain(directive);
      }
      expect(policy, url).not.toMatch(/script-src|style-src|default-src/);
    }
  });

  it('logs JSON lines tagged with the request id', async () => {
    const lines: string[] = [];
    await build({
      logger: { stream: { write: (line: string) => lines.push(line) } },
    }).inject({
      method: 'GET',
      url: '/healthz',
      headers: { 'x-request-id': 'test-id' },
    });
    const entries = lines.map((line) => JSON.parse(line) as { reqId?: string });
    expect(entries.some((entry) => entry.reqId === 'test-id')).toBe(true);
  });

  it('logs requests without their query string or the visitor address', async () => {
    const lines: string[] = [];
    await build({
      logger: { stream: { write: (line: string) => lines.push(line) } },
    }).inject({
      method: 'GET',
      url: '/auth/google/callback?code=secret-code&state=secret-state',
      remoteAddress: '203.0.113.7',
    });
    const log = lines.join('');
    expect(log).toContain('/auth/google/callback');
    for (const secret of ['secret-code', 'secret-state', '203.0.113.7']) {
      expect(log).not.toContain(secret);
    }
  });

  it('summarises requests without their query string or the visitor address by default', async () => {
    const server = build({ logger: undefined });
    let summary: unknown;
    server.addHook('onResponse', async (request) => {
      const serializers = (
        request.log as unknown as Record<
          symbol,
          Record<string, (value: unknown) => unknown>
        >
      )[Symbol.for('pino.serializers')];
      summary = serializers?.req?.(request);
    });
    await server.inject({
      method: 'GET',
      url: '/auth/google/callback?code=secret-code&state=secret-state',
      remoteAddress: '203.0.113.7',
    });
    const logged = JSON.stringify(summary);
    expect(logged).toContain('/auth/google/callback');
    for (const secret of ['secret-code', 'secret-state', '203.0.113.7']) {
      expect(logged).not.toContain(secret);
    }
  });

  async function staticDir(files: Record<string, string>): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), 'kith-static-'));
    dirs.push(dir);
    for (const [file, body] of Object.entries(files)) {
      await writeFile(join(dir, file), body);
    }
    return dir;
  }

  it('serves the welcome page at / and the client at its mount', async () => {
    const server = build({
      gameDir: await staticDir({
        'welcome.html': '<p>kith-welcome</p>',
        'app-files.json': '[]',
      }),
      clientDir: await staticDir({ 'index.html': '<p>kith-client</p>' }),
    });

    const welcome = await server.inject({ method: 'GET', url: '/' });
    expect(welcome.statusCode).toBe(200);
    expect(welcome.headers['content-type']).toMatch(/^text\/html/);
    expect(welcome.body).toContain('kith-welcome');
    expect(welcome.headers).not.toHaveProperty('cache-control');
    expect(welcome.headers).not.toHaveProperty('last-modified');
    expect(welcome.headers).not.toHaveProperty('etag');

    const client = await server.inject({
      method: 'GET',
      url: `${clientMountPath}/`,
    });
    expect(client.statusCode).toBe(200);
    expect(client.headers['content-type']).toMatch(/^text\/html/);
    expect(client.body).toContain('kith-client');
    expect(client.headers).not.toHaveProperty('cache-control');
    expect(client.headers).not.toHaveProperty('last-modified');
    expect(client.headers).not.toHaveProperty('etag');

    const health = await server.inject({ method: 'GET', url: '/healthz' });
    expect(health.json()).toEqual({ status: 'ok' });
  });

  it('serves the installable-app files the build lists to everyone, and no other file of the game', async () => {
    const types = {
      'manifest.webmanifest': /^application\/manifest\+json/,
      'sw.js': /^application\/javascript/,
      'icon-192.png': /^image\/png/,
    };
    const server = build({
      gameDir: await staticDir({
        ...Object.fromEntries(Object.keys(types).map((file) => [file, file])),
        'kith.html': '<p>kith-game</p>',
        'app-files.json': JSON.stringify(Object.keys(types)),
      }),
    });

    for (const [file, type] of Object.entries(types)) {
      const res = await server.inject({ method: 'GET', url: `/${file}` });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toMatch(type);
      expect(res.body).toBe(file);
    }
    for (const file of ['kith.html', 'app-files.json']) {
      const res = await server.inject({ method: 'GET', url: `/${file}` });
      expect(res.statusCode, file).toBe(404);
    }
  });

  it('refuses a game build whose app-files.json names a path', async () => {
    const gameDir = await staticDir({
      'app-files.json': JSON.stringify(['../secret.txt']),
    });
    expect(() => readAppFiles(gameDir)).toThrow(/not a list of file names/);
    expect(() => build({ gameDir })).toThrow(/not a list of file names/);
  });

  it('redirects the bare mount path to the client', async () => {
    const res = await build({
      clientDir: await staticDir({ 'index.html': '<p>kith-client</p>' }),
    }).inject({ method: 'GET', url: clientMountPath });
    expect(res.statusCode).toBe(301);
    expect(res.headers.location).toBe(`${clientMountPath}/`);
  });

  describe('rate limits', () => {
    async function signedIn(): Promise<FastifyInstance> {
      const server = build({
        auth: {
          appOrigin: 'https://kith.example',
          sessionSecret: 's'.repeat(32),
          google: unusedGoogle,
          users: { signIn: () => Promise.reject(new Error('no users here')) },
          // Each session id names its player.
          sessions: {
            start: () => Promise.reject(new Error('no sessions here')),
            find: async (id) => ({ userId: id, expiresAt: Infinity }),
            end: () => Promise.reject(new Error('no sessions here')),
          },
        },
        worlds: {
          ...noWorlds,
          load: async () => ({ state: null, version: 0 }),
        },
      });
      await server.ready();
      return server;
    }

    function loadWorld(server: FastifyInstance, userId: string) {
      return server.inject({
        method: 'GET',
        url: '/api/world',
        cookies: {
          [sessionCookie]: server.signCookie(`${userId}:${Date.now() + day}`),
        },
      });
    }

    it("limits each player's /api/ requests, not other players'", async () => {
      const server = await signedIn();
      for (let i = 0; i < apiRequestsPerMinute; i++) {
        expect((await loadWorld(server, 'pip')).statusCode).toBe(404);
      }
      const refused = await loadWorld(server, 'pip');
      expect(refused.statusCode).toBe(429);
      expect(refused.headers).toHaveProperty('retry-after');
      expect((await loadWorld(server, 'tam')).statusCode).toBe(404);
    });

    it("limits /auth/ by the address Railway's proxy forwards", async () => {
      const server = await signedIn();
      const signIn = (forwardedFor: string) =>
        server.inject({
          method: 'GET',
          url: '/auth/google',
          remoteAddress: '10.0.0.1',
          headers: { 'x-forwarded-for': forwardedFor },
        });
      for (let i = 0; i < authRequestsPerMinute; i++) {
        expect((await signIn(`192.0.2.${i}, 203.0.113.7`)).statusCode).toBe(
          302,
        );
      }
      expect((await signIn('192.0.2.255, 203.0.113.7')).statusCode).toBe(429);
      expect((await signIn('198.51.100.9')).statusCode).toBe(302);
    });

    it("never limits health checks or the game's files", async () => {
      const server = build({
        gameDir: await staticDir({
          'welcome.html': '<p>kith-welcome</p>',
          'app-files.json': '[]',
        }),
      });
      for (let i = 0; i <= apiRequestsPerMinute; i++) {
        for (const url of ['/healthz', '/readyz', '/']) {
          expect((await server.inject({ method: 'GET', url })).statusCode).toBe(
            200,
          );
        }
      }
    });
  });

  it('serves no files without builds', async () => {
    const server = build();
    const welcome = await server.inject({ method: 'GET', url: '/' });
    expect(welcome.statusCode).toBe(404);
    const client = await server.inject({
      method: 'GET',
      url: `${clientMountPath}/`,
    });
    expect(client.statusCode).toBe(404);
  });
});
