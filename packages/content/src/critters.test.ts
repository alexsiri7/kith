import {
  createEntity,
  createRegistry,
  createWorld,
  critterShape,
  GARDEN_TIME_SCALE,
  interact,
  lexiconOf,
  mindOf,
  step,
  weatherAt,
  type AffordanceDef,
  type Command,
  type Critter,
  type EntityInit,
  type EntityType,
  type Registry,
  type StepContext,
  type World,
} from '@kith/engine';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ENTITY_TYPES, NEEDS, TREE_X } from './entity-types.js';
import { MEANINGS } from './meanings.js';
import { registry } from './registry.js';
import { VERBS } from './verbs.js';

const SEED = 600;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const REAL = GARDEN_TIME_SCALE;

const calm = { hunger: 0.2, cold: 0, tired: 0.1, bored: 0, lonely: 0, fear: 0 };
const bored = { ...calm, bored: 1 };

function garden(simTime: number, pip: object, ...inits: EntityInit[]): World {
  const world = createWorld(SEED);
  const entities = [
    {
      id: 'pip',
      type: 'kith',
      x: 900,
      state: { stage: 'adult', born: 0, needs: calm, ...pip },
    },
    ...inits,
  ].map((init) => createEntity(registry, init));
  return {
    ...world,
    clock: { ...world.clock, simTime },
    selectedKith: 'pip',
    entities: Object.fromEntries(entities.map((e) => [e.id, e])),
  };
}

/** The first whole hour at which `holds` is true of the weather for `hours` on end. */
function firstHour(
  holds: (weather: ReturnType<typeof weatherAt>) => boolean,
  hours = 1,
): number {
  for (let t = 0; ; t += HOUR) {
    let all = true;
    for (let m = 0; m <= hours * HOUR && all; m += MINUTE) {
      all = holds(weatherAt(SEED, t + m));
    }
    if (all) return t;
  }
}

const day = firstHour((w) => !w.night && !w.rain, 2);
const night = firstHour((w) => w.night);
const rain = firstHour((w) => w.rain && !w.night);

/** Steps a second at a time, giving `commands` first, until `until` holds. */
function run(
  world: World,
  ms: number,
  until: (world: World) => boolean = () => false,
  commands: Command[] = [],
  reg: Registry = registry,
): World {
  for (let t = 0; t < ms && !until(world); t += 1000) {
    const ctx: StepContext = {
      registry: reg,
      presence: { watching: false },
      live: true,
    };
    world = step(world, 1000, t === 0 ? commands : [], ctx).world;
  }
  return world;
}

const critterOf = (world: World, id: string) =>
  world.entities[id]!.state as Critter;

/** Whether a Kith takes up chasing `id` within `ms`. */
function chases(world: World, id: string, ms: number): boolean {
  let chased = false;
  run(world, ms, (w) => {
    const { act } = mindOf(w, 'pip');
    const target = act?.target;
    chased =
      act?.verb === 'chase' && target?.kind === 'entity' && target.id === id;
    return chased;
  });
  return chased;
}

describe('the squirrel', { timeout: 60_000 }, () => {
  it('runs up its tree from a Kith that chases it', () => {
    const start = garden(
      day,
      { needs: bored },
      { id: 'tree', type: 'tree', x: TREE_X },
      { id: 'squirrel', type: 'squirrel', x: 600 },
    );
    const chased = run(start, HOUR, (world) => {
      const { act } = mindOf(world, 'pip');
      return act?.verb === 'chase' && critterOf(world, 'squirrel').hidden;
    });
    expect(mindOf(chased, 'pip').act?.target).toEqual({
      kind: 'entity',
      id: 'squirrel',
    });
    expect(critterOf(chased, 'squirrel').hidden).toBe(true);
    expect(chased.entities.squirrel!.x).toBe(TREE_X);
  });

  it('spends the night up its tree', () => {
    const start = garden(
      night,
      {},
      { id: 'tree', type: 'tree', x: TREE_X },
      { id: 'squirrel', type: 'squirrel', x: 600 },
    );
    const later = run(start, MINUTE);
    expect(critterOf(later, 'squirrel').hidden).toBe(true);
    expect(later.entities.squirrel!.x).toBe(TREE_X);
  });

  it('is left be at night, even by a bored Kith', () => {
    const start = garden(
      night,
      { needs: bored },
      { id: 'tree', type: 'tree', x: TREE_X },
      { id: 'squirrel', type: 'squirrel', x: 600 },
    );
    expect(chases(start, 'squirrel', HOUR)).toBe(false);
  });
});

