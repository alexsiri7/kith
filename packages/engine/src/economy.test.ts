import { describe, expect, it } from 'vitest';
import { GAME_DAY_MS } from './clock.js';
import type { EconomyDef } from './economy.js';
import { createRegistry, type Registry } from './registry.js';
import { catchUp, step, type Presence } from './step.js';
import { createWorld, type World } from './world.js';

const economy: EconomyDef = {
  watching: { everyMs: 60_000, coins: 1, perDay: 5 },
  allowance: { coins: 60, days: 3 },
};

const content = { types: [], needs: [], meanings: [], verbs: [] };
const registry = createRegistry({ ...content, economy });

const watching: Presence = { watching: true, cameraX: 0, handX: null };
const away: Presence = { watching: false };

/** Game ms in `realMs` real ms at the world's clock scale. */
const game = (realMs: number) => realMs * createWorld(1).clock.scale;
const MINUTE = game(60_000);

function watch(
  world: World,
  dtMs: number,
  presence = watching,
  reg: Registry = registry,
): World {
  return step(world, dtMs, [], { registry: reg, presence, live: true }).world;
}

/** A world on game day `day`, its allowance paid up to `paid`. */
function onDay(day: number, paid = day): World {
  const world = createWorld(1);
  return {
    ...world,
    clock: { ...world.clock, simTime: day * GAME_DAY_MS },
    player: {
      ...world.player,
      allowanceDay: paid,
      presence: { day, ms: 0, coins: 0 },
    },
  };
}

describe('watching', () => {
  it('pays a coin a real minute watched, keeping the remainder', () => {
    const once = watch(onDay(0), 3.5 * MINUTE);
    expect(once.player.coins).toBe(123);
    expect(once.player.presence).toEqual({ day: 0, ms: 30_000, coins: 3 });
    let often = onDay(0);
    for (let t = 0; t < 3.5 * MINUTE; t += MINUTE / 10) {
      often = watch(often, MINUTE / 10);
    }
    expect(often.player).toEqual(once.player);
  });

  it('pays at most its cap a day, and again the next day', () => {
    const capped = watch(onDay(0), 10 * MINUTE);
    expect(capped.player.coins).toBe(125);
    expect(watch(capped, MINUTE).player.coins).toBe(125);
    const tomorrow = watch(
      { ...capped, clock: { ...capped.clock, simTime: GAME_DAY_MS } },
      MINUTE,
    );
    expect(tomorrow.player.presence).toEqual({ day: 1, ms: 0, coins: 1 });
  });

  it('pays nothing unwatched or without an economy', () => {
    const world = onDay(0, -5);
    expect(watch(world, 10 * MINUTE, away).player).toEqual(world.player);
    const without = createRegistry(content);
    expect(watch(world, 10 * MINUTE, watching, without).player).toEqual(
      world.player,
    );
  });
});

describe('the allowance', () => {
  it('pays for each day since it was last paid, up to its limit, once', () => {
    const day = watch(onDay(5, 4), 0);
    expect(day.player.coins).toBe(180);
    expect(day.player.allowanceDay).toBe(5);
    expect(watch(day, 0).player.coins).toBe(180);
    expect(watch(onDay(15, 5), 0).player.coins).toBe(300);
  });

  it('waits through a catch-up for the player to return', () => {
    const away = catchUp(onDay(0), registry, 4 * GAME_DAY_MS).world;
    expect(away.player.coins).toBe(120);
    expect(away.player.allowanceDay).toBe(0);
    expect(watch(away, 0).player.coins).toBe(300);
  });
});

describe('economy definitions', () => {
  it('need a positive period and no negative amounts', () => {
    const create = () =>
      createRegistry({
        ...content,
        economy: {
          watching: { everyMs: 0, coins: 1, perDay: -1 },
          allowance: { coins: 60, days: 3 },
        },
      });
    expect(create).toThrow('economy pays watching every invalid 0 ms');
    expect(create).toThrow('economy has a negative or invalid amount');
  });
});
