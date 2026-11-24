import { z } from 'zod';
import type { Entity } from './entity.js';
import type { Registry } from './registry.js';
import { withEntity, type EntityId, type World } from './world.js';
import { currentsOf, sideOf, type Zone } from './zone.js';

/**
 * How a kicked body flies, bounces and rolls to rest. Distances are px,
 * speeds px per game second and `keep` the fraction of speed kept each game
 * second.
 */
export interface MotionDef {
  /** Pulls the body's height down, in px per game second squared. */
  readonly gravity: number;
  /** Speed kept each game second in the air and on the ground. */
  readonly keep: { readonly air: number; readonly ground: number };
  /** Speed kept bouncing off the ground and off the garden's bounds. */
  readonly bounce: { readonly ground: number; readonly bound: number };
  /** Below these speeds it stops rolling, and stops bouncing. */
  readonly settle: { readonly rolling: number; readonly bouncing: number };
  /** A kick lifts it at `lift + perPower × power`. */
  readonly kick: { readonly lift: number; readonly perPower: number };
  /** The x-range it bounces back into. */
  readonly bounds: readonly [number, number];
  /** At or below this height over an impassable current it splashes down. */
  readonly splashBelow: number;
  /**
   * A player's kick sets this number state field to now + `ms`, so an
   * affordance can tell play that follows one.
   */
  readonly playerKick?: { readonly field: string; readonly ms: number };
}

/**
 * The state fields motion reads and writes: speed along the ground, height
 * above it and speed upwards. A type with `body.motion` spreads this shape
 * into its state.
 */
export const motionShape = {
  vx: z.number().default(0),
  h: z.number().min(0).default(0),
  vh: z.number().default(0),
};

export const motionState = z.object(motionShape);
export type Motion = z.infer<typeof motionState>;

/** Motion integrates in steps no longer than this, about a prototype frame. */
export const MOTION_STEP_MS = 100;

/** Checks a motion definition, phrased to follow `type "<id>" `. */
export function motionProblems(
  def: MotionDef,
  defaults: Readonly<Record<string, unknown>>,
): string[] {
  const problems: string[] = [];
  for (const field of Object.keys(motionShape)) {
    if (typeof defaults[field] !== 'number') {
      problems.push(`motion needs number state field "${field}"`);
    }
  }
  const fraction = (value: number) => value >= 0 && value <= 1;
  if (!(def.gravity >= 0)) problems.push('motion has a negative gravity');
  if (!fraction(def.keep.air) || !fraction(def.keep.ground)) {
    problems.push('motion keeps speed outside [0, 1]');
  }
  if (!fraction(def.bounce.ground) || !fraction(def.bounce.bound)) {
    problems.push('motion bounces outside [0, 1]');
  }
  const amounts = [
    def.settle.rolling,
    def.settle.bouncing,
    def.kick.lift,
    def.kick.perPower,
    def.splashBelow,
  ];
  if (!amounts.every((amount) => amount >= 0)) {
    problems.push('motion has a negative settle, kick or splash');
  }
  if (!(def.bounds[0] <= def.bounds[1])) {
    problems.push(`motion has invalid bounds [${def.bounds.join(', ')}]`);
  }
  const { playerKick } = def;
  if (playerKick !== undefined) {
    if (typeof defaults[playerKick.field] !== 'number') {
      problems.push(
        `motion marks a player's kick in "${playerKick.field}", which is not a number state field`,
      );
    }
    if (!(playerKick.ms >= 0)) {
      problems.push(
        `motion marks a player's kick for invalid ${playerKick.ms} ms`,
      );
    }
  }
  return problems;
}

function motionOf(entity: Entity): Motion {
  return entity.state as Motion;
}

/**
 * Sets a body moving at `vx` along the ground and `vh` upwards, out of
 * whoever carried or held it.
 */
export function launch(
  world: World,
  registry: Registry,
  id: EntityId,
  vx: number,
  vh: number,
): World {
  const entity = world.entities[id];
  const type = entity && registry.types.get(entity.type);
  if (entity === undefined || type === undefined) return world;
  const { h } = motionOf(entity);
  const parsed = type.state.safeParse({
    ...(entity.state as object),
    vx,
    vh,
    h: vh > 0 ? Math.max(h, 1) : h,
  });
  if (!parsed.success) {
    throw new Error(
      `Launch left ${entity.type} ${id} invalid: ${parsed.error.message}`,
    );
  }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { carriedBy, heldByPlayer, ...loose } = entity;
  return withEntity(world, { ...loose, state: parsed.data });
}

