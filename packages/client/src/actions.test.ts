import { registry } from '@kith/content';
import type { World } from '@kith/engine';
import { describe, expect, it } from 'vitest';
import { perform, type Host } from './actions.js';
import type { Action, Tab } from './blocks.js';
import { camera, centredOn } from './camera.js';
import { Controls } from './controls.js';
import { fixture, withState } from './fixture-worlds.js';
import { Notices } from './notices.js';
import { Presentation } from './presentation.js';

/** A page around `world`, recording what reaches beyond commands. */
function page(world: World) {
  const controls = new Controls(registry);
  const notices = new Notices();
  notices.start(world, registry);
  const asked: unknown[] = [];
  const host: Host = {
    registry,
    controls,
    notices,
    moment: () => ({
      world,
      cam: camera(centredOn(400)),
      shown: new Presentation(),
      now: 0,
    }),
    skip: (hours) => asked.push({ skip: hours }),
    setSpeed: (times) => asked.push({ speed: times }),
    startOver: () => asked.push('startOver'),
    setTab: (tab: Tab) => asked.push({ tab }),
  };
  const run = (action: Action) => {
    perform(action, host);
    return controls.take();
  };
  return { run, notices, asked };
}

/** Mid-view, where purchases land while the hand is away. */
const X = 400;

describe('performing', () => {
  it('turns care into commands for the selected Kith', () => {
    const { run } = page(fixture());
    expect(run({ kind: 'tickle' })).toEqual([{ type: 'tickle' }]);
    expect(run({ kind: 'scold' })).toEqual([{ type: 'scold' }]);
    expect(run({ kind: 'select', kith: 'Moss' })).toEqual([
      { type: 'select', kith: 'Moss' },
    ]);
  });

  it('asks for a new name, then names it', () => {
    const { run, notices } = page(fixture());
    expect(run({ kind: 'rename', kith: 'Pip' })).toEqual([]);
    expect(notices.nextDialog()).toEqual({ kind: 'rename', kith: 'Pip' });
    expect(run({ kind: 'name', kith: 'Pip', name: 'Bram' })).toEqual([
      { type: 'rename', kith: 'Pip', name: 'Bram' },
    ]);
  });

  it('chooses a new egg it names when the one chosen has died', () => {
    const { run } = page(fixture((w) => withState(w, 'Pip', { alive: false })));
    expect(run({ kind: 'name', kith: 'egg-1', name: 'Wren' })).toEqual([
      { type: 'rename', kith: 'egg-1', name: 'Wren' },
      { type: 'select', kith: 'egg-1' },
    ]);
  });

  it('buys what the player can afford, and says so', () => {
    const { run, notices } = page(fixture());
    expect(run({ kind: 'buy', sku: 'cake' })).toEqual([
      { type: 'buy', sku: 'cake', x: X },
    ]);
    expect(notices.current(0)).toBe('Bought: seed cake');
  });

  it('says why the shop refused, and buys nothing', () => {
    const poor = fixture((w) => ({ ...w, player: { ...w.player, coins: 5 } }));
    const { run, notices } = page(poor);
    expect(run({ kind: 'buy', sku: 'egg' })).toEqual([]);
    expect(notices.current(0)).toBe('Not enough coins.');
  });

  it('places a free egg where the player is', () => {
    const { run } = page(fixture());
    expect(run({ kind: 'adopt', sku: 'egg' })).toEqual([
      { type: 'adopt', sku: 'egg', x: X },
    ]);
  });

  it('leaves the page’s own changes to it', () => {
    const { run, asked } = page(fixture());
    for (const action of [
      { kind: 'tab', tab: 'brain' },
      { kind: 'skip', hours: 6 },
      { kind: 'speed', times: 60 },
      { kind: 'startOver' },
    ] as const) {
      expect(run(action)).toEqual([]);
    }
    expect(asked).toEqual([
      { tab: 'brain' },
      { skip: 6 },
      { speed: 60 },
      'startOver',
    ]);
  });
});
