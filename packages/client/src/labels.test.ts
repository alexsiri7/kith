import { registry } from '@kith/content';
import type { Act } from '@kith/engine';
import { describe, expect, it } from 'vitest';
import { fixture, withState } from './fixture-worlds.js';
import { NOON } from './gallery.js';
import {
  ageOf,
  causeWord,
  doingOf,
  habitText,
  needLabel,
  nounOf,
  realSpan,
  typeNoun,
  verbLabel,
} from './labels.js';

const act = (verb: string, target: Act['target']): Act => ({
  verb,
  target,
  type: null,
  category: 'self',
  need: 'bored',
  before: {},
  until: NOON + 1000,
  tx: 0,
  engagedUntil: null,
  done: false,
});

describe('labels', () => {
  it('name what content defines, and fall back for what it adds', () => {
    expect(needLabel('fear')).toBe('Scared');
    expect(needLabel('thirst')).toBe('Thirst');
    expect(causeWord('tired')).toBe('exhaustion');
    expect(causeWord('drowning')).toBe('drowning');
    expect(verbLabel('rest-in')).toBe('Rest in');
    expect(verbLabel('juggle')).toBe('Juggle');
    expect(typeNoun('beehive')).toBe('the beehive');
    expect(typeNoun('rope-swing')).toBe('the rope swing');
    expect(habitText('lonely:social:kith')).toBe(
      'when lonely → go to a friend',
    );
  });

  it('call a Kith or Tock by name, and anything else by its type', () => {
    const world = fixture();
    expect(nounOf(world, 'Moss')).toBe('Moss');
    expect(nounOf(world, 'tock')).toBe('Tock');
    expect(nounOf(world, 'ball')).toBe('the ball');
    expect(nounOf(world, 'player')).toBe('you');
  });

  it('say what a Kith is doing, and to what', () => {
    const doing = (change: Readonly<Record<string, unknown>>) =>
      doingOf(
        fixture((w) => withState(w, 'Pip', change)),
        registry,
        'Pip',
      );
    expect(doing({ act: act('social', { kind: 'entity', id: 'Moss' }) })).toBe(
      'Going to Moss',
    );
    expect(doing({ act: act('approach', { kind: 'player' }) })).toBe(
      'Coming to you',
    );
    expect(doing({ act: act('juggle', { kind: 'entity', id: 'ball' }) })).toBe(
      'Juggle the ball',
    );
    expect(doing({ asleep: true })).toBe('Asleep');
    expect(doing({ stage: 'egg' })).toBe('');
  });

  it('give an egg its time to hatch in real time', () => {
    const world = fixture((w) =>
      withState(w, 'Pip', {
        stage: 'egg',
        hatchAt: NOON + 45_000 * w.clock.scale,
      }),
    );
    expect(ageOf(world, registry, 'Pip')).toBe('Egg, hatching in 45s');
    expect(realSpan(30 * 60_000)).toBe('30 minutes');
  });
});
