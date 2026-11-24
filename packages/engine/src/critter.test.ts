import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  critterShape,
  moveCritters,
  type Critter,
  type CritterDef,
} from './critter.js';
import { createEntity, type EntityInit, type EntityType } from './entity.js';
import { mindShape, type Act, type MindDef } from './mind.js';
import { createRegistry } from './registry.js';
import { step } from './step.js';
import { createWorld, serialiseWorld, type World } from './world.js';

const SECOND = 1000;

/** Never thinks here: the critters only read where minds are and what they do. */
const mind: MindDef = {
  needs: {},
  health: { harm: [], heal: { perHour: 0, below: {} } },
  movement: {
    speed: {},
    defaultSpeed: 60,
    slow: [],
    sickFactor: 0.5,
    arriveWithin: 14,
    bounds: [0, 4000],
    fleeDistance: 200,
    bank: { stop: 8, climbOut: 14 },
  },
  sleep: { fallAsleepAbove: {}, wake: { below: {}, above: {} } },
  attention: {
    range: 4000,
    attend: 3,
    curiosity: 0,
    distance: 0,
    avoidBelow: -0.35,
  },
  decision: { noise: {}, defaultNoise: 0, pursueMs: 60_000 },
  activities: {
    idle: { base: 0.05, ms: [10_000, 10_000] },
    wander: { base: 0, curiosity: 0, range: 0, ms: [20_000, 20_000] },
    sleep: { whenAbove: {} },
    approach: { ms: 30_000, relief: {} },
  },
  instincts: {},
  learning: {
    rate: 0,
    minNeed: 1,
    gain: 0,
    range: [0, 0],
    values: [-0.5, 1.2],
    skill: { learned: 0.5, unlearned: 0.15 },
  },
  zoneFear: { base: 0.35, curiosity: 0.3 },
  feedback: {
    windowMs: 60_000,
    rate: 0,
    tickle: { reward: 0, needs: {}, comfort: { when: {}, needs: {} } },
    scold: {
      reward: 0,
      needs: {},
      opinion: 0,
      zone: { within: 0, opinion: 0 },
    },
  },
  biases: {
    wish: { ms: 60_000, strength: 0.5 },
    cortex: { ms: 60_000, strength: 2 },
  },
};

const kith: EntityType = {
  id: 'kith',
  category: 'kith',
  state: z.object(mindShape),
  body: { w: 24, h: 28 },
  perception: { salience: 1 },
  affordances: [],
  mind,
  sprite: 'kith',
};

const tree: EntityType = {
  id: 'tree',
  category: 'plant',
  state: z.object({}),
  body: { w: 40, h: 80 },
  perception: { salience: 0.5 },
  affordances: [],
  sprite: 'tree',
};

const river: EntityType = {
  id: 'river',
  category: 'terrain',
  state: z.object({}),
  body: { w: 100, h: 40 },
  perception: { salience: 0.5 },
  affordances: [],
  zone: { kind: 'hazard', fallIn: { effects: [], valence: 0, ms: 0 } },
  sprite: 'river',
};

const climber: CritterDef = {
  home: 'tree',
  bounds: [0, 2000],
  wander: { range: 200, speed: 20, everyMs: 10 * SECOND },
  flee: {
    chasedWithin: 90,
    speed: 100,
    to: 'home',
    distance: 100,
    ms: 20 * SECOND,
    hideMs: 30 * SECOND,
  },
  hideWhen: { is: 'night' },
};

const squirrel: EntityType = {
  id: 'squirrel',
  category: 'critter',
  state: z.object({ ...critterShape, night: z.boolean().default(false) }),
  body: { w: 18, h: 16 },
  perception: { salience: 0.6 },
  affordances: [],
  critter: climber,
  sprite: 'squirrel',
};

const flier: CritterDef = {
  bounds: [0, 2000],
  wander: { range: 100, speed: 10, everyMs: 5 * SECOND },
  flee: {
    nearWithin: 35,
    when: { gt: [{ state: 'startledUntil' }, 'now'] },
    speed: 90,
    to: 'away',
    distance: 100,
    ms: 3 * SECOND,
  },
};

const moth: EntityType = {
  id: 'moth',
  category: 'critter',
  state: z.object({
    ...critterShape,
    startledUntil: z.number().default(0),
  }),
  body: { w: 10, h: 10 },
  perception: { salience: 0.5 },
  affordances: [],
  critter: flier,
  sprite: 'moth',
};

