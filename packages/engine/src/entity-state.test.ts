import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { Entity, EntityType } from './entity.js';
import {
  anyAbove,
  between,
  isLoose,
  setDown,
  stepToward,
  withFields,
  withValidState,
} from './entity-state.js';
import { createWorld, withEntity, type World } from './world.js';

const pebble: Entity = {
  id: 'p1',
  type: 'pebble',
  x: 10,
  state: { a: 1, b: 2 },
};

const type: EntityType = {
  id: 'pebble',
  category: 'toy',
  state: z.object({ a: z.number().min(0), b: z.number().default(0) }),
  body: { w: 10, h: 10 },
  perception: { salience: 1 },
  affordances: [],
  sprite: 'pebble',
};

const worldWith = (...entities: Entity[]): World =>
  entities.reduce(withEntity, createWorld(1));

describe('withFields', () => {
  it('writes the change over the state, keeping the other fields', () => {
    const world = withFields(worldWith(pebble), 'p1', { b: 5 });
    expect(world.entities.p1).toEqual({ ...pebble, state: { a: 1, b: 5 } });
  });

  it('moves the entity when given an x', () => {
    const world = withFields(worldWith(pebble), 'p1', {}, 40);
    expect(world.entities.p1).toEqual({ ...pebble, x: 40 });
  });

  it('refuses an entity without state fields, or none at all', () => {
    const bare = { ...pebble, state: 3 };
    expect(() => withFields(worldWith(bare), 'p1', { b: 5 })).toThrow();
    expect(() => withFields(worldWith(), 'p1', { b: 5 })).toThrow();
  });
});

describe('withValidState', () => {
  it('returns the parsed state with the change written in', () => {
    expect(withValidState(pebble, type, { a: 7 }, 'Test')).toEqual({
      a: 7,
      b: 2,
    });
  });

  it('throws when the change leaves the state invalid', () => {
    expect(() => withValidState(pebble, type, { a: -1 }, 'Test')).toThrow();
  });
});

describe('isLoose and setDown', () => {
  const carried: Entity = { ...pebble, carriedBy: 'kith1' };
  const held: Entity = { ...pebble, heldByPlayer: true };

  it('tells loose from carried and held', () => {
    expect(isLoose(pebble)).toBe(true);
    expect(isLoose({ ...pebble, heldByPlayer: false })).toBe(true);
    expect(isLoose(carried)).toBe(false);
    expect(isLoose(held)).toBe(false);
  });

  it('frees a carried or held entity, keeping the rest', () => {
    expect(setDown(carried)).toEqual(pebble);
    expect(setDown(held)).toEqual(pebble);
    expect(setDown(carried, 25)).toEqual({ ...pebble, x: 25 });
    expect(isLoose(setDown(held, 25))).toBe(true);
  });
});

describe('between', () => {
  it('maps 0..1 onto the range', () => {
    expect(between(0, [10, 20])).toBe(10);
    expect(between(0.25, [10, 20])).toBe(12.5);
    expect(between(1, [10, 20])).toBe(20);
  });
});

describe('anyAbove', () => {
  it('holds when some need is above its level, counting a missing need as 0', () => {
    expect(anyAbove({ hunger: 0.8, sleep: 0.1 }, { hunger: 0.7 })).toBe(true);
    expect(anyAbove({ hunger: 0.7 }, { hunger: 0.7 })).toBe(false);
    expect(anyAbove({}, { hunger: 0 })).toBe(false);
    expect(anyAbove({}, { hunger: -0.1 })).toBe(true);
    expect(anyAbove({ hunger: 1 }, {})).toBe(false);
  });
});

describe('stepToward', () => {
  it('walks at speed for the time given, either way', () => {
    expect(stepToward(100, 200, 50, 1000)).toBe(150);
    expect(stepToward(100, 0, 50, 500)).toBe(75);
  });

  it('stops at the target rather than overshooting', () => {
    expect(stepToward(100, 110, 50, 1000)).toBe(110);
    expect(stepToward(100, 100, 50, 1000)).toBe(100);
  });
});
