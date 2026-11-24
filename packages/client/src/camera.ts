import type { EntityId, World } from '@kith/engine';
import { VIEW_W, WORLD_W } from './view.js';

export interface Camera {
  /** World x of the view's left edge. */
  readonly x: number;
  /** Real ms when the player last moved it by hand. */
  readonly pannedAt: number;
  /** The Kith it last followed. */
  readonly following: EntityId | null;
}

/** How long after the player last panned the camera goes back to the Kith. */
export const FOLLOW_AFTER_MS = 7_000;

/** The prototype eased 6% of the way each 60 fps frame. */
const EASE_PER_FRAME = 0.06;
const FRAME_MS = 1000 / 60;

export const camera = (x = 0): Camera => ({
  x: clampCamera(x),
  pannedAt: -Infinity,
  following: null,
});

export function clampCamera(x: number): number {
  return Math.max(0, Math.min(WORLD_W - VIEW_W, x));
}

/** Where the camera stands to put world `x` in the middle of the view. */
export function centredOn(x: number): number {
  return clampCamera(x - VIEW_W / 2);
}

/** The player moves the camera; it stays put until it is time to follow again. */
export function panCamera(cam: Camera, x: number, now: number): Camera {
  return { ...cam, x: clampCamera(x), pannedAt: now };
}

/**
 * Eases the camera towards the selected Kith, unless the player panned it in
 * the last `FOLLOW_AFTER_MS`. Selecting another Kith follows it at once.
 */
export function followSelected(
  cam: Camera,
  world: World,
  now: number,
  dtMs: number,
): Camera {
  const selected = world.selectedKith;
  const pannedAt = selected === cam.following ? cam.pannedAt : -Infinity;
  const target = selected === null ? undefined : world.entities[selected];
  if (target === undefined || now - pannedAt < FOLLOW_AFTER_MS) {
    return { ...cam, pannedAt, following: selected };
  }
  const k = 1 - (1 - EASE_PER_FRAME) ** (dtMs / FRAME_MS);
  return {
    x: clampCamera(cam.x + (centredOn(target.x) - cam.x) * k),
    pannedAt,
    following: selected,
  };
}

/** Whether world `x` is within `reach` px of the view. */
export function inView(cam: Camera, x: number, reach: number): boolean {
  return x + reach >= cam.x && x - reach <= cam.x + VIEW_W;
}
