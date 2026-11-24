import {
  CATCH_UP_STEP_MS,
  catchUp,
  createEntity,
  createWorld,
  GAME_DAY_MS,
  step,
  type Command,
  type GameEvent,
  type World,
} from '@kith/engine';
import { describe, expect, it } from 'vitest';
import { DOCK_X, TREE_X } from './entity-types.js';
import { registry } from './registry.js';
import { SEED_CAKE_PRICE, TOCK_PLANNER } from './tunables.js';

const NEEDS = {
  hunger: 0.3,
  cold: 0,
  tired: 0.2,
  bored: 0.3,
  lonely: 0.3,
  fear: 0,
};

/** The prototype's garden, with `kith` adult Kith and `coins` in the wallet. */
function garden(seed: number, kith: number, coins: number): World {
  const inits = [
    ...Array.from({ length: kith }, (_, i) => ({
      id: `kith-${i + 1}`,
      type: 'kith',
      x: 300 + i * 40,
      state: { name: ['Pip', 'Mo', 'Bo', 'Lu'][i], stage: 'adult', born: 0 },
    })),
    { id: 'tock', type: 'tock', x: DOCK_X },
    { id: 'river', type: 'river', x: 1240 },
    { id: 'lever', type: 'lever', x: 1135 },
    { id: 'food-machine', type: 'food-machine', x: 1760 },
    { id: 'carrot-1', type: 'carrot', x: 470, state: { growth: 1 } },
    { id: 'carrot-2', type: 'carrot', x: 515, state: { growth: 0.55 } },
    { id: 'carrot-3', type: 'carrot', x: 560, state: { growth: 0.2 } },
    { id: 'berry-bush', type: 'berry-bush', x: 1520, state: { berries: 2 } },
    { id: 'shelter', type: 'shelter', x: 95 },
    { id: 'shade', type: 'shade', x: TREE_X },
  ];
  const world = createWorld(seed);
  return {
    ...world,
    player: { ...world.player, coins },
    entities: Object.fromEntries(
      inits.map((init) => [init.id, createEntity(registry, init)]),
    ),
  };
}

const { price } = TOCK_PLANNER.feed.buy;
const bought = (events: readonly GameEvent[]) =>
  events.filter((e) => e.type === 'tockBought').length;

/** As the prototype's "left alone for 24h": a real day is six garden days. */
const DAY_AWAY = 6 * GAME_DAY_MS;
const SEEDS = [600, 601, 602, 603, 604, 605, 606, 607, 608, 609];

/** Mean coins Tock spends while `kith` Kith are left alone for a day. */
function spending(kith: number): number {
  const spent = SEEDS.map((seed) => {
    // A catch-up earns nothing: the allowance waits for the player's return.
    const { events } = catchUp(garden(seed, kith, 10_000), registry, DAY_AWAY);
    return bought(events) * price;
  });
  return spent.reduce((total, coins) => total + coins, 0) / spent.length;
}

describe("Tock's spending", { timeout: 60_000 }, () => {
  it('1 Kith left alone for a day costs Tock under 30 coins', () => {
    expect(spending(1)).toBeLessThan(30);
  });

  it('4 Kith left alone for a day cost Tock far more', () => {
    expect(spending(4)).toBeGreaterThan(300);
  });

  it('never spends coins the wallet does not hold', () => {
    let world = garden(600, 4, 25);
    let purchases = 0;
    while (world.clock.simTime < DAY_AWAY) {
      const before = world.player.coins;
      const result = step(world, CATCH_UP_STEP_MS, [], {
        registry,
        presence: { watching: false },
        live: false,
      });
      world = result.world;
      const n = bought(result.events);
      purchases += n;
      if (n > 0) expect(before).toBeGreaterThanOrEqual(n * price);
      expect(world.player.coins).toBeGreaterThanOrEqual(0);
    }
    expect(purchases).toBeGreaterThan(0);
  });

  it('spends from the wallet the player buys from', () => {
    const hungry = {
      id: 'kith-1',
      type: 'kith',
      x: 300,
      state: { stage: 'adult', born: 0, needs: { ...NEEDS, hunger: 0.95 } },
    };
    const world = createWorld(600);
    const start: World = {
      ...world,
      player: { ...world.player, coins: SEED_CAKE_PRICE + 39 },
      entities: Object.fromEntries(
        [hungry, { id: 'tock', type: 'tock', x: DOCK_X }].map((init) => [
          init.id,
          createEntity(registry, init),
        ]),
      ),
    };
    /** Whether Tock buys within a game minute of the player’s `commands`. */
    const buys = (commands: Command[]) => {
      let current = start;
      for (let t = 0; t < 60_000; t += 1000) {
        const result = step(current, 1000, t === 0 ? commands : [], {
          registry,
          presence: { watching: false },
          live: true,
        });
        if (bought(result.events) > 0) return true;
        current = result.world;
      }
      return false;
    };
    expect(buys([])).toBe(true);
    // A doll costs 40, which leaves less than a seed cake.
    expect(buys([{ type: 'buy', sku: 'doll', x: 900 }])).toBe(false);
  });
});
