import { registry } from '@kith/content';
import {
  createEntity,
  lexiconOf,
  step,
  withEntity,
  type Command,
  type World,
} from '@kith/engine';
import { describe, expect, it } from 'vitest';
import { camera, centredOn, type Camera } from './camera.js';
import { Controls } from './controls.js';
import { garden } from './gallery.js';
import { MINIMAP } from './minimap.js';
import { Presentation } from './presentation.js';
import { sceneOf } from './renderer.js';
import { skyOrb } from './sky.js';
import { GROUND } from './view.js';

/** Freezes `value` all the way down, so any write to it throws. */
function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

/** The gallery garden with a seed cake on open ground at x 760. */
const WORLD: World = deepFreeze(
  withEntity(
    garden(),
    createEntity(registry, { id: 'cake', type: 'cake', x: 760 }),
  ),
);
const BEFORE = JSON.stringify(WORLD);

/** The gallery garden with an egg at x 380, already selected. */
const EGG_WORLD: World = deepFreeze({
  ...withEntity(
    garden(),
    createEntity(registry, {
      id: 'egg',
      type: 'kith',
      x: 380,
      state: { stage: 'egg', hatchAt: 0 },
    }),
  ),
  selectedKith: 'egg',
});

const entity = (id: string) => ({ kind: 'entity', id }) as const;
const point = (id: string): Command => ({ type: 'point', target: entity(id) });

/**
 * A player's hand on the garden, the camera centred on `focus`. Points are in
 * world coordinates; each input passes `ms` of real time first.
 */
function player(focus: number, world: World = WORLD) {
  const controls = new Controls(registry, () => 0.5);
  const shown = new Presentation();
  let cam: Camera = camera(centredOn(focus));
  let now = 10_000;
  const m = () => ({ world, cam, shown, now });
  const view = (x: number, y: number) => ({ x: x - cam.x, y });
  return {
    controls,
    shown,
    m,
    cam: () => cam,
    wait(ms: number) {
      now += ms;
    },
    down(x: number, y: number) {
      cam = controls.down(m(), view(x, y));
    },
    move(x: number, y: number, ms = 16, mouse = false) {
      now += ms;
      cam = controls.move(m(), view(x, y), mouse);
    },
    up(ms = 16) {
      now += ms;
      cam = controls.up(m());
    },
    tap(x: number, y: number) {
      this.down(x, y);
      this.up(100);
    },
  };
}

describe('tapping', () => {
  it('selects a Kith, and tickles the one already selected', () => {
    const hand = player(460);
    hand.tap(620, GROUND - 50);
    expect(hand.controls.take()).toEqual([
      point('Moss'),
      { type: 'select', kith: 'Moss' },
    ]);
    hand.tap(300, GROUND - 30);
    expect(hand.controls.take()).toEqual([point('Pip'), { type: 'tickle' }]);
    expect(hand.shown.fx.map((fx) => fx.text)).toEqual(['♥']);
  });

  it('only glows a selected egg, and queues no tickle', () => {
    const hand = player(380, EGG_WORLD);
    hand.tap(380, GROUND - 30);
    expect(hand.controls.take()).toEqual([point('egg')]);
    expect(hand.shown.fx.map((fx) => fx.text)).toEqual(['♡']);
  });

  it('uses a gadget or hazard at once, pointing only at what has a name', () => {
    const hand = player(1100);
    hand.down(1135, GROUND - 20);
    expect(hand.controls.take()).toEqual([
      { type: 'use', entity: 'lever', verb: 'use' },
    ]);
    hand.up();
    hand.tap(1082, GROUND - 40);
    expect(hand.controls.take()).toEqual([
      point('beehive'),
      { type: 'use', entity: 'beehive', verb: 'use' },
    ]);
  });

  it('kicks the ball away from a quick tap', () => {
    const hand = player(640);
    hand.tap(630, GROUND - 11);
    expect(hand.controls.take()).toEqual([
      point('ball'),
      { type: 'kick', target: 'ball', dir: 1, power: 205 / 6 },
    ]);
    expect(hand.shown.fx.map((fx) => fx.text)).toEqual(['!']);
  });

  it('spins the top, and uses the music box, with a quick tap', () => {
    const top = player(900);
    top.tap(900, GROUND - 9);
    expect(top.controls.take()).toEqual([
      point('top'),
      { type: 'use', entity: 'top', verb: 'spin' },
    ]);
    const music = player(970);
    music.tap(970, GROUND - 20);
    expect(music.controls.take()).toEqual([
      point('music-box'),
      { type: 'use', entity: 'music-box', verb: 'use' },
    ]);
  });

  it('does nothing with a slow press that never drags', () => {
    const hand = player(900);
    hand.down(900, GROUND - 9);
    hand.up(1_000);
    expect(hand.controls.take()).toEqual([point('top')]);
  });
});

