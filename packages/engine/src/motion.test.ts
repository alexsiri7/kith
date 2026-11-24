import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createEntity, type EntityInit, type EntityType } from './entity.js';
import {
  kick,
  moveBodies,
  motionShape,
  playerKicked,
  type Motion,
  type MotionDef,
} from './motion.js';
import { createRegistry } from './registry.js';
import { step } from './step.js';
import { createWorld, type World } from './world.js';
import { zoneCurrents } from './zone.js';

const motion: MotionDef = {
  gravity: 100,
  keep: { air: 0.9, ground: 0.5 },
  bounce: { ground: 0.5, bound: 0.6 },
  settle: { rolling: 2, bouncing: 10 },
  kick: { lift: 20, perPower: 0.5 },
  bounds: [0, 1000],
  splashBelow: 2,
};

const ball: EntityType = {
  id: 'ball',
  category: 'toy',
  state: z.object(motionShape),
  body: { w: 10, h: 10, floats: true, motion },
  perception: { salience: 0.5 },
  affordances: [],
  sprite: 'ball',
};

const rock: EntityType = {
  ...ball,
  id: 'rock',
  state: z.object({}),
  body: { w: 10, h: 10 },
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
    current: { speed: 10, bank: 14 },
  },
  sprite: 'river',
};

/** A ball that remembers the player's kick for 5 s. */
const marked: EntityType = {
  ...ball,
  id: 'marked',
  state: z.object({ ...motionShape, kickedUntil: z.number().default(0) }),
  body: {
    ...ball.body,
    motion: { ...motion, playerKick: { field: 'kickedUntil', ms: 5000 } },
  },
};

const registry = createRegistry({
  types: [ball, rock, river, marked],
  needs: [],
  meanings: [],
  verbs: [],
});

function garden(...inits: EntityInit[]): World {
  const entities = inits.map((init) => createEntity(registry, init));
  return {
    ...createWorld(1),
    entities: Object.fromEntries(entities.map((e) => [e.id, e])),
  };
}

const motionOf = (world: World, id = 'ball') =>
  world.entities[id]!.state as Motion;
const at = (world: World, id = 'ball') => world.entities[id]!.x;

/** Moves bodies in `dtMs` steps until `ms` have passed. */
function roll(world: World, ms: number, dtMs: number): World {
  for (let t = 0; t < ms; t += dtMs) {
    world = moveBodies(world, registry, dtMs);
  }
  return world;
}

describe('a kicked body', () => {
  it('rises, lands, and rolls to rest', () => {
    const kicked = kick(
      garden({ id: 'ball', type: 'ball', x: 100 }),
      registry,
      'ball',
      1,
      40,
    );
    expect(motionOf(kicked)).toEqual({ vx: 40, h: 1, vh: 40 });
    const flying = roll(kicked, 300, 100);
    expect(motionOf(flying).h).toBeGreaterThan(1);
    expect(at(flying)).toBeGreaterThan(100);
    const rested = roll(kicked, 30_000, 100);
    expect(motionOf(rested)).toEqual({ vx: 0, h: 0, vh: 0 });
    const x = at(rested);
    expect(roll(rested, 10_000, 100)).toBe(rested);
    expect(x).toBeGreaterThan(130);
  });

  it('bounces off its bounds with some of its speed', () => {
    const world = garden({
      id: 'ball',
      type: 'ball',
      x: 995,
      state: { vx: 100 },
    });
    const bounced = moveBodies(world, registry, 100);
    expect(at(bounced)).toBe(1000);
    // 0.6 of its speed back, then a tenth of a second of ground friction.
    expect(motionOf(bounced).vx).toBeCloseTo(-60 * 0.5 ** 0.1);
  });

  it('comes to rest in the same place in one long step as in many short', () => {
    const kicked = kick(
      garden({ id: 'ball', type: 'ball', x: 500 }),
      registry,
      'ball',
      -1,
      80,
    );
    const short = roll(kicked, 360_000, 100);
    const long = moveBodies(kicked, registry, 360_000);
    expect(at(long)).toBe(at(short));
    expect(motionOf(long)).toEqual({ vx: 0, h: 0, vh: 0 });
  });

  it('splashes down in a river and is floated to its bank', () => {
    const world = garden(
      { id: 'river', type: 'river', x: 300 },
      { id: 'ball', type: 'ball', x: 200, state: { vx: 60 } },
    );
    const splashed = roll(world, 2_000, 100);
    expect(motionOf(splashed)).toEqual({ vx: 0, h: 0, vh: 0 });
    expect(at(splashed)).toBeGreaterThanOrEqual(250);
    expect(at(splashed)).toBeLessThanOrEqual(350);
    const ashore = zoneCurrents(splashed, registry, 60_000);
    expect(at(ashore)).toBe(at(splashed) < 300 ? 236 : 364);
  });

  it('flies over a river while it is high', () => {
    const world = garden(
      { id: 'river', type: 'river', x: 300 },
      { id: 'ball', type: 'ball', x: 290, state: { vx: 50, h: 20, vh: 0 } },
    );
    expect(motionOf(moveBodies(world, registry, 100)).vx).not.toBe(0);
  });

  it('stays put while carried or held', () => {
    for (const holding of [{ carriedBy: 'pip' }, { heldByPlayer: true }]) {
      const world = garden({
        id: 'ball',
        type: 'ball',
        x: 100,
        state: { vx: 50 },
        ...holding,
      });
      expect(moveBodies(world, registry, 1000)).toBe(world);
    }
  });

  it('is only kicked when its type declares motion', () => {
    const world = garden({ id: 'rock', type: 'rock', x: 100 });
    expect(kick(world, registry, 'rock', 1, 50)).toBe(world);
    expect(kick(world, registry, 'nothing', 1, 50)).toBe(world);
  });

  it('is taken out of whoever carried it', () => {
    const world = garden({ id: 'ball', type: 'ball', x: 100, carriedBy: 'p' });
    expect(
      kick(world, registry, 'ball', 1, 10).entities.ball,
    ).not.toHaveProperty('carriedBy');
  });
});