/**
 * Kicks a body whose type declares motion `dir`-wards at `power` px per game
 * second, lifting it by its kick; anything else is left as it is.
 */
export function kick(
  world: World,
  registry: Registry,
  id: EntityId,
  dir: -1 | 1,
  power: number,
): World {
  const entity = world.entities[id];
  const motion = entity && registry.types.get(entity.type)?.body.motion;
  if (motion === undefined) return world;
  const { lift, perPower } = motion.kick;
  return launch(world, registry, id, dir * power, lift + perPower * power);
}

/** Marks a body as kicked by the player, when its motion declares `playerKick`. */
export function playerKicked(
  world: World,
  registry: Registry,
  id: EntityId,
): World {
  const entity = world.entities[id];
  const type = entity && registry.types.get(entity.type);
  const mark = type?.body.motion?.playerKick;
  if (entity === undefined || type === undefined || mark === undefined) {
    return world;
  }
  const parsed = type.state.safeParse({
    ...(entity.state as object),
    [mark.field]: world.clock.simTime + mark.ms,
  });
  if (!parsed.success) {
    throw new Error(
      `Kick left ${entity.type} ${id} invalid: ${parsed.error.message}`,
    );
  }
  return withEntity(world, { ...entity, state: parsed.data });
}

const moving = ({ vx, h, vh }: Motion) => vx !== 0 || h > 0 || vh !== 0;

/** One step of `s` game seconds of flight, bounce and roll. */
function fly(def: MotionDef, x: number, m: Motion, s: number) {
  let { vx, h, vh } = m;
  if (h > 0 || vh !== 0) {
    vh -= def.gravity * s;
    h += vh * s;
    if (h <= 0) {
      h = 0;
      vh = -vh * def.bounce.ground;
      if (Math.abs(vh) < def.settle.bouncing) vh = 0;
    }
  }
  if (vx !== 0) {
    x += vx * s;
    const [lo, hi] = def.bounds;
    if (x < lo) [x, vx] = [lo, Math.abs(vx) * def.bounce.bound];
    if (x > hi) [x, vx] = [hi, -Math.abs(vx) * def.bounce.bound];
    vx *= (h > 0 ? def.keep.air : def.keep.ground) ** s;
    if (Math.abs(vx) < def.settle.rolling && h === 0) vx = 0;
  }
  return { x, motion: { vx, h, vh } };
}

/**
 * Moves every loose body whose type declares motion for `dtMs`, in steps of
 * at most `MOTION_STEP_MS` until it comes to rest. A body low enough over an
 * impassable zone with a current splashes down there and stops, for the
 * current to take.
 */
export function moveBodies(
  world: World,
  registry: Registry,
  dtMs: number,
): World {
  let zones: Zone[] | undefined;
  let next = world;
  for (const entity of Object.values(world.entities)) {
    const def = registry.types.get(entity.type)?.body.motion;
    if (
      def === undefined ||
      entity.carriedBy !== undefined ||
      entity.heldByPlayer === true ||
      !moving(motionOf(entity))
    ) {
      continue;
    }
    zones ??= currentsOf(world, registry);
    let { x } = entity;
    let motion = motionOf(entity);
    for (let left = dtMs; left > 0 && moving(motion); left -= MOTION_STEP_MS) {
      ({ x, motion } = fly(
        def,
        x,
        motion,
        Math.min(left, MOTION_STEP_MS) / 1000,
      ));
      const at = x;
      if (
        motion.h <= def.splashBelow &&
        zones.some((zone) => sideOf(zone, at) === 0)
      ) {
        motion = { vx: 0, h: 0, vh: 0 };
      }
    }
    // Unchecked, as brain writes minds: the fields are motion's own, and
    // `fly` keeps the height at or above 0.
    const state = { ...(entity.state as object), ...motion };
    next = withEntity(next, { ...entity, x, state });
  }
  return next;
}
