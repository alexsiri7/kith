import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createEntity, type EntityInit, type EntityType } from './entity.js';
import { createRegistry } from './registry.js';
import { adopt, buy, shopCatalogue, type ShopItem } from './shop.js';
import { step } from './step.js';
import { createWorld, type World } from './world.js';

const NOW = 5000;

const item = (
  sku: string,
  placement: Partial<Extract<ShopItem['placement'], { kind: 'place' }>> = {},
): ShopItem => ({
  sku,
  label: `A ${sku}`,
  note: '',
  price: 30,
  placement: { kind: 'place', within: [0, 1000], ...placement },
});

const thing: EntityType = {
  id: 'thing',
  category: 'toy',
  state: z.object({
    bought: z.number().default(0),
    alive: z.boolean().default(true),
  }),
  body: { w: 20, h: 20 },
  perception: { salience: 0.5 },
  affordances: [],
  shop: [
    item('thing', {
      effects: [{ kind: 'setState', field: 'bought', value: 'now' }],
    }),
    item('row', { offsets: [-40, 0, 40] }),
    item('pair', {
      offsets: [-10, 10],
      limit: { most: 3, counting: { is: 'alive' } },
    }),
  ],
  sprite: 'thing',
};

const hut: EntityType = {
  id: 'hut',
  category: 'structure',
  state: z.object({ integrity: z.number().min(0).max(1).default(1) }),
  body: { w: 40, h: 40 },
  perception: { salience: 0.5 },
  affordances: [],
  shop: [
    {
      sku: 'repair',
      label: 'Repair',
      note: '',
      price: 10,
      placement: {
        kind: 'improve',
        effects: [
          { kind: 'incState', field: 'integrity', by: 0.5, range: [0, 1] },
        ],
      },
    },
  ],
  sprite: 'hut',
};

const river: EntityType = {
  id: 'river',
  category: 'terrain',
  state: z.object({ bridge: z.boolean().default(false) }),
  body: { w: 100, h: 40 },
  perception: { salience: 0.5 },
  affordances: [],
  zone: {
    kind: 'hazard',
    passableWhen: 'bridge',
    fallIn: { effects: [], valence: 0, ms: 0 },
  },
  sprite: 'river',
};

const content = { needs: [], meanings: [], verbs: [] };
const registry = createRegistry({ ...content, types: [thing, hut, river] });

function garden(...inits: EntityInit[]): World {
  const world = createWorld(1);
  const entities = inits.map((init) => createEntity(registry, init));
  return {
    ...world,
    clock: { ...world.clock, simTime: NOW },
    entities: Object.fromEntries(entities.map((e) => [e.id, e])),
  };
}

function bought(world: World, sku: string, x: number): World {
  const result = buy(world, registry, sku, x);
  if (!result.ok) throw new Error(result.reason);
  return result.world;
}

/** The x of every entity of `type`, in id order. */
const xsOf = (world: World, type = 'thing') =>
  Object.values(world.entities)
    .filter((e) => e.type === type)
    .map((e) => e.x);

const river500 = { id: 'river', type: 'river', x: 500 };

