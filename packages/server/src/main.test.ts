import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerOptions } from './index.js';
import { defaultModel } from './mind-pricing.js';

const validEnv = {
  DATABASE_URL: 'postgres://kith:kith@localhost:5432/kith',
  LLM_API_KEY: 'test-key',
  APP_ORIGIN: 'http://localhost:3000',
  SESSION_SECRET: 'test-session-secret-0123456789abcdef',
  GOOGLE_CLIENT_ID: 'test-google-client-id',
  GOOGLE_CLIENT_SECRET: 'test-google-client-secret',
};

describe('server entrypoint', () => {
  const listen = vi.fn();
  const buildServer = vi.fn<(options: ServerOptions) => unknown>(() => ({
    listen,
    addHook: vi.fn(),
    log: { error: vi.fn() },
  }));
  const prune = vi.fn(() => Promise.resolve());
  const query = vi.fn();
  const poolConfigs: unknown[] = [];
  const startSentry = vi.fn();

  beforeEach(() => {
    vi.doMock('./index.js', () => ({ buildServer }));
    vi.doMock('./accounts.js', () => ({
      PgAccountStore: class {
        prune = prune;
      },
    }));
    vi.doMock('./sentry.js', () => ({ startSentry }));
    vi.doMock('pg', () => ({
      default: {
        Pool: class {
          query = query;
          end = vi.fn();
          constructor(config: unknown) {
            poolConfigs.push(config);
          }
        },
      },
    }));
    for (const [name, value] of Object.entries(validEnv)) {
      vi.stubEnv(name, value);
    }
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.doUnmock('./index.js');
    vi.doUnmock('./accounts.js');
    vi.doUnmock('./sentry.js');
    vi.doUnmock('pg');
    vi.resetModules();
    listen.mockReset();
    buildServer.mockClear();
    prune.mockClear();
    startSentry.mockClear();
    query.mockReset();
    poolConfigs.length = 0;
  });

  it('listens on PORT on all interfaces', async () => {
    vi.stubEnv('PORT', '4321');

    await import('./main.js');

    expect(listen).toHaveBeenCalledWith({ port: 4321, host: '0.0.0.0' });
  });

  it('prunes accounts once it is listening', async () => {
    await import('./main.js');

    expect(prune).toHaveBeenCalledOnce();
    expect(prune.mock.invocationCallOrder[0]).toBeGreaterThan(
      listen.mock.invocationCallOrder[0]!,
    );
  });

  it('falls back to port 3000 when PORT is unset', async () => {
    vi.stubEnv('PORT', undefined);

    await import('./main.js');

    expect(listen).toHaveBeenCalledWith({ port: 3000, host: '0.0.0.0' });
  });

  it('starts Sentry with SENTRY_DSN before building the app', async () => {
    vi.stubEnv('SENTRY_DSN', 'https://public@sentry.example/1');

    await import('./main.js');

    expect(startSentry).toHaveBeenCalledWith(
      'https://public@sentry.example/1',
      process.env,
    );
    expect(startSentry.mock.invocationCallOrder[0]).toBeLessThan(
      buildServer.mock.invocationCallOrder[0]!,
    );
  });

  it('serves the prototype build and the client build', async () => {
    await import('./main.js');

    expect(buildServer).toHaveBeenCalledWith(
      expect.objectContaining({
        gameDir: fileURLToPath(
          new URL('../../../prototype/dist/', import.meta.url),
        ),
        clientDir: expect.stringMatching(/packages[\\/]client[\\/]dist[\\/]?$/),
      }),
    );
  });

  it('thinks through Requesty with the model LLM_MODEL names', async () => {
    vi.stubEnv('LLM_MODEL', defaultModel);

    await import('./main.js');

    expect(buildServer.mock.calls[0]![0].mind.mind.model).toBe(defaultModel);
  });

  it('refuses to start when LLM_MODEL has no list price', async () => {
    vi.stubEnv('LLM_MODEL', 'anthropic/claude-sonnet-5');

    await expect(import('./main.js')).rejects.toThrow(
      'LLM_MODEL must be a Requesty model with a list price in mind-pricing.ts',
    );
    expect(buildServer).not.toHaveBeenCalled();
  });

  it('reports readiness by querying the database', async () => {
    await import('./main.js');
    const { checkDatabase } = buildServer.mock.calls[0]![0];

    query.mockResolvedValueOnce({ rows: [] });
    await checkDatabase();
    expect(query).toHaveBeenCalledWith('SELECT 1');

    const failure = new Error('connection refused');
    query.mockRejectedValueOnce(failure);
    await expect(checkDatabase()).rejects.toBe(failure);
  });

  it('connects to DATABASE_URL over TLS verified against Supabase on Railway', async () => {
    vi.stubEnv('RAILWAY_ENVIRONMENT', 'production');

    await import('./main.js');

    expect(poolConfigs).toEqual([
      expect.objectContaining({
        connectionString: validEnv.DATABASE_URL,
        ssl: { ca: expect.stringContaining('-----BEGIN CERTIFICATE-----') },
      }),
    ]);
  });

  for (const port of ['', 'abc', '-1', '0', '3.5', '65536']) {
    it(`refuses to listen when PORT is ${JSON.stringify(port)}`, async () => {
      vi.stubEnv('PORT', port);

      await expect(import('./main.js')).rejects.toThrow(
        `PORT must be an integer from 1 to 65535, got "${port}"`,
      );
      expect(listen).not.toHaveBeenCalled();
    });
  }

  it('refuses to start when DATABASE_URL is unset', async () => {
    vi.stubEnv('DATABASE_URL', undefined);

    await expect(import('./main.js')).rejects.toThrow(
      'DATABASE_URL must be set',
    );
    expect(buildServer).not.toHaveBeenCalled();
    expect(listen).not.toHaveBeenCalled();
  });
});