const registry = createRegistry({
  types: [kith, tree, river, squirrel, moth],
  needs: [],
  meanings: [],
  verbs: [],
});

function garden(...inits: EntityInit[]): World {
  const entities = inits.map((init) => createEntity(registry, init));
  return {
    ...createWorld(7),
    entities: Object.fromEntries(entities.map((e) => [e.id, e])),
  };
}

const at = (world: World, id: string) => world.entities[id]!.x;
const critterOf = (world: World, id: string) =>
  world.entities[id]!.state as Critter;

/** Moves critters in one-second steps for `ms`, the clock running on. */
function run(world: World, ms: number, each?: (world: World) => void): World {
  for (let t = 0; t < ms; t += SECOND) {
    world = {
      ...world,
      clock: { ...world.clock, simTime: world.clock.simTime + SECOND },
    };
    world = moveCritters(world, registry, SECOND);
    each?.(world);
  }
  return world;
}

/** A Kith going after `id`. */
function chasing(id: string): Act {
  return {
    verb: 'chase',
    target: { kind: 'entity', id },
    type: null,
    category: 'critter',
    need: 'bored',
    before: {},
    until: 1_000_000,
    tx: 0,
    engagedUntil: null,
    done: false,
  };
}

describe('a critter', () => {
  it('potters about its home and keeps within its bounds', () => {
    const world = garden(
      { id: 'tree', type: 'tree', x: 150 },
      { id: 'sq', type: 'squirrel', x: 150 },
    );
    const seen: number[] = [];
    run(world, 600 * SECOND, (w) => seen.push(at(w, 'sq')));
    expect(Math.min(...seen)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...seen)).toBeLessThanOrEqual(350);
    expect(new Set(seen).size).toBeGreaterThan(100);
  });

  it('runs home and hides there when a mind going after it comes near', () => {
    const world = garden(
      { id: 'tree', type: 'tree', x: 500 },
      { id: 'sq', type: 'squirrel', x: 650 },
      { id: 'pip', type: 'kith', x: 720, state: { act: chasing('sq') } },
    );
    const fled = run(world, SECOND);
    expect(critterOf(fled, 'sq').fleeing).toEqual({
      tx: 500,
      until: 21 * SECOND,
    });
    const hidden = run(fled, 2 * SECOND);
    expect(at(hidden, 'sq')).toBe(500);
    expect(critterOf(hidden, 'sq')).toMatchObject({
      hidden: true,
      hiddenUntil: 32 * SECOND,
    });
    expect(critterOf(run(hidden, 28 * SECOND), 'sq').hidden).toBe(true);
    expect(critterOf(run(hidden, 30 * SECOND), 'sq').hidden).toBe(false);
  });

  it('is not set off by a mind that is not going after it', () => {
    const world = garden(
      { id: 'tree', type: 'tree', x: 500 },
      { id: 'sq', type: 'squirrel', x: 650 },
      { id: 'pip', type: 'kith', x: 660 },
    );
    expect(critterOf(run(world, SECOND), 'sq').fleeing).toBeNull();
  });

  it('is not set off by a mind that is asleep', () => {
    const world = garden(
      { id: 'moth', type: 'moth', x: 500 },
      { id: 'pip', type: 'kith', x: 510, state: { asleep: true } },
    );
    expect(critterOf(run(world, SECOND), 'moth').fleeing).toBeNull();
  });

  it('darts away from a mind that comes too near', () => {
    const world = garden(
      { id: 'moth', type: 'moth', x: 500 },
      { id: 'pip', type: 'kith', x: 480 },
    );
    const fled = run(world, SECOND);
    expect(critterOf(fled, 'moth').fleeing).toEqual({
      tx: 600,
      until: 4 * SECOND,
    });
    expect(at(fled, 'moth')).toBe(590);
    expect(at(run(fled, SECOND), 'moth')).toBe(600);
  });

  it('flees while its own trigger holds', () => {
    const world = garden({
      id: 'moth',
      type: 'moth',
      x: 500,
      state: { startledUntil: 5 * SECOND },
    });
    const fled = run(world, SECOND);
    expect(critterOf(fled, 'moth').fleeing).not.toBeNull();
    expect(Math.abs(at(fled, 'moth') - 500)).toBe(90);
  });

  it('hides at home while it should, and comes out again after', () => {
    const world = garden(
      { id: 'tree', type: 'tree', x: 500 },
      { id: 'sq', type: 'squirrel', x: 700, state: { night: true } },
    );
    const night = run(world, SECOND);
    expect(at(night, 'sq')).toBe(500);
    expect(critterOf(night, 'sq').hidden).toBe(true);
    const sq = night.entities.sq!;
    const day = {
      ...night,
      entities: {
        ...night.entities,
        sq: { ...sq, state: { ...(sq.state as object), night: false } },
      },
    };
    expect(critterOf(run(day, SECOND), 'sq').hidden).toBe(false);
  });

  it('never walks into an impassable zone', () => {
    const world = garden(
      { id: 'river', type: 'river', x: 300 },
      { id: 'moth', type: 'moth', x: 240 },
      { id: 'pip', type: 'kith', x: 220 },
    );
    const fled = run(world, SECOND);
    expect(at(fled, 'moth')).toBe(249);
    expect(critterOf(fled, 'moth').fleeing).toBeNull();
  });

  it('hides on its own side of an impassable zone between it and home', () => {
    const world = garden(
      { id: 'tree', type: 'tree', x: 500 },
      { id: 'river', type: 'river', x: 300 },
      { id: 'sq', type: 'squirrel', x: 100, state: { night: true } },
    );
    const night = run(world, SECOND);
    expect(at(night, 'sq')).toBe(249);
    expect(critterOf(night, 'sq').hidden).toBe(true);
  });

  it('stays put while carried or held', () => {
    for (const holding of [{ carriedBy: 'pip' }, { heldByPlayer: true }]) {
      const world = garden({ id: 'moth', type: 'moth', x: 100, ...holding });
      expect(moveCritters(world, registry, SECOND)).toBe(world);
    }
  });

  it('moves the same way from the same seed', () => {
    const world = garden(
      { id: 'tree', type: 'tree', x: 500 },
      { id: 'sq', type: 'squirrel', x: 650 },
      { id: 'moth', type: 'moth', x: 900 },
      { id: 'pip', type: 'kith', x: 880 },
    );
    const ctx = {
      registry,
      presence: { watching: false },
      live: true,
    } as const;
    const twice = [0, 1].map(() => {
      let w = world;
      for (let i = 0; i < 300; i++) w = step(w, SECOND, [], ctx).world;
      return serialiseWorld(w);
    });
    expect(twice[0]).toBe(twice[1]);
    expect(twice[0]).not.toBe(serialiseWorld(world));
  });
});

