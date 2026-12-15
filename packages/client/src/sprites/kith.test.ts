import { registry } from '@kith/content';
import { createWorld, weatherAt, type Entity, type World } from '@kith/engine';
import { describe, expect, it } from 'vitest';
import { attentionX, kithHue } from './kith.js';
import type { Scene } from './sprite.js';

const entityAt = (id: string): Entity =>
  ({ id, type: 'kith', x: 0, state: {} }) as Entity;

describe('kithHue', () => {
  it('gives the same id the same hue on two different entity objects', () => {
    expect(kithHue(entityAt('pip'))).toBe(kithHue(entityAt('pip')));
  });

  it('gives every id an integer hue in [0, 360)', () => {
    for (let i = 0; i < 20; i++) {
      const hue = kithHue(entityAt(`kith-${i}`));
      expect(Number.isInteger(hue)).toBe(true);
      expect(hue).toBeGreaterThanOrEqual(0);
      expect(hue).toBeLessThan(360);
    }
  });

  it('spreads many ids across more than one hue', () => {
    const hues = new Set(
      Array.from({ length: 20 }, (_, i) => kithHue(entityAt(`kith-${i}`))),
    );
    expect(hues.size).toBeGreaterThan(1);
  });
});

function sceneWith(skyPointed: boolean): Scene {
  const world: World = {
    ...createWorld(1),
    clock: { ...createWorld(1).clock, simTime: 1000 },
  };
  return {
    world,
    registry,
    t: 0,
    weather: weatherAt(world.seed, world.clock.simTime),
    dark: 0,
    skyPointed,
    kithCount: 1,
    hatchedCount: 1,
  };
}

const kithWith = (look: unknown, act: unknown): Entity =>
  ({ id: 'pip', type: 'kith', x: 0, state: { look, act } }) as Entity;

describe('attentionX', () => {
  it('looks where the player pointed while still within its look', () => {
    const entity = kithWith({ x: 42, until: 2000 }, null);
    expect(attentionX(entity, sceneWith(false))).toBe(42);
  });

  it('falls through to what it is doing once the sky is pointed at', () => {
    const entity = kithWith({ x: 42, until: 2000 }, null);
    expect(attentionX(entity, sceneWith(true))).toBeNull();
  });

  it('looks towards what it is doing once its look has expired', () => {
    const entity = kithWith(
      { x: 42, until: 500 },
      { verb: 'play', done: false, tx: 300 },
    );
    expect(attentionX(entity, sceneWith(false))).toBe(300);
  });

  it('holds no attention while wandering', () => {
    const entity = kithWith(
      { x: 42, until: 500 },
      { verb: 'wander', done: false, tx: 300 },
    );
    expect(attentionX(entity, sceneWith(false))).toBeNull();
  });

  it('holds no attention while idling', () => {
    const entity = kithWith(
      { x: 42, until: 500 },
      { verb: 'idle', done: false, tx: 300 },
    );
    expect(attentionX(entity, sceneWith(false))).toBeNull();
  });

  it('holds no attention once its act is done', () => {
    const entity = kithWith(
      { x: 42, until: 500 },
      { verb: 'play', done: true, tx: 300 },
    );
    expect(attentionX(entity, sceneWith(false))).toBeNull();
  });
});
