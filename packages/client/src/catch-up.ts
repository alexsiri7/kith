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
 * Simulates the stretch between `lastSeenMs` and `nowMs` with the engine's
 * own logic (no Claude fallback), or `null` when there's nothing to catch up:
 * no `lastSeenMs` (a save from before this existed), or none has passed.
 */
export function catchUpOnOpen(
  world: World,
  registry: Registry,
  lastSeenMs: number | undefined,
  nowMs: number,
): CaughtUp | null {
  if (lastSeenMs === undefined) return null;
  const away = realToSimMs(world.clock, nowMs - lastSeenMs);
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
