import { registry } from '@kith/content';
import {
  createEntity,
  withEntity,
  type EntityId,
  type World,
} from '@kith/engine';
import { garden } from './gallery.js';

/** Freezes `value` all the way down, so any write to it throws. */
export function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

/** `world` with entity `id`'s state fields changed, checked against its type. */
export function withState(
  world: World,
  id: EntityId,
  change: Readonly<Record<string, unknown>>,
): World {
  const entity = world.entities[id]!;
  return withEntity(
    world,
    createEntity(registry, {
      ...entity,
      state: { ...(entity.state as object), ...change },
    }),
  );
}

/** The gallery garden, Pip selected, with each change made, frozen. */
export function fixture(
  ...changes: readonly ((world: World) => World)[]
): World {
  return deepFreeze(changes.reduce((world, change) => change(world), garden()));
}
