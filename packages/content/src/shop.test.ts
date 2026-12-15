import {
  createEntity,
  buy,
  createWorld,
  GARDEN_TIME_SCALE,
  shopCatalogue,
  step,
  type EntityInit,
  type StepContext,
  type World,
} from '@kith/engine';
import { describe, expect, it } from 'vitest';
import { registry } from './registry.js';

const NOW = 50_000;
const catalogue = shopCatalogue(registry);
const away: StepContext = {
  registry,
  presence: { watching: false },
  live: true,
};

function garden(...inits: EntityInit[]): World {
  const world = createWorld(1);
  const entities = inits.map((init) => createEntity(registry, init));
  return {
    ...world,
    clock: { ...world.clock, simTime: NOW },
    player: { ...world.player, coins: 1000 },
    entities: Object.fromEntries(entities.map((e) => [e.id, e])),
  };
}

const buying = (world: World, sku: string, x: number) =>
  step(world, 0, [{ type: 'buy', sku, x }], away).world;

/** Entities in `after` that were not in `before`. */
const added = (before: World, after: World) =>
  Object.values(after.entities).filter((e) => !(e.id in before.entities));

describe('the shop catalogue', () => {
  it('every item has a sprite, price and label', () => {
    expect(catalogue.length).toBeGreaterThan(0);
    for (const item of catalogue) {
      expect(item.sprite, item.sku).toMatch(/\S/);
      expect(item.label, item.sku).toMatch(/\S/);
      expect(Number.isInteger(item.price) && item.price > 0, item.sku).toBe(
        true,
      );
    }
  });

  it('sells the prototype’s nine items', () => {
    expect(new Set(catalogue.map((item) => item.sku))).toEqual(
      new Set([
        'cake',
        'berries',
        'doll',
        'top',
        'repair',
        'shelter',
        'bush',
        'carrots',
        'egg',
      ]),
    );
  });
});

describe('buying', () => {
  const river = { id: 'river', type: 'river', x: 1240 };

  it('places every purchase clear of the river, for its price', () => {
    for (const { sku, price } of catalogue) {
      if (sku === 'repair') continue;
      const world = garden(river);
      const after = buying(world, sku, 1240);
      const placed = added(world, after);
      expect(placed.length, sku).toBeGreaterThan(0);
      for (const entity of placed) {
        const half = registry.types.get(entity.type)!.body.w / 2;
        // The river spans [1180, 1300].
        const clear = entity.x + half <= 1180 || entity.x - half >= 1300;
        expect(clear, `${sku} at ${entity.x}`).toBe(true);
      }
      expect(after.player.coins, sku).toBe(1000 - price);
    }
  });

  it('plants a row of three carrots and gives two berries, fresh', () => {
    const world = garden();
    const carrots = added(world, buying(world, 'carrots', 600));
    expect(carrots.map((e) => [e.type, e.x])).toEqual([
      ['carrot', 555],
      ['carrot', 600],
      ['carrot', 645],
    ]);
    const berries = added(world, buying(world, 'berries', 600));
    expect(berries.map((e) => [e.type, e.x, e.state])).toEqual([
      ['berry', 590, { born: NOW, rotten: false, byHandUntil: 0 }],
      ['berry', 610, { born: NOW, rotten: false, byHandUntil: 0 }],
    ]);
  });

  it('repairs every shelter by half', () => {
    const shelter = {
      id: 'shelter',
      type: 'shelter',
      x: 95,
      state: { integrity: 0.2, damaged: true },
    };
    const repaired = buying(garden(shelter), 'repair', 0);
    expect(repaired.entities.shelter!.state).toMatchObject({
      integrity: 0.7,
    });
  });

  it('adopts an egg that hatches a real minute later', () => {
    const world = garden();
    const after = buying(world, 'egg', 600);
    const [egg] = added(world, after);
    expect(egg).toMatchObject({
      type: 'kith',
      state: { stage: 'egg', hatchAt: NOW + 60_000 * GARDEN_TIME_SCALE },
    });
    let later = after;
    for (let t = 0; t < 61_000 * GARDEN_TIME_SCALE; t += 30_000) {
      later = step(later, 30_000, [], away).world;
    }
    expect(later.entities[egg!.id]!.state).toMatchObject({ stage: 'baby' });
  });

  it('adopts no more than six living Kith', () => {
    const kith = (i: number, alive = true) => ({
      id: `k${i}`,
      type: 'kith',
      x: 100 + i * 40,
      state: { stage: 'adult', alive },
    });
    const six = garden(...[1, 2, 3, 4, 5, 6].map((i) => kith(i)));
    expect(buy(six, registry, 'egg', 600)).toEqual({
      ok: false,
      code: 'tooMany',
      reason: 'too many kith',
    });
    const oneGone = garden(
      ...[1, 2, 3, 4, 5].map((i) => kith(i)),
      kith(6, false),
    );
    expect(added(oneGone, buying(oneGone, 'egg', 600))).toHaveLength(1);
  });
});