describe('buying', () => {
  it('places the type where the player buys, pays, and stamps it', () => {
    const world = bought(garden(), 'thing', 300);
    expect(world.player.coins).toBe(90);
    expect(world.entities['thing-1']).toMatchObject({
      type: 'thing',
      x: 300,
      state: { bought: NOW, alive: true },
    });
  });

  it('places one of the type at each offset', () => {
    const world = bought(garden(), 'row', 300);
    expect(xsOf(world)).toEqual([260, 300, 340]);
    expect(world.player.coins).toBe(90);
  });

  it('refuses what it cannot afford or does not sell, changing nothing', () => {
    const world = garden();
    const poor = { ...world, player: { ...world.player, coins: 29 } };
    expect(buy(poor, registry, 'thing', 300)).toEqual({
      ok: false,
      code: 'cannotAfford',
      reason: 'cannot afford thing',
    });
    expect(buy(world, registry, 'kite', 300)).toEqual({
      ok: false,
      code: 'unknownSku',
      reason: 'no shop item "kite"',
    });
  });

  it('is a command, which tells what it bought and does nothing when refused', () => {
    const ctx = {
      registry,
      presence: { watching: false },
      live: true,
    } as const;
    const world = garden();
    const once = step(world, 0, [{ type: 'buy', sku: 'thing', x: 300 }], ctx);
    expect(xsOf(once.world)).toEqual([300]);
    expect(once.world.player.coins).toBe(90);
    expect(once.events).toContainEqual({
      type: 'bought',
      actor: 'thing-1',
      sku: 'thing',
    });
    const poor = { ...world, player: { ...world.player, coins: 0 } };
    const refused = step(poor, 0, [{ type: 'buy', sku: 'thing', x: 300 }], ctx);
    expect(refused.world.entities).toEqual({});
    expect(refused.world.player.coins).toBe(0);
    expect(refused.events.some((e) => e.type === 'bought')).toBe(false);
  });

  it('tells only the purchases the world allowed, when bought twice at once', () => {
    const ctx = {
      registry,
      presence: { watching: false },
      live: true,
    } as const;
    const pair = { type: 'buy', sku: 'pair', x: 300 } as const;
    const one = garden({ type: 'thing', x: 100, id: 'a' });
    const { world, events } = step(one, 0, [pair, pair], ctx);
    expect(xsOf(world)).toEqual([100, 290, 310]);
    expect(events.filter((e) => e.type === 'bought')).toEqual([
      { type: 'bought', actor: 'thing-1', sku: 'pair' },
    ]);
  });
});

describe('placement', () => {
  it('never lands in a hazard zone, passable or not, but at its nearer edge', () => {
    for (const bridge of [false, true]) {
      const river = { ...river500, state: { bridge } };
      // The river spans [450, 550]; a thing is 20 wide.
      expect(xsOf(bought(garden(river), 'thing', 490))).toEqual([440]);
      expect(xsOf(bought(garden(river), 'thing', 520))).toEqual([560]);
    }
  });

  it('moves a group straddling a zone wholly clear of it', () => {
    // The row spans x ± 50, so its centre must be at most 400 or at least 600.
    expect(xsOf(bought(garden(river500), 'row', 420))).toEqual([360, 400, 440]);
  });

  it('keeps a purchase inside its bounds', () => {
    expect(xsOf(bought(garden(), 'thing', -50))).toEqual([10]);
    expect(xsOf(bought(garden(), 'row', 990))).toEqual([910, 950, 990]);
  });

  it('refuses, for nothing, where nowhere is clear', () => {
    const flooded = garden(
      { id: 'a', type: 'river', x: 50 },
      { id: 'b', type: 'river', x: 150 },
      { id: 'c', type: 'river', x: 250 },
      { id: 'd', type: 'river', x: 350 },
      { id: 'e', type: 'river', x: 450 },
      { id: 'f', type: 'river', x: 550 },
      { id: 'g', type: 'river', x: 650 },
      { id: 'h', type: 'river', x: 750 },
      { id: 'i', type: 'river', x: 850 },
      { id: 'j', type: 'river', x: 950 },
    );
    expect(buy(flooded, registry, 'thing', 300)).toEqual({
      ok: false,
      code: 'nowhereClear',
      reason: 'nowhere clear to place thing',
    });
  });

  it('refuses more than its limit of those it counts', () => {
    const one = { type: 'thing', x: 100 };
    const two = garden({ ...one, id: 'a' }, { ...one, id: 'b' });
    expect(buy(two, registry, 'pair', 300)).toEqual({
      ok: false,
      code: 'tooMany',
      reason: 'too many thing',
    });
    const gone = garden(
      { ...one, id: 'a' },
      { ...one, id: 'b', state: { alive: false } },
    );
    expect(xsOf(bought(gone, 'pair', 300))).toEqual([100, 100, 290, 310]);
  });

  it('improves every one of the type, and is refused when there is none', () => {
    const worn = { type: 'hut', x: 100, state: { integrity: 0.2 } };
    const world = bought(
      garden({ ...worn, id: 'a' }, { ...worn, id: 'b', x: 300 }),
      'repair',
      0,
    );
    expect(world.player.coins).toBe(110);
    for (const id of ['a', 'b']) {
      expect(world.entities[id]!.state).toEqual({ integrity: 0.7 });
    }
    expect(buy(garden(), registry, 'repair', 0)).toEqual({
      ok: false,
      code: 'nothingToImprove',
      reason: 'no hut to repair',
    });
  });
});

