import { registry } from '@kith/content';
import type { Act, World } from '@kith/engine';
import { describe, expect, it } from 'vitest';
import { fixture, withState } from './fixture-worlds.js';
import { NOON } from './gallery.js';
import {
  headerView,
  rosterView,
  statusView,
  whyLine,
  wishReason,
} from './header.js';
import { kithOf } from './labels.js';
import type { Asked } from './notices.js';

const NONE = new Map<string, Asked>();

/** Pip off to play with the ball, hungry or not when it chose to. */
const playing = (before = 0.6): Act => ({
  verb: 'play',
  target: { kind: 'entity', id: 'ball' },
  type: 'ball',
  category: 'toy',
  need: 'bored',
  before: { bored: before },
  until: NOON + 3_600_000,
  tx: 640,
  engagedUntil: null,
  done: false,
});

const pip = (change: Readonly<Record<string, unknown>>) =>
  fixture((w) => withState(w, 'Pip', change));

const biased = (bias: Readonly<Record<string, unknown>>) =>
  pip({
    act: playing(),
    biases: [{ verb: 'play', until: NOON + 60_000, strength: 1.5, ...bias }],
  });

describe('the header', () => {
  it('names the selected Kith, its age and the coins', () => {
    const world = fixture();
    expect(headerView(world, registry, new Map())).toEqual({
      name: 'Pip',
      age: 'Child, 2.5 days old',
      coins: 120,
    });
  });

  it('says what a dead Kith died of', () => {
    const world = pip({ alive: false });
    expect(headerView(world, registry, new Map([['Pip', 'cold']])).age).toBe(
      'Died of cold',
    );
  });

  it('has a chip for each living Kith once there are two', () => {
    expect(
      rosterView(fixture(), registry).map((c) => [c.name, c.pressed]),
    ).toEqual([
      ['Pip', true],
      ['Moss', false],
    ]);
    const alone = fixture((w) => withState(w, 'Moss', { alive: false }));
    expect(rosterView(alone, registry)).toEqual([]);
  });

  it('tells the garden clock and temperature', () => {
    expect(statusView(fixture(), registry).clock).toMatch(
      /^Day 3, 12:00, -?\d+°C/,
    );
  });
});

describe('the why line', () => {
  const why = (world: World, asked = NONE) =>
    whyLine(world, registry, 'Pip', asked).text;

  it('leads from the need to the act', () => {
    expect(why(pip({ act: playing() }))).toBe('bored → playing with the ball');
    expect(why(pip({ act: playing(0.1) }))).toBe(
      'content → playing with the ball',
    );
  });

  it('keeps the names of those it goes to as they are', () => {
    const going: Act = {
      ...playing(),
      verb: 'social',
      target: { kind: 'entity', id: 'Moss' },
      type: 'kith',
      category: 'kith',
    };
    const world = pip({ act: going });
    expect(statusView(world, registry).doing).toBe('Going to Moss');
    expect(why(world)).toBe('bored → going to Moss');
  });

  it('says when it sleeps, struggles in the river, or is an egg', () => {
    expect(why(pip({ asleep: true }))).toBe('tired → sleeping');
    expect(
      why(pip({ inZone: { zone: 'river', from: -1, until: NOON + 1000 } })),
    ).toBe('scared, soaked → trying to get out');
    expect(whyLine(pip({ stage: 'egg' }), registry, 'Pip', NONE)).toEqual({
      name: null,
      text: 'Pip is still an egg.',
    });
  });

  it('quotes a wish’s reason', () => {
    const world = fixture((w) =>
      withState(w, 'Pip', {
        act: playing(),
        genome: {
          curiosity: 0.9,
          hardiness: 0.5,
          sociability: 0.5,
          learnRate: 1,
          agreeable: 0.5,
        },
        opinions: { ball: 0.2 },
        biases: [
          {
            verb: 'play',
            target: 'ball',
            until: NOON + 60_000,
            strength: 1.5,
            wish: true,
          },
        ],
      }),
    );
    expect(why(world)).toBe(
      'content, curious → playing with the ball “likes it”',
    );
  });

  it('says you asked when the player’s command steers it, else Tock', () => {
    const world = biased({});
    const asked = new Map([['Pip', { verb: 'play', until: NOON + 60_000 }]]);
    expect(why(world, asked)).toBe('bored, you asked → playing with the ball');
    expect(why(world)).toBe('Tock said so → playing with the ball');
    expect(why(biased({ strength: 2, until: NOON - 1 }))).toBe(
      'bored → playing with the ball',
    );
  });

  it('says you asked only for the act asked for, while it lasts', () => {
    const world = biased({});
    const otherVerb = new Map([['Pip', { verb: 'eat', until: NOON + 60_000 }]]);
    expect(why(world, otherVerb)).toBe('Tock said so → playing with the ball');
    const wornOff = new Map([['Pip', { verb: 'play', until: NOON }]]);
    expect(why(world, wornOff)).toBe('Tock said so → playing with the ball');
  });

  it('is not steered by a bias aimed at something else', () => {
    const asked = new Map([['Pip', { verb: 'play', until: NOON + 60_000 }]]);
    expect(why(biased({ target: 'doll' }), asked)).toBe(
      'bored → playing with the ball',
    );
  });
});

describe('a wish’s reason', () => {
  const wish = { verb: 'play', target: 'ball' } as const;
  const reason = (change: Readonly<Record<string, unknown>>) => {
    const world = pip({ opinions: { ball: 0.5 }, ...change });
    return wishReason(world, registry, kithOf(world, registry, 'Pip')!, wish);
  };

  it('is its strongest belief about the thing or the doing', () => {
    const belief = (about: string, text: string, strength: number) => ({
      about,
      feel: 0.5,
      text,
      strength,
    });
    expect(
      reason({
        beliefs: [
          belief('ball', 'balls bounce', 0.4),
          belief('play', 'playing is the best', 0.7),
          belief('bees', 'bees sting', 0.9),
          belief('ball', 'balls roll away', 0.2),
        ],
      }),
    ).toBe('playing is the best');
  });

  it('is what it thinks of that kind of thing, without a belief', () => {
    expect(reason({ beliefs: [] })).toBe('loves it');
    expect(reason({ opinions: {} })).toBe('it wants to');
  });
});
