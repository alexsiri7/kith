import { registry } from '@kith/content';
import { weatherAt, withEntity, type World } from '@kith/engine';
import { describe, expect, it } from 'vitest';
import { camera } from './camera.js';
import { garden } from './gallery.js';
import { MINIMAP, minimapWorldX } from './minimap.js';
import { Presentation } from './presentation.js';
import { RecordingPaint } from './recording-paint.js';
import { render, ringRound, sceneOf, visible } from './renderer.js';
import { GROUND, VIEW_W, WORLD_W } from './view.js';

const HOUR_MS = 3_600_000;

const ids = (world: World, x: number) =>
  visible(world, registry, camera(x)).map(({ entity }) => entity.id);

/** The garden at the first hour from noon whose weather passes `test`. */
function gardenWhen(test: (w: ReturnType<typeof weatherAt>) => boolean) {
  const world = garden();
  for (let t = world.clock.simTime; ; t += HOUR_MS) {
    if (test(weatherAt(world.seed, t))) {
      return { ...world, clock: { ...world.clock, simTime: t } };
    }
  }
}

function drawn(world: World, cameraX = 0, shown = new Presentation()) {
  const g = new RecordingPaint();
  const scene = sceneOf(world, registry, 1_000, false);
  render(g, 1, scene, camera(cameraX), shown);
  return g.log;
}

describe('the renderer', () => {
  it('draws only what is in view', () => {
    const left = ids(garden(), 0);
    expect(left).toEqual(expect.arrayContaining(['Pip', 'tree', 'shelter']));
    expect(left).not.toContain('cactus');
    expect(left).not.toContain('flowers');
    const right = ids(garden(), WORLD_W - VIEW_W);
    expect(right).toEqual(expect.arrayContaining(['cactus', 'flowers']));
    expect(right).not.toContain('Pip');
  });

  it('draws scenery, then items, Tock, critters and Kith, then what they carry', () => {
    let world = garden();
    world = withEntity(world, { ...world.entities.ball!, carriedBy: 'Pip' });
    const order = ids(world, 0);
    const at = (id: string) => order.indexOf(id);
    expect(at('river')).toBe(-1);
    expect(at('tree')).toBeLessThan(at('doll'));
    expect(at('doll')).toBeLessThan(at('tock'));
    expect(at('tock')).toBeLessThan(at('butterfly-1'));
    expect(at('butterfly-1')).toBeLessThan(at('Pip'));
    expect(at('Pip')).toBeLessThan(at('ball'));
    const ball = visible(world, registry, camera(0)).find(
      ({ entity }) => entity.id === 'ball',
    );
    expect(ball?.at).toEqual({ x: world.entities.Pip!.x, lift: 19 });
  });

  it('lifts what the player holds to the pointer, never below the grass', () => {
    const base = garden();
    const world = withEntity(base, {
      ...base.entities.doll!,
      heldByPlayer: true,
    });
    const lift = (y: number) =>
      visible(world, registry, camera(0), { id: 'doll', y }).find(
        ({ entity }) => entity.id === 'doll',
      )?.at.lift;
    expect(lift(GROUND - 60)).toBe(60);
    expect(lift(GROUND - 8)).toBe(8);
    expect(lift(GROUND + 20)).toBe(8);
  });

  it('keeps the pointing ring round its entity wherever it goes', () => {
    const base = garden();
    const ring = {
      target: { kind: 'entity', id: 'ball' },
      in: 'world',
      x: 2,
      y: GROUND - 10,
      r: 12,
      at: 0,
    } as const;
    const round = (world: World) =>
      ringRound(visible(world, registry, camera(0)), ring);
    const ball = base.entities.ball!;
    expect(round(base)).toMatchObject({ x: ball.x + 2, y: GROUND - 10 });
    const carried = withEntity(base, { ...ball, carriedBy: 'Pip' });
    expect(round(carried)).toMatchObject({
      x: base.entities.Pip!.x + 2,
      y: GROUND - 29,
    });
    const entities = { ...base.entities };
    delete entities.ball;
    expect(round({ ...base, entities })).toBeNull();
  });

  it('draws the squirrel over its tree whichever was planted first', () => {
    const { squirrel, ...rest } = garden().entities;
    const world = { ...garden(), entities: { squirrel: squirrel!, ...rest } };
    const order = ids(world, 0);
    expect(order.indexOf('tree')).toBeLessThan(order.indexOf('squirrel'));
  });

  it('draws the selected Kith in front of the others', () => {
    for (const selectedKith of ['Pip', 'Moss']) {
      const order = ids({ ...garden(), selectedKith }, 0);
      expect(order.filter((id) => id === 'Pip' || id === 'Moss').at(-1)).toBe(
        selectedKith,
      );
    }
  });

  it.each([
    ['by day', gardenWhen((w) => !w.rain && !w.night)],
    ['at night', gardenWhen((w) => w.night && !w.rain)],
    ['in a storm', gardenWhen((w) => w.storm)],
    ['in snow', gardenWhen((w) => w.snow)],
  ])('draws the whole garden %s', (_, world) => {
    const shown = new Presentation();
    shown.observe(world, registry, [], 1_000, 16);
    for (const x of [0, 800, WORLD_W - VIEW_W]) {
      const log = drawn(world, x, shown).join('\n');
      expect(log).not.toMatch(/NaN|undefined|Infinity/);
      // The minimap's view box.
      expect(log).toContain(
        `strokeRect(${MINIMAP.x + (x * MINIMAP.w) / WORLD_W}, ${MINIMAP.y}, 60, ${MINIMAP.h})`,
      );
    }
  });

  it('draws what Kith and Tock say, under what floats up', () => {
    const world = garden();
    const shown = new Presentation();
    shown.floatUp('“sun”', 300, GROUND - 150, '#6fbf93', 1_000);
    shown.observe(
      world,
      registry,
      [
        { type: 'said', actor: 'Pip', text: 'ba mi' },
        { type: 'said', actor: 'tock', text: 'Hello' },
      ],
      1_000,
      16,
    );
    const log = drawn(world, 0, shown);
    expect(log.some((line) => line.startsWith('fillText(ba mi'))).toBe(true);
    expect(log.some((line) => line.startsWith('fillText(Hello'))).toBe(true);
    const at = (text: string) =>
      log.findIndex((line) => line.startsWith(`fillText(${text}`));
    expect(at('“sun”')).toBeGreaterThan(at('ba mi'));
  });
});

describe('the minimap', () => {
  it('jumps to where it is tapped', () => {
    expect(minimapWorldX(MINIMAP.x, MINIMAP.y)).toBe(0);
    expect(minimapWorldX(MINIMAP.x + MINIMAP.w / 2, MINIMAP.y + 4)).toBe(
      WORLD_W / 2,
    );
    expect(minimapWorldX(MINIMAP.x + MINIMAP.w + 3, 4)).toBe(WORLD_W);
  });

  it('ignores taps elsewhere', () => {
    expect(minimapWorldX(400, 10)).toBeNull();
    expect(minimapWorldX(50, 100)).toBeNull();
  });
});
