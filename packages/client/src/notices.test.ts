import { registry } from '@kith/content';
import {
  createEntity,
  withEntity,
  type GameEvent,
  type World,
} from '@kith/engine';
import { describe, expect, it } from 'vitest';
import { fixture, withState } from './fixture-worlds.js';
import { NOON } from './gallery.js';
import { Notices, TOAST_MS } from './notices.js';

const WORLD = fixture();

function started(world: World = WORLD): Notices {
  const notices = new Notices();
  notices.start(world, registry);
  return notices;
}

/** Every toast shown, one after another, from `now`. */
function shownFrom(notices: Notices, now: number): string[] {
  const texts: string[] = [];
  for (let t = now; ; t += TOAST_MS) {
    const text = notices.current(t);
    if (text === null) return texts;
    texts.push(text);
  }
}

const withEgg = (world: World, id = 'egg') =>
  withEntity(
    world,
    createEntity(registry, {
      id,
      type: 'kith',
      x: 380,
      state: { stage: 'egg', hatchAt: NOON + 1000, parents: ['Pip', 'Moss'] },
    }),
  );

describe('toasts', () => {
  it('tell of learning, hazards, warnings, hatches and eggs', () => {
    const told = (events: readonly GameEvent[]) => {
      const notices = started();
      notices.observe(WORLD, registry, events, 0);
      return shownFrom(notices, 0);
    };
    expect(
      told([
        { type: 'learnedSkill', actor: 'Pip', skill: 'hunger:eat:food' },
        { type: 'unlearnedSkill', actor: 'Pip', skill: 'bored:play:toy' },
        { type: 'learnedWord', actor: 'Pip', word: 'ball' },
        { type: 'forgotWord', actor: 'Moss', word: 'sky' },
        { type: 'stung', actor: 'Pip', target: 'beehive' },
        { type: 'pricked', actor: 'Pip', target: 'cactus' },
      ]),
    ).toEqual([
      '💡 Pip learned: when hungry → eat food',
      '🌫️ Pip lost the habit: when bored → play with a toy',
      '💬 Pip learned “ball”',
      '🌫️ Moss forgot “sky”',
      'Ouch! Pip got stung by the bees.',
      'Pip poked the cactus. Ouch.',
    ]);
    expect(
      told([
        { type: 'sick', actor: 'Pip', target: 'mushroom' },
        { type: 'gotHoney', actor: 'Pip', target: 'beehive' },
        { type: 'fellIn', actor: 'Pip', target: 'river' },
        { type: 'warned', actor: 'Moss', target: 'Pip' },
        { type: 'hatch', actor: 'Pip' },
        { type: 'eggLaid', actor: 'Moss', target: 'egg' },
      ]),
    ).toEqual([
      'Pip ate a red mushroom and feels sick.',
      'Pip got some honey!',
      'Splash! Pip fell into the river.',
      'Moss warned Pip away from danger.',
      'Pip hatched!',
      'Moss made an egg!',
    ]);
    expect(
      told([
        { type: 'shelterDamaged', actor: 'storm', target: 'shelter' },
        { type: 'bridgeRaised', actor: 'storm', target: 'river' },
        { type: 'bought', actor: 'cake', sku: 'cake' },
      ]),
    ).toEqual([
      'A storm damaged a shelter.',
      'A storm raised the bridge.',
      'Bought: seed cake',
    ]);
  });

  it('show one at a time, each for its while, and never the same twice', () => {
    const notices = started();
    notices.toast('a', 0);
    notices.toast('b', 0);
    notices.toast('a', 0);
    expect(notices.current(0)).toBe('a');
    notices.toast('a', 10);
    expect(notices.current(TOAST_MS - 1)).toBe('a');
    expect(notices.current(TOAST_MS)).toBe('b');
    expect(notices.current(2 * TOAST_MS)).toBeNull();
  });

  it('drop the oldest waiting once six wait', () => {
    const notices = started();
    for (const text of ['1', '2', '3', '4', '5', '6', '7']) {
      notices.toast(text, 0);
    }
    expect(shownFrom(notices, 0)).toEqual(['2', '3', '4', '5', '6', '7']);
  });

  it('tell once when a Kith comes to stop at the river', () => {
    const notices = started();
    const wary = withState(WORLD, 'Pip', { opinions: { river: -1 } });
    notices.observe(wary, registry, [], 0);
    notices.observe(wary, registry, [], 1);
    expect(shownFrom(notices, 0)).toEqual(['💡 Pip is wary of the river now']);
    const already = started(wary);
    already.observe(wary, registry, [], 0);
    expect(already.current(0)).toBeNull();
  });

  it('are not raised by time caught up on, which welcomes the player back', () => {
    const notices = started();
    const events: GameEvent[] = [{ type: 'hatch', actor: 'Pip' }];
    notices.caughtUp(WORLD, registry, events, NOON - 3_600_000, true);
    expect(notices.current(0)).toBeNull();
    expect(notices.nextDialog()).toMatchObject({ kind: 'homecoming' });
  });

  it('keep a wariness learned while away untold, then and on return', () => {
    const notices = started();
    const wary = withState(WORLD, 'Pip', { opinions: { river: -1 } });
    notices.caughtUp(wary, registry, [], NOON - 3_600_000, true);
    notices.observe(wary, registry, [], 0);
    expect(notices.current(0)).toBeNull();
  });

  it('does not welcome the player back for a stretch too short to mention', () => {
    const notices = started();
    notices.caughtUp(WORLD, registry, [], NOON - 3_600_000, false);
    expect(notices.nextDialog()).toBeNull();
  });
});

