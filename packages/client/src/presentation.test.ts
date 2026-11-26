import { registry, SEED_CAKE_PRICE } from '@kith/content';
import { weatherAt, withEntity, type Act, type World } from '@kith/engine';
import { describe, expect, it } from 'vitest';
import { garden } from './gallery.js';
import {
  FX_MS,
  POINTING_MS,
  Presentation,
  SPEECH_MS,
  THOUGHT_MS,
} from './presentation.js';

const HOUR_MS = 3_600_000;

function going(world: World, id: string, act: Partial<Act>): World {
  const kith = world.entities[id]!;
  const state = kith.state as { act: Act | null };
  return withEntity(world, {
    ...kith,
    state: {
      ...state,
      act: {
        verb: 'play',
        target: null,
        type: null,
        category: 'self',
        need: 'bored',
        before: {},
        until: Infinity,
        tx: kith.x,
        engagedUntil: null,
        done: false,
        ...act,
      },
    },
  });
}

describe('the presentation', () => {
  it('shows what was said until it is old', () => {
    const shown = new Presentation();
    const world = garden();
    shown.observe(
      world,
      registry,
      [{ type: 'said', actor: 'Pip', text: 'mi' }],
      0,
      16,
    );
    expect(shown.bubbles.get('Pip')?.text).toBe('mi');
    shown.observe(world, registry, [], SPEECH_MS - 1, 16);
    expect(shown.bubbles.has('Pip')).toBe(true);
    shown.observe(world, registry, [], SPEECH_MS, 16);
    expect(shown.bubbles.has('Pip')).toBe(false);
  });

  it('shows a Kith thinking of what it sets out to do', () => {
    const shown = new Presentation();
    let world = garden();
    shown.observe(world, registry, [], 0, 16);
    expect(shown.thoughts.size).toBe(0);
    world = going(world, 'Pip', { target: { kind: 'entity', id: 'ball' } });
    shown.observe(world, registry, [], 100, 16);
    expect(shown.thoughts.get('Pip')?.pictures).toEqual(['⚽']);
    shown.observe(world, registry, [], 100 + THOUGHT_MS, 16);
    expect(shown.thoughts.has('Pip')).toBe(false);
    world = going(world, 'Pip', {
      verb: 'approach',
      target: { kind: 'player' },
    });
    shown.observe(world, registry, [], 5_000, 16);
    expect(shown.thoughts.get('Pip')?.pictures).toEqual(['✋']);
  });

  it('floats up what happened, and lets it fade', () => {
    const shown = new Presentation();
    const world = garden();
    shown.observe(
      world,
      registry,
      [
        { type: 'hatch', actor: 'Pip' },
        { type: 'fellIn', actor: 'Moss', target: 'river' },
        { type: 'tockBought', actor: 'tock', sku: 'cake' },
      ],
      0,
      16,
    );
    expect(shown.fx.map((fx) => fx.text)).toEqual([
      '♥',
      '💦',
      `-${SEED_CAKE_PRICE}`,
    ]);
    shown.observe(world, registry, [], FX_MS, 16);
    expect(shown.fx).toEqual([]);
  });

  it('keeps the pointing ring up for ten seconds', () => {
    const shown = new Presentation();
    const world = garden();
    shown.point(
      { target: { kind: 'sky', body: 'sun' }, in: 'sky', x: 100, y: 50, r: 26 },
      0,
    );
    shown.observe(world, registry, [], POINTING_MS - 1, 16);
    expect(shown.pointing).not.toBeNull();
    shown.observe(world, registry, [], POINTING_MS, 16);
    expect(shown.pointing).toBeNull();
  });

  it('takes the pointing ring down when what it rings is gone', () => {
    const shown = new Presentation();
    const world = garden();
    shown.point(
      { target: { kind: 'entity', id: 'ball' }, in: 'world', x: 0, y: 0, r: 9 },
      0,
    );
    shown.observe(world, registry, [], 16, 16);
    expect(shown.pointing).not.toBeNull();
    const { ball, ...rest } = world.entities;
    expect(ball).toBeDefined();
    shown.observe({ ...world, entities: rest }, registry, [], 32, 16);
    expect(shown.pointing).toBeNull();
  });

  it('lets rain fall while it rains, and stops it after', () => {
    const shown = new Presentation();
    const dry = garden();
    let t = dry.clock.simTime;
    while (!weatherAt(dry.seed, t).rain) t += HOUR_MS;
    const wet = { ...dry, clock: { ...dry.clock, simTime: t } };
    shown.observe(wet, registry, [], 0, 16);
    expect(shown.drops.length).toBeGreaterThanOrEqual(45);
    while (weatherAt(dry.seed, t).rain) t += HOUR_MS;
    shown.observe(
      { ...dry, clock: { ...dry.clock, simTime: t } },
      registry,
      [],
      16,
      16,
    );
    expect(shown.drops).toEqual([]);
  });
});