describe('critter definitions', () => {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { nearWithin, when, ...calm } = flier.flee;

  it('need the critter state, a known home, a trigger and sound numbers', () => {
    const create = () =>
      createRegistry({
        types: [
          {
            ...squirrel,
            state: z.object({}),
            mind,
            critter: {
              home: 'nest',
              bounds: [10, 0],
              wander: { range: -1, speed: 1, everyMs: 0 },
              flee: {
                speed: 1,
                to: 'home',
                distance: 1,
                ms: 1,
                when: { is: 'startled' },
              },
            },
          },
          {
            ...moth,
            id: 'homeless',
            critter: { ...flier, flee: { ...flier.flee, to: 'home' } },
          },
          { ...moth, id: 'calm', critter: { ...flier, flee: calm } },
          {
            ...moth,
            id: 'muddled',
            state: z.object({
              ...critterShape,
              hidden: z.string().default('no'),
              startledUntil: z.number().default(0),
            }),
          },
        ],
        needs: [],
        meanings: [],
        verbs: [],
      });
    for (const problem of [
      'type "squirrel" critter and mind would both move it',
      'type "squirrel" critter needs state field "tx"',
      'type "squirrel" critter has unknown home type "nest"',
      'type "squirrel" critter has invalid bounds [10, 0]',
      'type "squirrel" critter has a negative or invalid distance, speed or time',
      'type "squirrel" critter reads unknown state field "startled"',
      'type "homeless" critter flees home but has none',
      'type "calm" critter has nothing that makes it flee',
      'type "muddled" critter needs state field hidden: Invalid input: expected boolean, received string',
    ]) {
      expect(create).toThrow(problem);
    }
  });
});
