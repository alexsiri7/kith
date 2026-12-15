import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PgAccountStore } from './accounts.js';
import { sessionCookie } from './auth.js';
import { buildServer } from './index.js';
import { migrateDatabase } from './migrations.js';
import { defaultModel } from './mind-pricing.js';
import type { MindOptions } from './mind-service.js';
import { PgMindUsage } from './mind-usage.js';
import { PgPrototypeWorldStore } from './prototype-worlds.js';
import { PgSessionStore } from './sessions.js';
import { PgUserStore } from './users.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
if (databaseUrl === undefined && process.env.CI !== undefined) {
  throw new Error('TEST_DATABASE_URL must be set in CI');
}

const appOrigin = 'https://kith.example';
const day = 24 * 60 * 60 * 1000;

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

describe.skipIf(databaseUrl === undefined)('accounts', () => {
  const schema = `test_${randomUUID().replaceAll('-', '')}`;
  let admin: pg.Pool;
  let pool: pg.Pool;
  let users: PgUserStore;
  let sessions: PgSessionStore;
  let worlds: PgPrototypeWorldStore;
  let accounts: PgAccountStore;
  let app: FastifyInstance;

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
    worlds = new PgPrototypeWorldStore(pool);
    accounts = new PgAccountStore(pool);
    app = buildServer({
      checkDatabase: async () => undefined,
      logger: false,
      auth: {
        appOrigin,
        sessionSecret: 's'.repeat(32),
        google: {
          authorizationUrl: () => 'https://google.test/auth',
          identify: () => Promise.reject(new Error('not signing in here')),
        },
        users,
        sessions,
      },
      worlds,
      accounts,
      mind: noMind,
    });
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    await admin?.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin?.end();
  });

  async function newPlayer(subject = randomUUID()) {
    return users.signIn({
      subject,
      email: `${subject}@kith.example`,
      displayName: 'Player',
    });
  }

  const thisMonth = 'now()';
  const lastMonth = `date_trunc('month', now(), 'UTC') - interval '1 day'`;

  async function call(
    ownerId: string,
    when: string,
    costMicrodollars = 1_000,
  ): Promise<void> {
    await pool.query(
      `INSERT INTO mind_calls
         (owner_id, called_at, model, input_tokens, output_tokens, cost_microdollars)
       VALUES ($1, ${when}, $2, 10, 20, $3)`,
      [ownerId, defaultModel, costMicrodollars],
    );
  }

  async function engineWorld(ownerId: string): Promise<string> {
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO worlds (owner_id, name, version, schema_version, sim_time, seed)
       VALUES ($1, 'Garden', 1, 1, 0, 1) RETURNING id`,
      [ownerId],
    );
    await pool.query(
      `INSERT INTO world_snapshots (world_id, version, sim_time, state)
       VALUES ($1, 1, 0, '{}')`,
      [rows[0]!.id],
    );
    return rows[0]!.id;
  }

  async function count(table: string, column: string, id: string) {
    const { rows } = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM ${table} WHERE ${column} = $1`,
      [id],
    );
    return rows[0]!.n;
  }

  async function user(id: string) {
    const { rows } = await pool.query<{
      google_subject: string | null;
      email: string;
      display_name: string;
    }>('SELECT google_subject, email, display_name FROM users WHERE id = $1', [
      id,
    ]);
    return rows[0];
  }

  it("exports the player's account, world, sessions and mind calls, and nothing of another player's", async () => {
    const subject = randomUUID();
    const player = await newPlayer(subject);
    const other = await newPlayer();
    await worlds.save(player, 0, { coins: 1 });
    await sessions.start(player, Date.now() + day);
    await call(player, lastMonth, 2_000);
    await call(player, thisMonth, 3_000);
    await worlds.save(other, 0, { coins: 9 });
    await sessions.start(other, Date.now() + day);
    await call(other, thisMonth);

    const data = await accounts.export(player);

    expect(data.account).toEqual({
      email: `${subject}@kith.example`,
      displayName: 'Player',
      signedUpAt: expect.any(String),
    });
    expect(data.world).toEqual({
      state: { coins: 1 },
      version: 1,
      updatedAt: expect.any(String),
    });
    expect(data.sessions).toEqual([
      { startedAt: expect.any(String), endsAt: expect.any(String) },
    ]);
    expect(data.mindCalls.map((c) => c.costMicrodollars)).toEqual([
      2_000, 3_000,
    ]);
    expect(data.mindCalls[0]).toEqual({
      calledAt: expect.any(String),
      model: defaultModel,
      inputTokens: 10,
      outputTokens: 20,
      costMicrodollars: 2_000,
    });
  });

  it('exports no world for a player who never saved one', async () => {
    const player = await newPlayer();
    expect((await accounts.export(player)).world).toBeNull();
  });

  it("erases the player's sessions, worlds and the account itself when they made no calls this month", async () => {
    const player = await newPlayer();
    const other = await newPlayer();
    await worlds.save(player, 0, { coins: 1 });
    await sessions.start(player, Date.now() + day);
    const world = await engineWorld(player);
    await call(player, lastMonth);
    await worlds.save(other, 0, { coins: 9 });
    await sessions.start(other, Date.now() + day);

    await accounts.erase(player);

    expect(await user(player)).toBeUndefined();
    expect(await count('sessions', 'user_id', player)).toBe(0);
    expect(await count('prototype_worlds', 'owner_id', player)).toBe(0);
    expect(await count('worlds', 'owner_id', player)).toBe(0);
    expect(await count('world_snapshots', 'world_id', world)).toBe(0);
    expect(await count('mind_calls', 'owner_id', player)).toBe(0);
    expect(await user(other)).toBeDefined();
    expect(await count('sessions', 'user_id', other)).toBe(1);
    expect((await worlds.load(other)).state).toEqual({ coins: 9 });
  });

  it('erasing a player with calls this month leaves a nameless account whose calls still count toward the monthly cap', async () => {
    const player = await newPlayer();
    const other = await newPlayer();
    await call(player, lastMonth);
    await call(player, thisMonth, 5_000_000);

    await accounts.erase(player);

    expect(await user(player)).toEqual({
      google_subject: null,
      email: '',
      display_name: '',
    });
    expect(await count('mind_calls', 'owner_id', player)).toBe(1);
    const usage = new PgMindUsage(pool);
    expect(
      await usage.mayThink(other, { dailyCalls: 100, monthlySpendUsd: 5 }),
    ).toBe(false);
  });

  it('starts a new account with no world when the player signs in again after erasing', async () => {
    const subject = randomUUID();
    const player = await newPlayer(subject);
    await worlds.save(player, 0, { coins: 1 });
    await call(player, thisMonth);

    await accounts.erase(player);
    const again = await newPlayer(subject);

    expect(again).not.toBe(player);
    expect(await worlds.load(again)).toEqual({ state: null, version: 0 });
  });

  it('covers every table that references users', async () => {
    const { rows } = await pool.query<{ table: string }>(
      `SELECT conrelid::regclass::text AS table FROM pg_constraint
       WHERE confrelid = 'users'::regclass AND contype = 'f'`,
    );
    expect(
      rows.map((row) => row.table).sort(),
      'A new table keyed to users: extend PgAccountStore.erase, prune and export to cover it',
    ).toEqual(['mind_calls', 'prototype_worlds', 'sessions', 'worlds']);
  });

  it('prunes last month’s calls and the erased accounts left without calls, and keeps everything else', async () => {
    const live = await newPlayer();
    await call(live, lastMonth);
    const goneAtPrune = await newPlayer();
    await call(goneAtPrune, thisMonth);
    await accounts.erase(goneAtPrune);
    await pool.query(
      `UPDATE mind_calls SET called_at = ${lastMonth} WHERE owner_id = $1`,
      [goneAtPrune],
    );
    const keptErased = await newPlayer();
    await call(keptErased, thisMonth);
    await accounts.erase(keptErased);

    await accounts.prune();

    expect(await count('mind_calls', 'owner_id', live)).toBe(0);
    expect(await user(live)).toBeDefined();
    expect(await user(goneAtPrune)).toBeUndefined();
    expect(await count('mind_calls', 'owner_id', keptErased)).toBe(1);
    expect(await user(keptErased)).toBeDefined();
  });

  it('prunes a session started for an account after it was erased', async () => {
    const player = await newPlayer();
    await call(player, thisMonth);
    await accounts.erase(player);
    await pool.query(
      `INSERT INTO sessions (user_id, expires_at) VALUES ($1, now() + interval '1 day')`,
      [player],
    );
    await pool.query(
      `UPDATE mind_calls SET called_at = ${lastMonth} WHERE owner_id = $1`,
      [player],
    );

    await accounts.prune();

    expect(await count('sessions', 'user_id', player)).toBe(0);
    expect(await count('mind_calls', 'owner_id', player)).toBe(0);
    expect(await user(player)).toBeUndefined();
  });

  describe('/api/account', () => {
    async function signedIn() {
      const subject = randomUUID();
      const userId = await newPlayer(subject);
      const sessionId = await sessions.start(userId, Date.now() + day);
      return {
        subject,
        userId,
        cookies: {
          [sessionCookie]: app.signCookie(`${sessionId}:${Date.now() + day}`),
        },
      };
    }

    it("downloads the player's data", async () => {
      const { subject, cookies } = await signedIn();
      const res = await app.inject({
        method: 'GET',
        url: '/api/account',
        cookies,
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-disposition']).toBe(
        'attachment; filename="kith-data.json"',
      );
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.json().account.email).toBe(`${subject}@kith.example`);
    });

    it('erases the account and signs the player out', async () => {
      const { userId, cookies } = await signedIn();
      const res = await app.inject({
        method: 'DELETE',
        url: '/api/account',
        cookies,
        headers: { origin: appOrigin },
      });
      expect(res.statusCode).toBe(204);
      expect(
        res.cookies.find((cookie) => cookie.name === sessionCookie)?.value,
      ).toBe('');
      expect(await user(userId)).toBeUndefined();

      const after = await app.inject({
        method: 'GET',
        url: '/api/world',
        cookies,
      });
      expect(after.statusCode).toBe(401);
    });
  });
});