describe('dragging', () => {
  it('carries an item along and puts it down where it is let go', () => {
    const hand = player(760);
    hand.down(760, GROUND - 7);
    hand.move(765, GROUND - 7);
    expect(hand.shown.held).toBeNull();
    hand.move(780, GROUND - 40);
    expect(hand.shown.held).toEqual({ id: 'cake', y: GROUND - 40 });
    hand.move(860, GROUND - 60);
    hand.up();
    expect(hand.controls.take()).toEqual([
      point('cake'),
      { type: 'drag', entity: 'cake', x: 780 },
      { type: 'drag', entity: 'cake', x: 860 },
      { type: 'place', entity: 'cake', x: 860 },
    ]);
    expect(hand.shown.held).toBeNull();
  });

  it('keeps the hand on what it drags when the pointer leaves the view', () => {
    const hand = player(760);
    hand.down(760, GROUND - 7);
    hand.move(780, GROUND - 40);
    hand.controls.leave();
    expect(hand.controls.handX(hand.m().now, hand.cam())).toBe(780);
    hand.move(800, GROUND - 40);
    hand.up();
    expect(hand.controls.take().at(-1)).toEqual({
      type: 'place',
      entity: 'cake',
      x: 800,
    });
  });

  it('throws a ball flung fast, and drops one let go slowly', () => {
    const fling = player(640);
    fling.down(640, GROUND - 11);
    for (const x of [670, 700, 730]) fling.move(x, GROUND - 40);
    fling.up();
    expect(fling.controls.take().slice(-2)).toEqual([
      { type: 'place', entity: 'ball', x: 730 },
      { type: 'kick', target: 'ball', dir: 1, power: 420 / 6 },
    ]);
    const drop = player(640);
    drop.down(640, GROUND - 11);
    for (const x of [628, 616, 604]) drop.move(x, GROUND - 40, 250);
    drop.up();
    expect(drop.controls.take().at(-1)).toEqual({
      type: 'place',
      entity: 'ball',
      x: 604,
    });
  });

  it('slides a structure by where it was grabbed, scrolling at the view’s edge', () => {
    const hand = player(970);
    const start = hand.cam().x;
    hand.down(980, GROUND - 20);
    for (let x = 1000; x <= 1350; x += 50) hand.move(x, GROUND - 20);
    hand.up();
    const commands = hand.controls.take();
    expect(commands[0]).toEqual(point('music-box'));
    expect(commands.at(-2)).toEqual({
      type: 'drag',
      entity: 'music-box',
      x: 1340,
    });
    expect(commands.at(-1)).toEqual({
      type: 'place',
      entity: 'music-box',
      x: 1340,
    });
    expect(hand.cam().x).toBeGreaterThan(start);
  });

  it('pans the camera from where nothing can be picked up', () => {
    const hand = player(1000);
    const start = hand.cam().x;
    hand.down(760, GROUND + 30);
    hand.move(700, GROUND + 30);
    hand.up();
    expect(hand.cam().x).toBe(start + 60);
    expect(hand.controls.take()).toEqual([]);
  });
});