describe('adopting', () => {
  const one = { type: 'thing', x: 100 };

  it('places for free once none it counts is left', () => {
    const gone = garden({ ...one, id: 'a', state: { alive: false } });
    const poor = { ...gone, player: { ...gone.player, coins: 0 } };
    const result = adopt(poor, registry, 'pair', 300);
    if (!result.ok) throw new Error(result.reason);
    expect(xsOf(result.world)).toEqual([100, 290, 310]);
    expect(result.world.player.coins).toBe(0);
  });

  it('is refused while one it counts lives, or the item places nothing', () => {
    const lives = garden({ ...one, id: 'a' });
    expect(adopt(lives, registry, 'pair', 300)).toEqual({
      ok: false,
      code: 'stillInGarden',
      reason: 'thing still in the garden',
    });
    expect(adopt(lives, registry, 'row', 300).ok).toBe(false);
    expect(adopt(garden(), registry, 'repair', 0)).toEqual({
      ok: false,
      code: 'placesNothing',
      reason: 'repair places nothing',
    });
  });

  it('is a command, which does nothing when refused', () => {
    const ctx = {
      registry,
      presence: { watching: false },
      live: true,
    } as const;
    const command = { type: 'adopt', sku: 'thing', x: 300 } as const;
    const placed = step(garden(), 0, [command], ctx);
    expect(xsOf(placed.world)).toEqual([300]);
    expect(placed.world.player.coins).toBe(120);
    const again = step(placed.world, 0, [command], ctx);
    expect(xsOf(again.world)).toEqual([300]);
  });
});

describe('the catalogue', () => {
  it('lists every type’s items with the type’s sprite', () => {
    expect(shopCatalogue(registry)).toEqual([
      ...['thing', 'row', 'pair'].map((sku) => ({
        sku,
        type: 'thing',
        label: `A ${sku}`,
        note: '',
        price: 30,
        sprite: 'thing',
      })),
      {
        sku: 'repair',
        type: 'hut',
        label: 'Repair',
        note: '',
        price: 10,
        sprite: 'hut',
      },
    ]);
  });

  it('rejects items without a label or a whole price, and duplicate skus', () => {
    const create = (shop: readonly ShopItem[]) => () =>
      createRegistry({ ...content, types: [{ ...thing, shop }, hut] });
    expect(create([{ ...item('a'), label: '' }])).toThrow(
      'type "thing" shop item "a" has no label',
    );
    for (const price of [0, -5, 1.5]) {
      expect(create([{ ...item('a'), price }])).toThrow(
        `type "thing" shop item "a" has invalid price ${price}`,
      );
    }
    expect(create([item('repair')])).toThrow('duplicate shop sku "repair"');
  });

  it('rejects placements the type cannot hold', () => {
    const create = (placement: ShopItem['placement']) => () =>
      createRegistry({
        ...content,
        types: [{ ...thing, shop: [{ ...item('a'), placement }] }],
      });
    const place = { kind: 'place', within: [0, 1000] } as const;
    const cases: [ShopItem['placement'], string][] = [
      [{ ...place, within: [10, 0] }, 'places within invalid [10, 0]'],
      [{ ...place, offsets: [] }, 'places at an empty list of offsets'],
      [{ ...place, limit: { most: 0 } }, 'limits to invalid 0'],
      [{ ...place, state: { alive: 'yes' } }, 'places invalid state: alive'],
      [
        { ...place, effects: [{ kind: 'setState', field: 'gone', value: 1 }] },
        'reads unknown state field "gone"',
      ],
      [
        { ...place, limit: { most: 1, counting: { is: 'bought' } } },
        'uses state field "bought" as a boolean, but it is a number',
      ],
      [{ kind: 'improve', effects: [] }, 'improves with no effects'],
    ];
    for (const [bad, problem] of cases) {
      expect(create(bad)).toThrow(`type "thing" shop item "a" ${problem}`);
    }
  });
});
