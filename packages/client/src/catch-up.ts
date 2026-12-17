import {
  catchUp,
  realToSimMs,
  type GameEvent,
  type Registry,
  type World,
} from '@kith/engine';

export interface CaughtUp {
  readonly world: World;
  readonly events: readonly GameEvent[];
  readonly since: number;
  /** Whether the stretch was long enough for the homecoming overlay, as the v2.2 prototype judged it. */
  readonly homecoming: boolean;
}

const HOMECOMING_MS = 20 * 60_000;
/**
 * Caps how much real time a single open simulates, so a save left for
 * months doesn't block the page for minutes stepping through all of it.
 * 7 days is the engine's own validated "quick" budget (see
 * packages/content/src/catch-up.budget.test.ts).
 */
const MAX_AWAY_REAL_MS = 7 * 24 * 60 * 60_000;

/**
 * Simulates the stretch between `lastSeenMs` and `nowMs` (capped at
 * `MAX_AWAY_REAL_MS`) with the engine's own logic (no Claude fallback), or
 * `null` when there's nothing to catch up: no `lastSeenMs` (a save from
 * before this existed, or an unreadable one), or none has passed.
 */
export function catchUpOnOpen(
  world: World,
  registry: Registry,
  lastSeenMs: number | undefined,
  nowMs: number,
): CaughtUp | null {
  if (lastSeenMs === undefined || !Number.isFinite(lastSeenMs)) return null;
  const realMs = Math.min(nowMs - lastSeenMs, MAX_AWAY_REAL_MS);
  const away = realToSimMs(world.clock, realMs);
  if (away <= 0) return null;
  const since = world.clock.simTime;
  const result = catchUp(world, registry, since + away);
  return {
    world: result.world,
    events: result.events,
    since,
    homecoming: away > HOMECOMING_MS,
  };
}
