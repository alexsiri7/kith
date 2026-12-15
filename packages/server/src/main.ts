// The server runs the same simulation as the browser; these become named
// imports once the packages export something.
import '@kith/engine';
import '@kith/content';
import { fileURLToPath } from 'node:url';
import * as Sentry from '@sentry/node';
import pg from 'pg';
import { PgAccountStore } from './accounts.js';
import { loadConfig } from './config.js';
import { poolConfig } from './database.js';
import { googleProvider } from './google.js';
import { buildServer } from './index.js';
import { PgMindUsage } from './mind-usage.js';
import { requestyMind } from './requesty.js';
import { PgPrototypeWorldStore } from './prototype-worlds.js';
import { startSentry } from './sentry.js';
import { PgSessionStore } from './sessions.js';
import { PgUserStore } from './users.js';

const config = loadConfig(process.env);
// Before buildServer, or Sentry never hears of the app's errors.
startSentry(config.sentryDsn, process.env);
const pool = new pg.Pool(poolConfig(config.databaseUrl, process.env));
const accounts = new PgAccountStore(pool);
const app = buildServer({
  checkDatabase: () => pool.query('SELECT 1'),
  auth: {
    appOrigin: config.appOrigin,
    sessionSecret: config.sessionSecret,
    previousSessionSecret: config.previousSessionSecret,
    google: googleProvider(config.google),
    users: new PgUserStore(pool),
    sessions: new PgSessionStore(pool),
  },
  worlds: new PgPrototypeWorldStore(pool),
  accounts,
  mind: {
    mind: requestyMind(config.llm),
    usage: new PgMindUsage(pool),
    limits: config.mind,
  },
  // Same relative paths from src/ (tests) and dist/ (image).
  gameDir: fileURLToPath(new URL('../../../prototype/dist/', import.meta.url)),
  clientDir: fileURLToPath(new URL('../../client/dist/', import.meta.url)),
});
// Erased players' last records and last month's mind calls go within the hour.
const prune = () =>
  accounts.prune().catch((err) => {
    app.log.error({ err }, 'Pruning accounts failed');
    Sentry.captureException(err);
  });
const pruning = setInterval(prune, 60 * 60 * 1000);
app.addHook('onClose', () => {
  clearInterval(pruning);
  return pool.end();
});
// Node as PID 1 in a container ignores SIGTERM unless handled.
process.once('SIGTERM', () => void app.close());
// Railway injects PORT and routes traffic to it on all interfaces.
await app.listen({ port: config.port, host: '0.0.0.0' });
void prune();
