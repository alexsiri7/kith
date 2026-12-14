import fp from 'fastify-plugin';
import type pg from 'pg';
import { sessionCookie } from './auth.js';
import type { PrototypeState } from './prototype-worlds.js';

/** Everything Kith keeps about a player, as they download it. */
export interface AccountData {
  exportedAt: string;
  account: { email: string; displayName: string; signedUpAt: string };
  world: {
    state: PrototypeState | null;
    version: number;
    updatedAt: string;
  } | null;
  /** Without their ids: those are credentials, not information about the player. */
  sessions: { startedAt: string; endsAt: string }[];
  /** Oldest first. */
  mindCalls: {
    calledAt: string;
    model: string;
    inputTokens: number;
    outputTokens: number;
    costMicrodollars: number;
  }[];
}

export interface AccountStore {
  /** Everything Kith keeps about the player. */
  export(userId: string): Promise<AccountData>;
  /**
   * Deletes the player's account and everything keyed to it. Calls made this
   * month stay, under a nameless row, until `prune` drops them, so they still
   * count toward the monthly cap.
   */
  erase(userId: string): Promise<void>;
  /** Drops mind calls from before this month and the erased accounts left with none. */
  prune(): Promise<void>;
}

const startOfMonth = `date_trunc('month', now(), 'UTC')`;

// Every live account has a Google subject: sign-in always sets it, and erasure
// is the only thing that clears it.
const erasedWithoutCalls = `
  SELECT id FROM users
  WHERE google_subject IS NULL
    AND NOT EXISTS (SELECT 1 FROM mind_calls WHERE owner_id = users.id)`;

export class PgAccountStore implements AccountStore {
  constructor(private readonly pool: pg.Pool) {}

  async export(userId: string): Promise<AccountData> {
    const [account, worlds, sessions, mindCalls] = await Promise.all([
      this.pool.query<{
        email: string;
        display_name: string;
        created_at: Date;
      }>('SELECT email, display_name, created_at FROM users WHERE id = $1', [
        userId,
      ]),
      this.pool.query<{
        state: PrototypeState | null;
        version: number;
        updated_at: Date;
      }>(
        'SELECT state, version, updated_at FROM prototype_worlds WHERE owner_id = $1',
        [userId],
      ),
      this.pool.query<{ created_at: Date; expires_at: Date }>(
        'SELECT created_at, expires_at FROM sessions WHERE user_id = $1 ORDER BY created_at',
        [userId],
      ),
      this.pool.query<{
        called_at: Date;
        model: string;
        input_tokens: number;
        output_tokens: number;
        cost_microdollars: string;
      }>(
        `SELECT called_at, model, input_tokens, output_tokens, cost_microdollars
         FROM mind_calls WHERE owner_id = $1 ORDER BY called_at, id`,
        [userId],
      ),
    ]);
    const user = account.rows[0]!;
    const world = worlds.rows[0];
    return {
      exportedAt: new Date().toISOString(),
      account: {
        email: user.email,
        displayName: user.display_name,
        signedUpAt: user.created_at.toISOString(),
      },
      world:
        world === undefined
          ? null
          : {
              state: world.state,
              version: world.version,
              updatedAt: world.updated_at.toISOString(),
            },
      sessions: sessions.rows.map((row) => ({
        startedAt: row.created_at.toISOString(),
        endsAt: row.expires_at.toISOString(),
      })),
      mindCalls: mindCalls.rows.map((row) => ({
        calledAt: row.called_at.toISOString(),
        model: row.model,
        inputTokens: row.input_tokens,
        outputTokens: row.output_tokens,
        // bigint comes back as text; a month's spend is far below 2^53.
        costMicrodollars: Number(row.cost_microdollars),
      })),
    };
  }

  async erase(userId: string): Promise<void> {
    await this.transaction(async (client) => {
      await client.query(
        `UPDATE users SET google_subject = NULL, email = '', display_name = ''
         WHERE id = $1`,
        [userId],
      );
      await client.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
      await client.query('DELETE FROM prototype_worlds WHERE owner_id = $1', [
        userId,
      ]);
      await client.query('DELETE FROM worlds WHERE owner_id = $1', [userId]);
      await client.query(
        `DELETE FROM mind_calls WHERE owner_id = $1 AND called_at < ${startOfMonth}`,
        [userId],
      );
      await client.query(
        `DELETE FROM users WHERE id = $1
         AND NOT EXISTS (SELECT 1 FROM mind_calls WHERE owner_id = $1)`,
        [userId],
      );
    });
  }

  async prune(): Promise<void> {
    await this.transaction(async (client) => {
      await client.query(
        `DELETE FROM mind_calls WHERE called_at < ${startOfMonth}`,
      );
      // An erased account only has these if a request raced its erasure, such
      // as a sign-in that started a session just after it.
      await client.query(
        `DELETE FROM sessions WHERE user_id IN (${erasedWithoutCalls})`,
      );
      await client.query(
        `DELETE FROM prototype_worlds WHERE owner_id IN (${erasedWithoutCalls})`,
      );
      await client.query(
        `DELETE FROM worlds WHERE owner_id IN (${erasedWithoutCalls})`,
      );
      await client.query(
        `DELETE FROM users WHERE id IN (${erasedWithoutCalls})`,
      );
    });
  }

  private async transaction(
    work: (client: pg.PoolClient) => Promise<void>,
  ): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await work(client);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}

/**
 * `GET /api/account` downloads everything Kith keeps about the signed-in
 * player; `DELETE /api/account` erases it and signs them out on every device.
 */
export const accountApi = fp<{ accounts: AccountStore }>(
  async (app, { accounts }) => {
    // auth answers 401 to /api/ requests without a session, so userId is set.
    app.get('/api/account', async (request, reply) => {
      const data = await accounts.export(request.userId!);
      return reply
        .header('content-disposition', 'attachment; filename="kith-data.json"')
        .header('cache-control', 'no-store')
        .send(data);
    });

    app.delete('/api/account', async (request, reply) => {
      await accounts.erase(request.userId!);
      return reply.clearCookie(sessionCookie, { path: '/' }).code(204).send();
    });
  },
);
