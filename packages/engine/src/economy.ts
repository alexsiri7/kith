import { gameTimeParts, simToRealMs } from './clock.js';
import type { Presence } from './step.js';
import type { World } from './world.js';

/** What the player earns for being there. */
export interface EconomyDef {
  /**
   * `coins` for each `everyMs` of real time watched (game time ÷ the clock's
   * scale, as the prototype counted presence), at most `perDay` a game day.
   */
  readonly watching: {
    readonly everyMs: number;
    readonly coins: number;
    readonly perDay: number;
  };
  /**
   * On watching on a later game day than last paid: `coins` for each day
   * since, for at most `days` days.
   */
  readonly allowance: { readonly coins: number; readonly days: number };
}

/**
 * Pays the player for `dtMs` game milliseconds watched, and their allowance
 * on the first watched step of a new game day. An unwatched world, such as
 * one catching up, earns nothing.
 */
export function earn(
  world: World,
  economy: EconomyDef | undefined,
  presence: Presence,
  dtMs: number,
): World {
  if (economy === undefined || !presence.watching) return world;
  const { day } = gameTimeParts(world.clock.simTime);
  const { player } = world;
  const { allowance, watching } = economy;
  const days = Math.min(allowance.days, Math.max(0, day - player.allowanceDay));
  const today =
    player.presence.day === day ? player.presence : { day, ms: 0, coins: 0 };
  const ms = today.ms + simToRealMs(world.clock, dtMs);
  const due = Math.floor(ms / watching.everyMs) * watching.coins;
  const paid = Math.min(due, Math.max(0, watching.perDay - today.coins));
  return {
    ...world,
    player: {
      ...player,
      coins: player.coins + allowance.coins * days + paid,
      allowanceDay: Math.max(day, player.allowanceDay),
      presence: {
        day,
        ms: ms % watching.everyMs,
        coins: today.coins + paid,
      },
    },
  };
}

/** Checks an economy definition. */
export function economyProblems(def: EconomyDef): string[] {
  const problems: string[] = [];
  const { watching, allowance } = def;
  if (!(watching.everyMs > 0)) {
    problems.push(`economy pays watching every invalid ${watching.everyMs} ms`);
  }
  const amounts = [
    watching.coins,
    watching.perDay,
    allowance.coins,
    allowance.days,
  ];
  if (!amounts.every((amount) => amount >= 0)) {
    problems.push('economy has a negative or invalid amount');
  }
  return problems;
}