describe('pointing and talking', () => {
  const tree = { x: 380, y: GROUND - 150 };

  it('points where a mouse hovers, telling the Kith once', () => {
    const hand = player(380);
    hand.move(tree.x, tree.y, 16, true);
    hand.move(tree.x + 5, tree.y, 500, true);
    expect(hand.controls.take()).toEqual([point('tree')]);
    expect(hand.shown.pointing?.target).toEqual(entity('tree'));
    hand.wait(1_500);
    hand.move(tree.x, tree.y, 16, true);
    expect(hand.controls.take()).toEqual([point('tree')]);
  });

  it('moves a live ring only where the mouse rests', () => {
    const hand = player(380);
    hand.move(tree.x, tree.y, 16, true);
    hand.move(300, GROUND - 30, 100, true);
    hand.move(300, GROUND + 30, 100, true);
    hand.controls.leave();
    hand.wait(1_000);
    hand.controls.settle(hand.m());
    expect(hand.shown.pointing?.target).toEqual(entity('tree'));
    hand.move(300, GROUND - 30, 16, true);
    hand.move(302, GROUND - 30, 200, true);
    expect(hand.shown.pointing?.target).toEqual(entity('tree'));
    hand.wait(100);
    hand.controls.settle(hand.m());
    expect(hand.shown.pointing?.target).toEqual(entity('Pip'));
    expect(hand.controls.take()).toEqual([point('tree'), point('Pip')]);
  });

  it('points at nothing while the mouse is over the minimap', () => {
    const hand = player(380);
    hand.move(hand.cam().x + MINIMAP.x + 20, MINIMAP.y + 4, 16, true);
    hand.wait(1_000);
    hand.controls.settle(hand.m());
    expect(hand.controls.take()).toEqual([]);
    expect(hand.shown.pointing).toBeNull();
  });

  it('ignores a touch moving with nothing pressed', () => {
    const hand = player(380);
    hand.move(tree.x, tree.y);
    expect(hand.controls.take()).toEqual([]);
    expect(hand.shown.pointing).toBeNull();
  });

  it('says a word naming what is pointed at, for ten seconds', () => {
    const hand = player(400);
    const sun = skyOrb(sceneOf(WORLD, registry, 0, false).weather)!;
    hand.tap(sun.x + hand.cam().x, sun.y);
    hand.controls.say(hand.m(), '  sun ');
    expect(hand.shown.fx.map((fx) => fx.text)).toEqual(['“sun”']);
    const sky = { kind: 'sky', body: 'sun' } as const;
    expect(hand.controls.take()).toEqual([
      { type: 'point', target: sky },
      { type: 'say', text: 'sun', pointing: sky },
    ]);
    hand.wait(10_000);
    hand.controls.say(hand.m(), 'sun');
    hand.controls.say(hand.m(), '   ');
    expect(hand.controls.take()).toEqual([{ type: 'say', text: 'sun' }]);
  });

  it('suggests what to say from what is pointed at', () => {
    const placeholder = (x: number, y: number) => {
      const hand = player(400);
      hand.move(x, y, 16, true);
      return hand.controls.placeholder(hand.m());
    };
    expect(placeholder(300, GROUND - 30)).toBe('Say its name, Pip');
    expect(placeholder(620, GROUND - 50)).toBe("Say its friend's name, Moss");
    expect(placeholder(tree.x, tree.y)).toBe('Name what you’re pointing at');
    expect(placeholder(760, GROUND + 30)).toBe('Say something');
  });

  it('teaches the selected Kith the word for what is pointed at', () => {
    const hand = player(640);
    hand.tap(630, GROUND - 11);
    hand.controls.say(hand.m(), 'ball');
    const commands = hand.controls.take();
    expect(commands).toContainEqual({
      type: 'say',
      text: 'ball',
      pointing: entity('ball'),
    });
    const before = lexiconOf(WORLD, registry, 'Pip');
    expect(before.ball).toBeUndefined();
    const { world } = step(WORLD, 16, commands, {
      registry,
      presence: { watching: true, cameraX: hand.cam().x, handX: 630 },
      live: true,
    });
    expect(lexiconOf(world, registry, 'Pip').ball?.meaning).toBe('ball');
  });
});

describe('buttons', () => {
  it('tickle, scold, select, rename and buy', () => {
    const hand = player(400);
    const { controls } = hand;
    controls.tickle(hand.m());
    controls.scold(hand.m());
    controls.select('Moss');
    controls.rename('egg-1', '  Bean ');
    controls.rename('egg-1', ' ');
    controls.buy(hand.m(), 'cake');
    hand.move(500, GROUND + 30);
    controls.buy(hand.m(), 'cake');
    expect(controls.take()).toEqual([
      { type: 'tickle' },
      { type: 'scold' },
      { type: 'select', kith: 'Moss' },
      { type: 'rename', kith: 'egg-1', name: 'Bean' },
      { type: 'buy', sku: 'cake', x: hand.cam().x + 400 },
      { type: 'buy', sku: 'cake', x: 500 },
    ]);
  });

  it('places purchases mid-view once the hand has been still a while', () => {
    const hand = player(400);
    hand.move(500, GROUND + 30);
    expect(hand.controls.handX(hand.m().now, hand.cam())).toBe(500);
    hand.wait(20_000);
    expect(hand.controls.handX(hand.m().now, hand.cam())).toBe(
      hand.cam().x + 400,
    );
  });
});

describe('the world', () => {
  it('is never written by any input', () => {
    expect(JSON.stringify(WORLD)).toBe(BEFORE);
  });
});
