import { registry } from '@kith/content';
import { withEntity, type World } from '@kith/engine';
import { describe, expect, it } from 'vitest';
import { camera, centredOn } from './camera.js';
import { garden } from './gallery.js';
import { hitTest, pointable } from './hit.js';
import { sceneOf } from './renderer.js';
import { clouds, skyOrb } from './sky.js';
import { GROUND, VIEW_W } from './view.js';

/** What a tap at world point (`x`, `y`) lands on, the camera centred on `x`. */
function tapAt(world: World, x: number, y: number) {
  const cam = camera(centredOn(x));
  const scene = sceneOf(world, registry, 0, false);
  return hitTest(scene, cam, { x: x - cam.x, y });
}

const moved = (world: World, id: string, x: number) =>
  withEntity(world, { ...world.entities[id]!, x });

describe('hitTest', () => {
  it('lands on a Kith’s body', () => {
    const hit = tapAt(garden(), 300, GROUND - 30);
    expect(hit?.target).toEqual({ kind: 'entity', id: 'Pip' });
    expect(hit?.ring.in).toBe('world');
  });

  it('prefers the selected Kith where two overlap', () => {
    const world = moved(garden(), 'Moss', 300);
    expect(tapAt(world, 300, GROUND - 30)?.target).toEqual({
      kind: 'entity',
      id: 'Pip',
    });
    const mossSelected = { ...world, selectedKith: 'Moss' };
    expect(tapAt(mossSelected, 300, GROUND - 30)?.target).toEqual({
      kind: 'entity',
      id: 'Moss',
    });
  });

  it('lands on an item at a Kith’s feet before the Kith', () => {
    const world = moved(garden(), 'doll', 300);
    expect(tapAt(world, 300, GROUND - 10)?.entity?.id).toBe('doll');
  });

  it('lands on the hive where it hangs, right of its post', () => {
    expect(tapAt(garden(), 1082, GROUND - 40)?.entity?.id).toBe('beehive');
  });

  it('never lands on a hidden butterfly', () => {
    const world = garden();
    const butterfly = world.entities['butterfly-2']!;
    const flying = tapAt(world, butterfly.x, GROUND - 60);
    expect(flying?.entity?.id).toBe('butterfly-2');
    const hidden = withEntity(world, {
      ...butterfly,
      state: { ...(butterfly.state as object), hidden: true },
    });
    expect(tapAt(hidden, butterfly.x, GROUND - 60)?.entity?.id).not.toBe(
      'butterfly-2',
    );
  });

  it('lands on the sun, and on open sky, high up by day', () => {
    const world = garden();
    const scene = sceneOf(world, registry, 0, false);
    const sun = skyOrb(scene.weather)!;
    expect(sun.body).toBe('sun');
    const cam = camera(0);
    expect(hitTest(scene, cam, sun)).toEqual({
      target: { kind: 'sky', body: 'sun' },
      ring: { in: 'sky', x: sun.x, y: sun.y, r: sun.r },
    });
    const open = [...Array(VIEW_W).keys()]
      .map((x) => ({ x, y: 10 }))
      .find(
        (p) =>
          Math.hypot(p.x - sun.x, p.y - sun.y) > sun.r + 8 &&
          clouds(0, 0).every((c) => Math.hypot(p.x - c.x, p.y - c.y) >= c.r),
      )!;
    expect(hitTest(scene, cam, open)?.target).toEqual({
      kind: 'sky',
      body: 'sky',
    });
  });

  it('lands on nothing on empty ground', () => {
    expect(tapAt(garden(), 760, GROUND + 30)).toBeNull();
  });
});

describe('pointable', () => {
  it('is what a Kith can name: a Kith, a thing with a meaning, a sky body', () => {
    const world = garden();
    const can = (id: string) =>
      pointable(world, registry, { kind: 'entity', id });
    expect(can('Moss')).toBe(true);
    expect(can('tree')).toBe(true);
    expect(can('lever')).toBe(false);
    expect(pointable(world, registry, { kind: 'sky', body: 'sun' })).toBe(true);
  });
});