describe('butterflies', () => {
  const flutter = (simTime: number) =>
    garden(
      simTime,
      { asleep: true },
      { id: 'b1', type: 'butterfly', x: 1500 },
      { id: 'b2', type: 'butterfly', x: 1700 },
    );

  it('are out on dry days and hide at night and in the rain', () => {
    const out = run(flutter(day), MINUTE);
    expect(critterOf(out, 'b1').hidden).toBe(false);
    expect(out.entities.b1!.x).not.toBe(1500);
    for (const time of [night, rain]) {
      const hid = run(flutter(time), MINUTE);
      expect(critterOf(hid, 'b1').hidden).toBe(true);
      expect(critterOf(hid, 'b2').hidden).toBe(true);
      expect(hid.entities.b1!.x).toBe(1500);
      expect(hid.entities.b2!.x).toBe(1700);
    }
  });

  it('are left be while hidden, even by a bored Kith', () => {
    const start = garden(
      rain,
      { needs: bored },
      { id: 'b1', type: 'butterfly', x: 1500 },
    );
    expect(chases(start, 'b1', HOUR)).toBe(false);
  });

  it('dart away from a Kith that comes near', () => {
    const start = garden(day, {}, { id: 'b1', type: 'butterfly', x: 920 });
    const darted = run(start, 3000);
    expect(critterOf(darted, 'b1').fleeing).not.toBeNull();
    expect(darted.entities.b1!.x).toBeGreaterThan(940);
  });
});

describe('a frog, added as content alone', () => {
  const poke: AffordanceDef = {
    verb: 'poke',
    actors: ['kith', 'player'],
    approach: 'touch',
    outcomes: [
      {
        effects: [
          {
            kind: 'setState',
            field: 'startledUntil',
            value: { sum: ['now', 2_000 * REAL] },
          },
        ],
        valence: 0.1,
      },
    ],
  };
  const frog: EntityType = {
    id: 'frog',
    category: 'critter',
    state: z.object({
      ...critterShape,
      startledUntil: z.number().default(0),
    }),
    body: { w: 14, h: 12 },
    perception: { salience: 0.5, moving: true },
    affordances: [poke],
    critter: {
      bounds: [40, 2360],
      wander: { range: 40, speed: 10 / REAL, everyMs: 6_000 * REAL },
      flee: {
        when: { gt: [{ state: 'startledUntil' }, 'now'] },
        speed: 120 / REAL,
        to: 'away',
        distance: 120,
        ms: 2_000 * REAL,
      },
    },
    sprite: 'frog',
  };
  const pond = createRegistry({
    types: [...ENTITY_TYPES, frog],
    needs: NEEDS,
    meanings: MEANINGS,
    verbs: VERBS,
  });
  const start = (() => {
    const world = createWorld(SEED);
    const entities = [
      {
        id: 'pip',
        type: 'kith',
        x: 900,
        state: { stage: 'adult', needs: calm },
      },
      { id: 'frog', type: 'frog', x: 920 },
    ].map((init) => createEntity(pond, init));
    return {
      ...world,
      clock: { ...world.clock, simTime: day },
      entities: Object.fromEntries(entities.map((e) => [e.id, e])),
    };
  })();

  it('jumps away from the Kith when the player pokes it', () => {
    const poked = run(
      start,
      5000,
      undefined,
      [{ type: 'use', entity: 'frog', verb: 'poke' }],
      pond,
    );
    expect(poked.entities.frog!.x).toBeGreaterThan(980);
  });

  it('jumps away when a Kith pokes it', () => {
    const result = interact(start, pond, {
      actor: { kind: 'entity', id: 'pip' },
      target: 'frog',
      verb: 'poke',
    });
    if (!result.ok) throw new Error(result.reason);
    const poked = run(result.world, 5000, undefined, [], pond);
    expect(poked.entities.frog!.x).toBeGreaterThan(980);
  });

  it('only potters about while left alone', () => {
    const left = run(start, 5000, undefined, [], pond);
    expect(Math.abs(left.entities.frog!.x - 920)).toBeLessThan(20);
  });
});

describe('the tree and the flowers on the hill', () => {
  it('are named by pointing at them', () => {
    for (const [type, meaning] of [
      ['tree', 'tree'],
      ['flowers', 'flower'],
    ] as const) {
      const world = garden(day, {}, { id: 'it', type, x: 1000 });
      const target = { kind: 'entity', id: 'it' } as const;
      const { world: after } = step(
        world,
        0,
        [
          { type: 'point', target },
          { type: 'say', text: 'blip', pointing: target },
        ],
        { registry, presence: { watching: false }, live: true },
      );
      expect(lexiconOf(after, registry, 'pip').blip?.meaning).toBe(meaning);
    }
  });
});
