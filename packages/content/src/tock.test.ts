import {
  CATCH_UP_STEP_MS,
  catchUp,
  createEntity,
  createRegistry,
  createWorld,
  GAME_DAY_MS,
  step,
  type AffordanceDef,
  type Effect,
  type GameEvent,
  type Predicate,
  type World,
} from '@kith/engine';
import { describe, expect, it } from 'vitest';
import { DOCK_X, ENTITY_TYPES, NEEDS, TREE_X } from './entity-types.js';
import { MEANINGS } from './meanings.js';
import { TOCK_PLANNER } from './tunables.js';
import { VERBS } from './verbs.js';

// Nothing in the garden is edible until #14, so food is made edible here with
// the prototype's FOOD values.
const eat = (
  hunger: number,
  available: Predicate,
  used: Effect,
): AffordanceDef => ({
  verb: 'eat',
  actors: ['kith'],
  approach: 'touch',
  available,
  outcomes: [
    {
      effects: [
        used,
        { kind: 'need', need: 'hunger', delta: -hunger },
        { kind: 'emit', event: 'ate' },
      ],
      valence: 0.4,
    },
  ],
});

const EDIBLE: Readonly<Record<string, AffordanceDef>> = {
  cake: eat(0.45, { not: { is: 'rotten' } }, { kind: 'remove' }),
  'berry-bush': eat(
    0.25,
    { gt: [{ state: 'berries' }, 0] },
    { kind: 'incState', field: 'berries', by: -1, range: [0, 4] },
  ),
  carrot: eat(
    0.35,
    { gt: [{ state: 'growth' }, 0.99] },
    { kind: 'setState', field: 'growth', value: 0 },
  ),
};

const registry = createRegistry({
  types: ENTITY_TYPES.map((type) => {
    const edible = EDIBLE[type.id];
    return edible === undefined
      ? type
      : { ...type, affordances: [...type.affordances, edible] };
  }),
  needs: NEEDS,
  meanings: MEANINGS,
  verbs: VERBS,
});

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
    // Until #13 there is no allowance, so the wallet starts full.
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
});
