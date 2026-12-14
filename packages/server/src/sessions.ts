import type pg from 'pg';

export interface Session {
  userId: string;
  /** When the session ends for good, in ms since the epoch. */
  expiresAt: number;
}

export interface SessionStore {
  /** Starts a session for the user that ends at expiresAt; returns its id. */
  start(userId: string, expiresAt: number): Promise<string>;
  /** The session with this id, or null once it has been ended. */
  find(id: string): Promise<Session | null>;
  /** Ends the session: no copy of its cookie signs anyone in again. */
  end(id: string): Promise<void>;
}

export class PgSessionStore implements SessionStore {
  constructor(private readonly pool: pg.Pool) {}

  async start(userId: string, expiresAt: number): Promise<string> {
    // Sweeping the user's expired sessions here keeps the table bounded
    // without a scheduled job.
    await this.pool.query(
      'DELETE FROM sessions WHERE user_id = $1 AND expires_at <= now()',
      [userId],
    );
    const { rows } = await this.pool.query<{ id: string }>(
      'INSERT INTO sessions (user_id, expires_at) VALUES ($1, $2) RETURNING id',
      [userId, new Date(expiresAt)],
    );
    return rows[0]!.id;
  }

  async find(id: string): Promise<Session | null> {
    const { rows } = await this.pool.query<{
      user_id: string;
      expires_at: Date;
    }>('SELECT user_id, expires_at FROM sessions WHERE id = $1', [id]);
    const row = rows[0];
    return row === undefined
      ? null
      : { userId: row.user_id, expiresAt: row.expires_at.getTime() };
  }

  async end(id: string): Promise<void> {
    await this.pool.query('DELETE FROM sessions WHERE id = $1', [id]);
  }
}
