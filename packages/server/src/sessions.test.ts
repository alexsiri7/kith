import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrateDatabase } from './migrations.js';
import { PgSessionStore } from './sessions.js';
import { PgUserStore } from './users.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
if (databaseUrl === undefined && process.env.CI !== undefined) {
  throw new Error('TEST_DATABASE_URL must be set in CI');
}

const day = 24 * 60 * 60 * 1000;

describe.skipIf(databaseUrl === undefined)('PgSessionStore', () => {
  const schema = `test_${randomUUID().replaceAll('-', '')}`;
  let admin: pg.Pool;
  let pool: pg.Pool;
  let users: PgUserStore;
  let sessions: PgSessionStore;

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: databaseUrl });
    await admin.query(`CREATE SCHEMA ${schema}`);
    pool = new pg.Pool({
      connectionString: databaseUrl,
      options: `-c search_path=${schema}`,
    });
    await migrateDatabase(pool);
    users = new PgUserStore(pool);
    sessions = new PgSessionStore(pool);
  });

  afterAll(async () => {
    await pool?.end();
    await admin?.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin?.end();
  });

  const newPlayer = () =>
    users.signIn({
      subject: randomUUID(),
      email: 'player@kith.example',
      displayName: 'Player',
    });

  it('finds a started session until it is ended', async () => {
    const userId = await newPlayer();
    const expiresAt = Date.parse('2027-10-01T12:00:00.123Z');
    const id = await sessions.start(userId, expiresAt);

    expect(await sessions.find(id)).toEqual({ userId, expiresAt });

    await sessions.end(id);
    expect(await sessions.find(id)).toBeNull();
  });

  it("clears the player's expired sessions when another starts", async () => {
    const player = await newPlayer();
    const other = await newPlayer();
    const expired = await sessions.start(player, Date.now() - day);
    const othersExpired = await sessions.start(other, Date.now() - day);
    const current = await sessions.start(player, Date.now() + day);

    await sessions.start(player, Date.now() + day);

    expect(await sessions.find(expired)).toBeNull();
    expect(await sessions.find(othersExpired)).not.toBeNull();
    expect(await sessions.find(current)).not.toBeNull();
  });
});
