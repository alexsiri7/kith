import type { Entity, Registry, Weather, World } from '@kith/engine';
import type { Paint } from '../paint.js';

/** What every sprite may read besides its own entity, built once a frame. */
export interface Scene {
  readonly world: World;
  readonly registry: Registry;
  /** Real milliseconds, for animation only. */
  readonly t: number;
  readonly weather: Weather;
  /** 0 by day, rising to 1 at night: how far colours darken. */
  readonly dark: number;
  /** Kith still looking where the player pointed gaze up while it is the sky. */
  readonly skyPointed: boolean;
  readonly kithCount: number;
  /** Kith alive and hatched. */
  readonly hatchedCount: number;
}

/** Where to draw: the entity's x, and how far above the ground its base is. */
export interface Place {
  readonly x: number;
  readonly lift: number;
}

/** Back to front; within a layer, entities draw in the world's order, but for the selected Kith. */
export const LAYERS = [
  'ground',
  'scenery',
  'item',
  'robot',
  'critter',
  'kith',
] as const;
export type Layer = (typeof LAYERS)[number];

/** A rectangle where a tap or point lands, in world coordinates, top left. */
export interface HitBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** The box `w` wide centred on `x`, from `top` down to `bottom`. */
export const hitBox = (
  x: number,
  w: number,
  top: number,
  bottom: number,
): HitBox => ({ x: x - w / 2, y: top, w, h: bottom - top });

export interface Sprite {
  readonly layer: Layer;
  /** How far, in px, it draws either side of its x: beyond the view it is skipped. */
  readonly reach: number;
  draw(g: Paint, entity: Entity, scene: Scene, at: Place): void;
  /** Drawn above every Kith and never skipped, such as a swarm of bees. */
  front?(g: Paint, entity: Entity, scene: Scene): void;
  /**
   * Where a tap or point lands on it, or null when it cannot be touched;
   * without it, its body's box.
   */
  hit?(entity: Entity, scene: Scene, at: Place): HitBox | null;
  /** Where what it carries is held: `dx` ahead of it, `lift` px up. */
  readonly hold?: { readonly dx: number; readonly lift: number };
}

export const now = (scene: Scene) => scene.world.clock.simTime;
