import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createEntity, type EntityInit, type EntityType } from './entity.js';
import { dragTo, placeAt } from './hand.js';
import { motionShape, type MotionDef } from './motion.js';
import { createRegistry } from './registry.js';
import { step } from './step.js';
import { createWorld, type World } from './world.js';

const motion: MotionDef = {
  gravity: 100,
  keep: { air: 0.9, ground: 0.5 },
  bounce: { ground: 0.5, bound: 0.6 },
  settle: { rolling: 2, bouncing: 10 },
  kick: { lift: 20, perPower: 0.5 },
  bounds: [0, 1000],
  splashBelow: 2,
};

const kith: EntityType = {
  id: 'kith',
  category: 'kith',
  state: z.object({}),
  body: { w: 24, h: 28 },
  perception: { salience: 1 },
  affordances: [],
  sprite: 'kith',
};

const cake: EntityType = {
  id: 'cake',
  category: 'food',
  state: z.object({ givenUntil: z.number().default(0) }),
  body: {
    w: 16,
    h: 12,
    carryable: true,
    draggable: true,
    byHand: { field: 'givenUntil', ms: 5000 },
  },
  perception: { salience: 0.5 },
  affordances: [],
  sprite: 'cake',
};

const ball: EntityType = {
  ...cake,
  id: 'ball',
  category: 'toy',
  state: z.object(motionShape),
  body: { w: 10, h: 10, carryable: true, draggable: true, motion },
};

const rock: EntityType = {
  ...cake,
  id: 'rock',
  state: z.object({}),
  body: { w: 10, h: 10, carryable: true },
};

const shelter: EntityType = {
  id: 'shelter',
  category: 'structure',
  state: z.object({}),
  body: { w: 60, h: 50, draggable: true },
  perception: { salience: 0.5 },
  affordances: [],
  sprite: 'shelter',
};

const river: EntityType = {
  id: 'river',
  category: 'terrain',
  state: z.object({ bridge: z.boolean().default(false) }),
  body: { w: 120, h: 40 },
  perception: { salience: 0.5 },
  affordances: [],
  zone: {
    kind: 'hazard',
    passableWhen: 'bridge',
    fallIn: { effects: [], valence: 0, ms: 0 },
  },
  sprite: 'river',
};

const registry = createRegistry({
  types: [kith, cake, ball, rock, shelter, river],
  needs: [],
  meanings: [],
  verbs: [],
});

function garden(...inits: EntityInit[]): World {
  const base = createWorld(1);
  const entities = inits.map((init) => createEntity(registry, init));
  return {
    ...base,
    clock: { ...base.clock, simTime: 1000 },
    entities: Object.fromEntries(entities.map((e) => [e.id, e])),
  };
}

describe('dragTo', () => {
  it('takes a carryable entity from its carrier into the player’s hand', () => {
    const world = garden(
      { id: 'pip', type: 'kith', x: 100 },
      { id: 'cake', type: 'cake', x: 100, carriedBy: 'pip' },
    );
    const cake = dragTo(world, registry, 'cake', 140).entities.cake!;
    expect(cake).toMatchObject({ x: 140, heldByPlayer: true });
    expect(cake).not.toHaveProperty('carriedBy');
  });

  it('stills a moving body as the player picks it up', () => {
    const world = garden({
      id: 'ball',
      type: 'ball',
      x: 100,
      state: { vx: 80, h: 12, vh: -5 },
    });
    expect(dragTo(world, registry, 'ball', 120).entities.ball).toMatchObject({
      x: 120,
      heldByPlayer: true,
      state: { vx: 0, h: 0, vh: 0 },
    });
  });

  it('slides a draggable structure without taking it into the hand', () => {
    const world = garden({ id: 'shelter', type: 'shelter', x: 100 });
    const shelter = dragTo(world, registry, 'shelter', 300).entities.shelter!;
    expect(shelter.x).toBe(300);
    expect(shelter).not.toHaveProperty('heldByPlayer');
  });
});

describe('placeAt', () => {
  it('puts a held entity down, marking it as placed by hand', () => {
    const world = garden({
      id: 'cake',
      type: 'cake',
      x: 100,
      y: 40,
      heldByPlayer: true,
    });
    expect(placeAt(world, registry, 'cake', 160).entities.cake).toEqual({
      id: 'cake',
      type: 'cake',
      x: 160,
      state: { givenUntil: 6000 },
    });
  });

  it('ignores a carryable entity the player does not hold', () => {
    const world = garden({ id: 'cake', type: 'cake', x: 100 });
    expect(placeAt(world, registry, 'cake', 160)).toBe(world);
  });

  it('drops a structure clear of a zone, on the nearer side', () => {
    const world = garden(
      { id: 'river', type: 'river', x: 500 },
      { id: 'shelter', type: 'shelter', x: 100 },
    );
    const at = (x: number) =>
      placeAt(world, registry, 'shelter', x).entities.shelter!.x;
    expect(at(450)).toBe(410);
    expect(at(520)).toBe(590);
    expect(at(200)).toBe(200);
  });
});

describe('drag and place commands', () => {
  it('leave an entity that is not draggable as it is', () => {
    const world = garden(
      { id: 'rock', type: 'rock', x: 100 },
      { id: 'river', type: 'river', x: 500 },
    );
    const ctx = {
      registry,
      presence: { watching: false },
      live: true,
    } as const;
    const { world: next } = step(
      world,
      0,
      [
        { type: 'drag', entity: 'rock', x: 200 },
        { type: 'place', entity: 'rock', x: 200 },
        { type: 'drag', entity: 'river', x: 200 },
        { type: 'place', entity: 'river', x: 200 },
        { type: 'drag', entity: 'nobody', x: 200 },
      ],
      ctx,
    );
    expect(next.entities).toEqual(world.entities);
  });

  it('carry an item through step and put it down by hand', () => {
    const world = garden({ id: 'cake', type: 'cake', x: 100 });
    const { world: next } = step(
      world,
      0,
      [
        { type: 'drag', entity: 'cake', x: 150 },
        { type: 'drag', entity: 'cake', x: 180 },
        { type: 'place', entity: 'cake', x: 180 },
      ],
      { registry, presence: { watching: false }, live: true },
    );
    expect(next.entities.cake).toEqual({
      id: 'cake',
      type: 'cake',
      x: 180,
      state: { givenUntil: 6000 },
    });
  });
});
