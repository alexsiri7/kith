import type pg from 'pg';
import type { MindCall } from './mind-pricing.js';

export interface MindLimits {
  /** Calls each player's Kith may make a day; 0 turns the mind off. */
  dailyCalls: number;
  /** What all players' calls together may cost a month. */
  monthlySpendUsd: number;
}

/**
 * The Claude calls made so far, which the limits are measured against: a
 * player's calls since midnight UTC, and every player's spend since the 1st of
 * this month, UTC.
 */
export interface MindUsage {
  /** Whether a call for the player would be within the limits now. */
  mayThink(ownerId: string, limits: MindLimits): Promise<boolean>;
  /**
   * Records `held` against the player when a call is within the limits,
   * checking and recording as one step so that calls made together cannot
   * pass a limit. Answers the reservation, or undefined when past a limit.
   */
  reserve(
    ownerId: string,
    limits: MindLimits,
    held: MindCall,
  ): Promise<string | undefined>;
  /** Replaces what a reservation holds with what the call used. */
  settle(reservation: string, call: MindCall): Promise<void>;
  /** Forgets a reservation for a call Claude never answered. */
  release(reservation: string): Promise<void>;
}

// Arbitrary, but fixed: every process reserving calls must agree on it.
export const mindReservationLockKey = 0x6d696e64;

// $1 the player, $2 their daily calls, $3 the monthly cap in microdollars.
const withinLimits = `
  (SELECT count(*) FROM mind_calls
   WHERE owner_id = $1 AND called_at >= date_trunc('day', now(), 'UTC')) < $2
  AND (SELECT coalesce(sum(cost_microdollars), 0) FROM mind_calls
   WHERE called_at >= date_trunc('month', now(), 'UTC')) < $3`;

function limitParams(ownerId: string, limits: MindLimits) {
  return [ownerId, limits.dailyCalls, limits.monthlySpendUsd * 1_000_000];
}

export class PgMindUsage implements MindUsage {
  constructor(private readonly pool: pg.Pool) {}

  async mayThink(ownerId: string, limits: MindLimits): Promise<boolean> {
    const { rows } = await this.pool.query<{ available: boolean }>(
      `SELECT ${withinLimits} AS available`,
      limitParams(ownerId, limits),
    );
    return rows[0]!.available;
  }

  async reserve(
    ownerId: string,
    limits: MindLimits,
    held: MindCall,
  ): Promise<string | undefined> {
    // A call past a limit is refused before it waits for the lock, so players
    // already past theirs never hold up anyone else's reservation.
    if (!(await this.mayThink(ownerId, limits))) return undefined;
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // The monthly cap is shared by every player, so every reservation
      // within the limits waits its turn; each is two indexed reads and a
      // write.
      await client.query('SELECT pg_advisory_xact_lock($1)', [
        mindReservationLockKey,
      ]);
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO mind_calls
           (owner_id, model, input_tokens, output_tokens, cost_microdollars)
         SELECT $1, $4, $5, $6, $7 WHERE ${withinLimits}
         RETURNING id`,
        [
          ...limitParams(ownerId, limits),
          held.model,
          held.inputTokens,
          held.outputTokens,
          held.costMicrodollars,
        ],
      );
      await client.query('COMMIT');
      return rows[0]?.id;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async settle(reservation: string, call: MindCall): Promise<void> {
    await this.pool.query(
      `UPDATE mind_calls
       SET model = $2, input_tokens = $3, output_tokens = $4,
           cost_microdollars = $5
       WHERE id = $1`,
      [
        reservation,
        call.model,
        call.inputTokens,
        call.outputTokens,
        call.costMicrodollars,
      ],
    );
  }

  async release(reservation: string): Promise<void> {
    await this.pool.query('DELETE FROM mind_calls WHERE id = $1', [
      reservation,
    ]);
  }
}
