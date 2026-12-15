import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { aurasReaching } from './aura.js';
import { createEntity, type EntityType } from './entity.js';
import { createRegistry } from './registry.js';
import { createWorld, withEntity, type World } from './world.js';

const kith: EntityType = {
  id: 'kith',
  category: 'kith',
  state: z.object({}),
  body: { w: 24, h: 28 },
  perception: { salience: 1, moving: true },
  affordances: [],
  sprite: 'kith',
};

const doll: EntityType = {
  id: 'doll',
  category: 'toy',
  state: z.object({}),
  body: { w: 10, h: 10, carryable: true },
  perception: { salience: 0.7 },
  affordances: [],
  aura: { within: 50, relief: { lonely: 0.1 } },
  sprite: 'doll',
};

const musicbox: EntityType = {
  id: 'musicbox',
  category: 'gadget',
  state: z.object({ playing: z.boolean().default(false) }),
  body: { w: 20, h: 20 },
  perception: { salience: 0.7 },
  affordances: [],
  aura: { within: 50, when: { is: 'playing' }, relief: { lonely: 0.1 } },
  sprite: 'musicbox',
};

const registry = createRegistry({
  types: [kith, doll, musicbox],
  needs: ['lonely'],
  meanings: [],
  verbs: [],
});

function worldWith(entities: ReturnType<typeof createEntity>[]): World {
  return entities.reduce(withEntity, createWorld(1));
}

const reachingIds = (world: World, id: string) =>
  aurasReaching(world, registry, id).map((r) => r.id);

describe('aurasReaching', () => {
  it('reaches a doll exactly at the aura range, but not one px beyond', () => {
    const pip = createEntity(registry, { id: 'pip', type: 'kith', x: 100 });
    const atEdge = createEntity(registry, {
      id: 'doll-1',
      type: 'doll',
      x: 150,
    });
    expect(reachingIds(worldWith([pip, atEdge]), 'pip')).toEqual(['doll-1']);

    const justBeyond = createEntity(registry, {
      id: 'doll-1',
      type: 'doll',
      x: 151,
    });
    expect(reachingIds(worldWith([pip, justBeyond]), 'pip')).toEqual([]);
  });

  it('reaches on either side of the mind', () => {
    const pip = createEntity(registry, { id: 'pip', type: 'kith', x: 100 });
    const behind = createEntity(registry, {
      id: 'doll-1',
      type: 'doll',
      x: 50,
    });
    expect(reachingIds(worldWith([pip, behind]), 'pip')).toEqual(['doll-1']);
  });

  it('places a carried entity where its carrier is, not at its own x', () => {
    const pip = createEntity(registry, { id: 'pip', type: 'kith', x: 100 });
    const rex = createEntity(registry, { id: 'rex', type: 'kith', x: 120 });
    const carried = createEntity(registry, {
      id: 'doll-1',
      type: 'doll',
      x: 500,
      carriedBy: 'rex',
    });
    expect(reachingIds(worldWith([pip, rex, carried]), 'pip')).toEqual([
      'doll-1',
    ]);

    const farRex = createEntity(registry, { id: 'rex', type: 'kith', x: 500 });
    const stillCarried = createEntity(registry, {
      id: 'doll-1',
      type: 'doll',
      x: 110,
      carriedBy: 'rex',
    });
    expect(reachingIds(worldWith([pip, farRex, stillCarried]), 'pip')).toEqual(
      [],
    );
  });

  it('never reaches from an entity the player holds', () => {
    const pip = createEntity(registry, { id: 'pip', type: 'kith', x: 100 });
    const held = createEntity(registry, {
      id: 'doll-1',
      type: 'doll',
      x: 100,
      heldByPlayer: true,
    });
    expect(reachingIds(worldWith([pip, held]), 'pip')).toEqual([]);
  });

  it('picks the first in-range entity of a type, in world order', () => {
    const pip = createEntity(registry, { id: 'pip', type: 'kith', x: 100 });
    const dollA = createEntity(registry, {
      id: 'doll-a',
      type: 'doll',
      x: 110,
    });
    const dollB = createEntity(registry, { id: 'doll-b', type: 'doll', x: 90 });
    const result = aurasReaching(
      worldWith([pip, dollA, dollB]),
      registry,
      'pip',
    );
    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe('doll-a');
  });

  it('does not let an out-of-range entity use up its type slot', () => {
    const pip = createEntity(registry, { id: 'pip', type: 'kith', x: 100 });
    const dollA = createEntity(registry, {
      id: 'doll-a',
      type: 'doll',
      x: 900,
    });
    const dollB = createEntity(registry, { id: 'doll-b', type: 'doll', x: 90 });
    expect(reachingIds(worldWith([pip, dollA, dollB]), 'pip')).toEqual([
      'doll-b',
    ]);
  });

  it('turns on and off with its `when` condition', () => {
    const pip = createEntity(registry, { id: 'pip', type: 'kith', x: 100 });
    const off = createEntity(registry, {
      id: 'musicbox-1',
      type: 'musicbox',
      x: 100,
      state: { playing: false },
    });
    expect(reachingIds(worldWith([pip, off]), 'pip')).toEqual([]);

    const on = createEntity(registry, {
      id: 'musicbox-1',
      type: 'musicbox',
      x: 100,
      state: { playing: true },
    });
    const world = worldWith([pip, on]);
    expect(aurasReaching(world, registry, 'pip')).toEqual([
      { id: 'musicbox-1', type: 'musicbox', aura: musicbox.aura },
    ]);
  });

  it('never reaches the entity itself, and returns nothing for an unknown mind', () => {
    const pip = createEntity(registry, { id: 'pip', type: 'doll', x: 100 });
    const world = worldWith([pip]);
    expect(aurasReaching(world, registry, 'pip')).toEqual([]);
    expect(aurasReaching(world, registry, 'ghost')).toEqual([]);
  });
});