describe('dialogs', () => {
  it('ask to name an egg new to the garden, but not those it began with', () => {
    expect(started(withEgg(WORLD)).nextDialog()).toBeNull();
    const notices = started();
    const laid = withEgg(WORLD);
    notices.observe(laid, registry, [], 0);
    notices.observe(laid, registry, [], 1);
    expect(notices.nextDialog()).toEqual({ kind: 'eggName', kith: 'egg' });
    notices.closeDialog();
    expect(notices.nextDialog()).toBeNull();
  });

  it('mourn each death with its cause, before the homecoming it came in', () => {
    const notices = started();
    const died: GameEvent = { type: 'died', actor: 'Moss', cause: 'cold' };
    notices.caughtUp(withEgg(WORLD), registry, [died], 0, true);
    expect(notices.causes.get('Moss')).toBe('cold');
    const asked = [];
    for (let d = notices.nextDialog(); d !== null; d = notices.nextDialog()) {
      asked.push(d.kind);
      notices.closeDialog();
    }
    expect(asked).toEqual(['memorial', 'eggName', 'homecoming']);
  });

  it('mourns a death even in a stretch too short for the homecoming overlay', () => {
    const notices = started();
    const died: GameEvent = { type: 'died', actor: 'Moss', cause: 'cold' };
    notices.caughtUp(withEgg(WORLD), registry, [died], 0, false);
    expect(notices.causes.get('Moss')).toBe('cold');
    const asked = [];
    for (let d = notices.nextDialog(); d !== null; d = notices.nextDialog()) {
      asked.push(d.kind);
      notices.closeDialog();
    }
    expect(asked).toEqual(['memorial', 'eggName']);
  });

  it('ask the player’s own questions after those already waiting', () => {
    const notices = started();
    const died: GameEvent = { type: 'died', actor: 'Moss', cause: 'cold' };
    notices.observe(WORLD, registry, [died], 0);
    notices.ask({ kind: 'rename', kith: 'Pip' });
    expect(notices.nextDialog()).toMatchObject({ kind: 'memorial' });
    notices.closeDialog();
    expect(notices.nextDialog()).toEqual({ kind: 'rename', kith: 'Pip' });
  });
});
