// The server runs the same simulation as the browser; these become named
// imports once the packages export something.
import '@kith/engine';
import '@kith/content';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { loadConfig } from './config.js';
import { poolConfig } from './database.js';
import { googleProvider } from './google.js';
import { buildServer } from './index.js';
import { PgMindUsage, requestyMind } from './mind.js';
import { PgPrototypeWorldStore } from './prototype-worlds.js';
import { startSentry } from './sentry.js';
import { PgSessionStore } from './sessions.js';
import { PgUserStore } from './users.js';

const config = loadConfig(process.env);
// Before buildServer, or Sentry never hears of the app's errors.
startSentry(config.sentryDsn, process.env);
const pool = new pg.Pool(poolConfig(config.databaseUrl, process.env));
const app = buildServer({
  checkDatabase: () => pool.query('SELECT 1'),
  auth: {
    appOrigin: config.appOrigin,
    sessionSecret: config.sessionSecret,
    google: googleProvider(config.google),
    users: new PgUserStore(pool),
    sessions: new PgSessionStore(pool),
  },
  worlds: new PgPrototypeWorldStore(pool),
  mind: {
    mind: requestyMind(config.llm),
    usage: new PgMindUsage(pool),
    limits: config.mind,
  },
  // Same relative paths from src/ (tests) and dist/ (image).
  gameDir: fileURLToPath(new URL('../../../prototype/dist/', import.meta.url)),
  clientDir: fileURLToPath(new URL('../../client/dist/', import.meta.url)),
});
app.addHook('onClose', () => pool.end());
// Node as PID 1 in a container ignores SIGTERM unless handled.
process.once('SIGTERM', () => void app.close());
// Railway injects PORT and routes traffic to it on all interfaces.
await app.listen({ port: config.port, host: '0.0.0.0' });
