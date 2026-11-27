import { registry } from '@kith/content';
import { createEntity, withEntity, type World } from '@kith/engine';
import { describe, expect, it } from 'vitest';
import {
  eggNames,
  eggNameView,
  greeting,
  homecomingView,
  memorialView,
  suggestNames,
} from './dialogs.js';
import { fixture, withState } from './fixture-worlds.js';
import { NOON } from './gallery.js';

const HOUR_MS = 3_600_000;

const egg = (parents: readonly string[]) => (world: World) =>
  withEntity(
    world,
    createEntity(registry, {
      id: 'egg',
      type: 'kith',
      x: 380,
      state: {
        stage: 'egg',
        hatchAt: NOON + 4 * HOUR_MS * world.clock.scale,
        parents,
      },
    }),
  );

describe('naming eggs', () => {
  it('suggests two different names for the first two eggs', () => {
    const draws = [0.25, 0.25, 0.25, 0.75];
    expect(suggestNames(() => draws.shift()!)).toEqual(['Tansy', 'Fen']);
  });

  it('tells who made the egg and when it hatches', () => {
    const view = eggNameView(
      fixture(egg(['Pip', 'Moss'])),
      registry,
      'egg',
      () => 0,
    );
    expect(view.text).toBe(
      'Pip and Moss made an egg together. It will hatch in about 4.0 hours.',
    );
    expect(view.placeholder).toBe('Pip');
    expect(eggNameView(fixture(egg([])), registry, 'egg', () => 0).text).toBe(
      'A new egg for the garden.',
    );
  });

  it('takes the suggestions for names left blank, never the same twice', () => {
    expect(eggNames(['', ' Wren '], ['Pip', 'Moss'])).toEqual(['Pip', 'Wren']);
    expect(eggNames(['Pip', 'Pip'], ['Moss', 'Fen'])).toEqual([
      'Pip',
      'Pip II',
    ]);
  });
});

describe('the memorial', () => {
  const dead = (world: World) => withState(world, 'Moss', { alive: false });

  it('keeps the moments it shared, and goes back to the others', () => {
    const world = fixture(dead, (w) => ({
      ...w,
      moments: [
        { simTime: 0, kith: 'Moss', text: 'Moss hatched.' },
        { simTime: 1, kith: 'Pip', text: 'Pip hatched.' },
      ],
    }));
    expect(memorialView(world, registry, 'Moss', 'cold')).toEqual({
      title: 'Moss has died',
      cause: 'Moss died of cold, aged 2.5 days.',
      moments: ['Moss hatched.'],
      button: 'Go back to the others',
      action: null,
    });
  });

  it('chooses a living Kith when the one chosen died', () => {
    const world = fixture(dead, egg([]), (w) => ({
      ...w,
      selectedKith: 'Moss',
    }));
    expect(memorialView(world, registry, 'Moss', 'hunger').action).toEqual({
      kind: 'select',
      kith: 'Pip',
    });
  });

  it('offers a new egg of its kind when none is left', () => {
    const world = fixture(dead, (w) => withState(w, 'Pip', { alive: false }));
    expect(memorialView(world, registry, 'Moss', 'health')).toMatchObject({
      cause: 'Moss died of ill health, aged 2.5 days.',
      button: 'Place a new egg',
      action: { kind: 'adopt', sku: 'egg' },
    });
  });
});

describe('coming home', () => {
  it('says how long the player was away, in minutes or hours', () => {
    const world = fixture();
    expect(
      homecomingView(world, registry, { hours: 0.5, lines: ['Quiet.'] }),
    ).toEqual({
      title: 'You were away 30 minutes',
      lines: ['Quiet.'],
      button: 'Go to Pip',
    });
    const eggs = fixture((w) => withState(w, 'Pip', { stage: 'egg' }));
    expect(
      homecomingView(eggs, registry, { hours: 6, lines: [] }),
    ).toMatchObject({
      title: 'You were away 6.0 hours',
      button: 'Back to the egg',
    });
    const dead = fixture((w) => withState(w, 'Pip', { alive: false }));
    expect(homecomingView(dead, registry, { hours: 6, lines: [] }).button).toBe(
      'Back to the garden',
    );
  });

  it('greets the player by the word it knows for them', () => {
    const knows = fixture((w) =>
      withState(w, 'Pip', {
        lexicon: { alex: { meaning: 'you', strength: 0.8 } },
      }),
    );
    expect(greeting(knows, registry, 'Pip')).toBe('alex!');
    expect(greeting(fixture(), registry, 'Pip')).toBeNull();
  });
});