describe('the kick command', () => {
  it('kicks a body that declares motion, which then moves', () => {
    const world = garden({ id: 'ball', type: 'ball', x: 500 });
    const { world: kicked } = step(
      world,
      100,
      [{ type: 'kick', target: 'ball', dir: -1, power: 30 }],
      { registry, presence: { watching: false }, live: true },
    );
    expect(at(kicked)).toBeLessThan(500);
    expect(motionOf(kicked).vx).toBeLessThan(0);
    expect(motionOf(kicked).h).toBeGreaterThan(1);
  });

  it('marks a player’s kick where the motion declares one', () => {
    const world = garden(
      { id: 'marked', type: 'marked', x: 500 },
      { id: 'ball', type: 'ball', x: 300 },
    );
    const { world: kicked } = step(
      world,
      100,
      [
        { type: 'kick', target: 'marked', dir: 1, power: 30 },
        { type: 'kick', target: 'ball', dir: 1, power: 30 },
      ],
      { registry, presence: { watching: false }, live: true },
    );
    expect(kicked.entities.marked!.state).toMatchObject({
      kickedUntil: 5100,
    });
    expect(kicked.entities.ball!.state).not.toHaveProperty('kickedUntil');
    expect(playerKicked(world, registry, 'ball')).toBe(world);
    expect(playerKicked(world, registry, 'nothing')).toBe(world);
  });
});

describe('motion definitions', () => {
  it('need the motion state and sound numbers', () => {
    const create = () =>
      createRegistry({
        types: [
          {
            ...ball,
            state: z.object({}),
            body: {
              ...ball.body,
              motion: {
                ...motion,
                gravity: -1,
                keep: { air: 1.5, ground: 0.5 },
                bounce: { ground: 0.5, bound: -0.1 },
                splashBelow: -1,
                bounds: [10, 0],
                playerKick: { field: 'kickedUntil', ms: -1 },
              },
            },
          },
        ],
        needs: [],
        meanings: [],
        verbs: [],
      });
    for (const problem of [
      'type "ball" motion needs number state field "vx"',
      'type "ball" motion has a negative gravity',
      'type "ball" motion keeps speed outside [0, 1]',
      'type "ball" motion bounces outside [0, 1]',
      'type "ball" motion has a negative settle, kick or splash',
      'type "ball" motion has invalid bounds [10, 0]',
      'type "ball" motion marks a player\'s kick in "kickedUntil", which is not a number state field',
      'type "ball" motion marks a player\'s kick for invalid -1 ms',
    ]) {
      expect(create).toThrow(problem);
    }
  });
});
