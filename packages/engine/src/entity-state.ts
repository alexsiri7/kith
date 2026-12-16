import type { Entity, EntityType } from './entity.js';
import type { Levels } from './mind.js';
import { withEntity, type EntityId, type World } from './world.js';

export function isRecord(
  value: unknown,
): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Writes `change` into entity `id`'s state, and optionally moves it to `x`.
 * Unchecked, for speed: states are validated when entities are created, by
 * every effect and on load, and callers write only their own typed fields.
 */
export function withFields(
  world: World,
  id: EntityId,
  change: object,
  x?: number,
): World {
  const entity = world.entities[id];
  if (entity === undefined) throw new Error(`No entity "${id}"`);
  if (!isRecord(entity.state)) {
    throw new Error(`${entity.type} ${entity.id} has no state fields`);
  }
  const state = { ...entity.state, ...change };
  const moved = x === undefined ? entity : { ...entity, x };
  return withEntity(world, { ...moved, state });
}

/**
 * `entity`'s state with `change` written in, checked against its type's
 * state schema. Throws, naming `what` did it, when the result is invalid.
 */
export function withValidState(
  entity: Entity,
  type: EntityType,
  change: object,
  what: string,
): unknown {
  const parsed = type.state.safeParse({
    ...(entity.state as object),
    ...change,
  });
  if (!parsed.success) {
    throw new Error(
      `${what} left ${entity.type} ${entity.id} invalid: ${parsed.error.message}`,
    );
  }
  return parsed.data;
}

/** Neither carried nor held by the player. */
export const isLoose = (entity: Entity) =>
  entity.carriedBy === undefined && entity.heldByPlayer !== true;

/** `entity` out of whoever carried or held it, and moved to `x` if given. */
export function setDown(entity: Entity, x?: number): Entity {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { carriedBy, heldByPlayer, ...loose } = entity;
  return x === undefined ? loose : { ...loose, x };
}

/** The point `r` of the way from `min` to `max`. */
export const between = (r: number, [min, max]: readonly [number, number]) =>
  min + r * (max - min);

/** Whether any need in `levels` is above its level there. */
export function anyAbove(needs: Levels, levels: Levels): boolean {
  for (const need in levels) {
    if ((needs[need] ?? 0) > levels[need]!) return true;
  }
  return false;
}

/** Where `x` gets walking toward `tx` at `speed` px per second for `dtMs`. */
export function stepToward(
  x: number,
  tx: number,
  speed: number,
  dtMs: number,
): number {
  return (
    x + Math.sign(tx - x) * Math.min(Math.abs(tx - x), (speed * dtMs) / 1000)
  );
}

/** Sets down, where `id` stands, whatever it carries. */
export function putDown(world: World, id: EntityId): World {
  const carrier = world.entities[id];
  if (carrier === undefined) throw new Error(`No entity "${id}"`);
  const { x } = carrier;
  for (const entity of Object.values(world.entities)) {
    if (entity.carriedBy !== id) continue;
    world = withEntity(world, setDown(entity, x));
  }
  return world;
}
