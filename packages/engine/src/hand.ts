import type { Entity, EntityType } from './entity.js';
import type { Registry } from './registry.js';
import { clearCentre } from './shop.js';
import { withEntity, type EntityId, type World } from './world.js';

function draggable(
  world: World,
  registry: Registry,
  id: EntityId,
): { readonly entity: Entity; readonly type: EntityType } | null {
  const entity = world.entities[id];
  const type = entity && registry.types.get(entity.type);
  if (entity === undefined || type?.body.draggable !== true) return null;
  return { entity, type };
}

function withState(
  entity: Entity,
  type: EntityType,
  changes: Readonly<Record<string, number>>,
  what: string,
): unknown {
  const parsed = type.state.safeParse({
    ...(entity.state as object),
    ...changes,
  });
  if (!parsed.success) {
    throw new Error(
      `${what} left ${entity.type} ${entity.id} invalid: ${parsed.error.message}`,
    );
  }
  return parsed.data;
}

/**
 * The player drags an entity whose type is draggable to `x`. One that can be
 * carried is taken into the player's hand, out of whoever carried it, and
 * stilled when it moves by itself; any other slides there. Pure: an unknown
 * or undraggable id leaves the world as it is.
 */
export function dragTo(
  world: World,
  registry: Registry,
  id: EntityId,
  x: number,
): World {
  const found = draggable(world, registry, id);
  if (found === null) return world;
  const { entity, type } = found;
  if (type.body.carryable !== true) return withEntity(world, { ...entity, x });
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { carriedBy, ...loose } = entity;
  const state =
    type.body.motion === undefined
      ? entity.state
      : withState(entity, type, { vx: 0, h: 0, vh: 0 }, 'Drag');
  return withEntity(world, { ...loose, x, heldByPlayer: true, state });
}

/**
 * The player lets go of a dragged entity at `x`. One the player holds is put
 * down there, marked as placed by hand when its body declares `byHand`; one
 * that cannot be carried lands nearest `x` clear of every zone. Pure: an
 * unknown or undraggable id, or a carryable one the player does not hold,
 * leaves the world as it is.
 */
export function placeAt(
  world: World,
  registry: Registry,
  id: EntityId,
  x: number,
): World {
  const found = draggable(world, registry, id);
  if (found === null) return world;
  const { entity, type } = found;
  if (type.body.carryable !== true) {
    const clear = clearCentre(
      world,
      registry,
      x,
      type.body.w,
      [0],
      [-Infinity, Infinity],
    );
    return withEntity(world, { ...entity, x: clear ?? x });
  }
  if (entity.heldByPlayer !== true) return world;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { heldByPlayer, y, ...loose } = entity;
  const mark = type.body.byHand;
  const state =
    mark === undefined
      ? entity.state
      : withState(
          entity,
          type,
          { [mark.field]: world.clock.simTime + mark.ms },
          'Placing',
        );
  return withEntity(world, { ...loose, x, state });
}
