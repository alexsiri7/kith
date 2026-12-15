import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import fastifyRateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, {
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
  type FastifyServerOptions,
} from 'fastify';
import { accountApi, type AccountStore } from './accounts.js';
import { auth, publicRoute, type AuthOptions } from './auth.js';
import { clientMountPath } from './client-mount.js';
import type { MindOptions } from './mind-service.js';
import { mindApi } from './mind.js';
import { worldApi, type PrototypeWorldStore } from './prototype-worlds.js';

/**
 * The files `prototype/build.js` writes beside the pages so the game installs
 * as an app, as it lists them in the build's `app-files.json`.
 */
export function readAppFiles(gameDir: string): string[] {
  const files: unknown = JSON.parse(
    readFileSync(join(gameDir, 'app-files.json'), 'utf8'),
  );
  if (
    !Array.isArray(files) ||
    !files.every(
      (file): file is string =>
        typeof file === 'string' && /^[\w.-]+$/.test(file),
    )
  ) {
    throw new Error(`${gameDir}/app-files.json is not a list of file names`);
  }
  return files;
}

/**
 * Sent on every response Fastify builds a reply for. Replies written before
 * that — Fastify's own 503 while it closes, and the errors Node or
 * Fastify write straight to the socket for a request they refuse to route
 * (unparseable, oversized, missing Host, unknown Expect, timed out) — go
 * without; no page is served that way. The policy leaves scripts and styles
 * unrestricted: the game's pages still run inline scripts.
 */
const securityHeaders = {
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'content-security-policy':
    "frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
} as const;

function stampHeaders(
  request: FastifyRequest,
  reply: FastifyReply,
): FastifyReply {
  return reply.header('x-request-id', request.id).headers(securityHeaders);
}

/**
 * Requests a signed-in player may make to `/api/` a minute, across all their
 * devices.
 */
export const apiRequestsPerMinute = 120;

/** Requests one address may make to `/auth/` a minute. */
export const authRequestsPerMinute = 60;

function limitedGroup(request: FastifyRequest): 'api' | 'auth' | undefined {
  const url = request.routeOptions.url ?? '';
  if (url.startsWith('/api/')) return 'api';
  if (url.startsWith('/auth/')) return 'auth';
  return undefined;
}

export interface ServerOptions {
  checkDatabase: () => Promise<unknown>;
  auth: AuthOptions;
  worlds: PrototypeWorldStore;
  accounts: AccountStore;
  mind: MindOptions;
  /**
   * The built v2.2 prototype. `/` serves its game to signed-in players and
   * its welcome page to everyone else; the files its `app-files.json` lists are
   * served to everyone.
   */
  gameDir?: string;
  /** The new client's build, served under `clientMountPath`. */
  clientDir?: string;
  /** Defaults to logging JSON lines to stdout. */
  logger?: Exclude<FastifyServerOptions['logger'], true>;
}

// Fastify's own request summary logs the query string, which carries
// Google's sign-in code and state, and the visitor's address.
const requestSummary = (request: FastifyRequest) => ({
  method: request.method,
  url: request.url.replace(/\?.*/s, ''),
});

function loggerOptions(
  logger: ServerOptions['logger'] = {},
): NonNullable<ServerOptions['logger']> {
  if (logger === false) return false;
  return {
    ...logger,
    serializers: { ...logger.serializers, req: requestSummary },
  };
}

export function buildServer(options: ServerOptions): FastifyInstance {
  const app = Fastify({
    logger: loggerOptions(options.logger),
    // Honour an upstream id so logs correlate across proxies.
    requestIdHeader: 'x-request-id',
    // Railway's proxy is the only hop in front of us: trust the address it
    // forwards, not the ones a client writes before it.
    trustProxy: (_address: string, hop: number) => hop === 0,
    genReqId: () => randomUUID(),
    // Malformed URLs are answered before any hook runs.
    frameworkErrors: (error, request, reply) => {
      stampHeaders(request, reply)
        .code(error.statusCode ?? 500)
        .send(error);
    },
  });
  app.addHook('onRequest', async (request, reply) => {
    stampHeaders(request, reply);
  });
  // Its hook runs per route, after auth's: an /api/ request is counted
  // against the signed-in player, and one without a session is refused
  // before it counts.
  app.register(fastifyRateLimit, {
    timeWindow: '1 minute',
    allowList: (request) => limitedGroup(request) === undefined,
    keyGenerator: (request) =>
      limitedGroup(request) === 'api'
        ? `player:${request.userId}`
        : `ip:${request.ip}`,
    max: (request) =>
      limitedGroup(request) === 'api'
        ? apiRequestsPerMinute
        : authRequestsPerMinute,
  });
  app.register(auth, options.auth);
  app.register(worldApi, { worlds: options.worlds });
  app.register(accountApi, { accounts: options.accounts });
  app.register(mindApi, options.mind);

  app.get('/healthz', publicRoute, () => ({ status: 'ok' }));
  app.get('/readyz', publicRoute, async (request, reply) => {
    try {
      await options.checkDatabase();
      return { status: 'ready' };
    } catch (err) {
      request.log.warn({ err }, 'database unreachable');
      return reply.code(503).send({ status: 'unavailable' });
    }
  });

  const uncached = { cacheControl: false, lastModified: false, etag: false };
  if (options.gameDir !== undefined) {
    app.register(fastifyStatic, {
      root: options.gameDir,
      serve: false,
      ...uncached,
    });
    app.get('/', publicRoute, (request, reply) =>
      reply.sendFile(request.userId === null ? 'welcome.html' : 'kith.html'),
    );
    for (const file of readAppFiles(options.gameDir)) {
      app.get(`/${file}`, publicRoute, (_request, reply) =>
        reply.sendFile(file),
      );
    }
  }
  if (options.clientDir !== undefined) {
    const clientDir = options.clientDir;
    app.register(async (client) => {
      // @fastify/static takes no route config, so its routes are marked here.
      client.addHook('onRoute', (route) => {
        route.config = { ...route.config, ...publicRoute.config };
      });
      await client.register(fastifyStatic, {
        root: clientDir,
        prefix: clientMountPath,
        redirect: true,
        // Nothing sends files by hand, and a second reply.sendFile decoration
        // would clash with the game's.
        decorateReply: false,
        ...uncached,
      });
    });
  }
  return app;
}
