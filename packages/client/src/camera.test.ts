import { describe, expect, it } from 'vitest';
import {
  camera,
  centredOn,
  FOLLOW_AFTER_MS,
  followSelected,
  inView,
  panCamera,
} from './camera.js';
import { garden } from './gallery.js';
import { VIEW_W, WORLD_W } from './view.js';

const world = garden();
const pip = world.entities.Pip!;

describe('the camera', () => {
  it('stays within the world', () => {
    expect(camera(-50).x).toBe(0);
    expect(camera(WORLD_W).x).toBe(WORLD_W - VIEW_W);
    expect(centredOn(WORLD_W)).toBe(WORLD_W - VIEW_W);
  });

  it('eases towards the selected Kith, the same at any frame rate', () => {
    const start = camera(1200);
    const once = followSelected(start, world, 0, 32);
    const twice = followSelected(
      followSelected(start, world, 0, 16),
      world,
      16,
      16,
    );
    expect(once.x).toBeLessThan(start.x);
    expect(once.x).toBeGreaterThan(centredOn(pip.x));
    expect(twice.x).toBeCloseTo(once.x, 6);
    let cam = start;
    for (let t = 0; t < 10_000; t += 16)
      cam = followSelected(cam, world, t, 16);
    expect(cam.x).toBeCloseTo(centredOn(pip.x), 3);
  });

  it('stays where the player panned it, then goes back to the Kith', () => {
    const following = followSelected(camera(), world, 0, 16);
    const panned = panCamera(following, 1500, 1_000);
    expect(panned.x).toBe(1500);
    const soon = followSelected(panned, world, 1_000 + FOLLOW_AFTER_MS - 1, 16);
    expect(soon.x).toBe(1500);
    const later = followSelected(panned, world, 1_000 + FOLLOW_AFTER_MS, 16);
    expect(later.x).toBeLessThan(1500);
  });

  it('follows a newly selected Kith at once, even just after panning', () => {
    const panned = panCamera(
      followSelected(camera(), world, 0, 16),
      1500,
      1_000,
    );
    const moss = followSelected(
      panned,
      { ...world, selectedKith: 'Moss' },
      1_100,
      16,
    );
    expect(moss.following).toBe('Moss');
    expect(moss.x).toBeLessThan(1500);
  });

  it('sees what is within reach of the view', () => {
    const cam = camera(1000);
    expect(inView(cam, 1000 + VIEW_W / 2, 0)).toBe(true);
    expect(inView(cam, 950, 60)).toBe(true);
    expect(inView(cam, 950, 40)).toBe(false);
    expect(inView(cam, 1000 + VIEW_W + 30, 40)).toBe(true);
    expect(inView(cam, 1000 + VIEW_W + 50, 40)).toBe(false);
  });
});
