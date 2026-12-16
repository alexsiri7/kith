import { anyAbove, withFields } from './entity-state.js';
import type { Entity, EntityType } from './entity.js';
import type { GameEvent } from './event.js';
import type { Interaction } from './interact.js';
import type { Levels, Mind, MindDef } from './mind.js';
import type { Registry } from './registry.js';
import type { Presence, StepResult } from './step.js';
import { type EntityId, type World } from './world.js';
import { drift } from './needs.js';
import { flee, pursue, wade } from './locomotion.js';
import { finish } from './learning.js';
import { choose } from './decision.js';

/** Per-game-hour rates are scaled against this many milliseconds. */
export const HOUR_MS = 3_600_000;

/** A thinking entity: its id, type and the mind its type declares. */
export interface Self {
  readonly id: EntityId;
  readonly type: EntityType;
  readonly def: MindDef;
  readonly registry: Registry;
}

export function entityOf(world: World, id: EntityId): Entity {
  const entity = world.entities[id];
  if (entity === undefined) throw new Error(`No entity "${id}"`);
  return entity;
}

/** The thinking entity `id`, or null when its type declares no mind. */
export function selfOf(
  world: World,
  registry: Registry,
  id: EntityId,
): Self | null {
  const entity = world.entities[id];
  const type = entity && registry.types.get(entity.type);
  if (type?.mind === undefined) return null;
  return { id, type, def: type.mind, registry };
}

/**
 * Unchecked, for speed: states are validated when entities are created, by
 * every effect and on load, and the brain writes only typed mind fields.
 */
export function mindOf(world: World, id: EntityId): Mind {
  return entityOf(world, id).state as Mind;
}

/** Writes mind fields, and optionally x. */
export function withMind(
  world: World,
  self: Self,
  change: Partial<Mind>,
  x?: number,
): World {
  return withFields(world, self.id, change, x);
}

export function actor(self: Self): Interaction['actor'] {
  return { kind: 'entity', id: self.id };
}

function anyBelow(needs: Levels, levels: Levels) {
  return Object.entries(levels).some(
    ([need, level]) => (needs[need] ?? 1) < level,
  );
}

/**
 * One step of a thinking entity's life: needs drift; then, unless a zone holds
 * it or it sleeps or flees, it finishes a spent act, chooses the next by
 * attention then decision, and pursues it.
 */
export function think(
  world: World,
  registry: Registry,
  presence: Presence,
  id: EntityId,
  dtMs: number,
): StepResult {
  const self = selfOf(world, registry, id);
  if (self === null) return { world, events: [] };
  const before = mindOf(world, id);
  if (!before.alive || before.stage === 'egg') return { world, events: [] };
  const events: GameEvent[] = [];
  const now = world.clock.simTime;
  world = drift(world, self, presence, dtMs, events);
  let mind = mindOf(world, id);
  if (!mind.alive) return { world, events };
  if (mind.inZone !== null) {
    return { world: wade(world, self, dtMs, events), events };
  }
  const { sleep } = self.def;
  if (mind.asleep) {
    if (
      !anyBelow(mind.needs, sleep.wake.below) &&
      !anyAbove(mind.needs, sleep.wake.above)
    ) {
      return { world, events };
    }
    world = withMind(world, self, { asleep: false });
  } else if (anyAbove(mind.needs, sleep.fallAsleepAbove)) {
    world = finish(world, self, events);
    return { world: withMind(world, self, { asleep: true }), events };
  }
  mind = mindOf(world, id);
  if (mind.fleeing !== null && mind.fleeing.until > now) {
    return {
      world: flee(world, self, mind.fleeing.from, dtMs, events),
      events,
    };
  }
  const { act } = mind;
  if (act === null || act.done || now >= act.until) {
    world = finish(world, self, events);
    world = choose(world, self, presence);
  }
  return { world: pursue(world, self, presence, dtMs, events), events };
}

export type { Attended } from './attention.js';
export { attend, fears } from './attention.js';
export type { Option } from './decision.js';
export { decide } from './decision.js';
export { addLevels } from './needs.js';
export { adjustOpinion, feedback, valueOf } from './learning.js';
export type { BiasSource } from './biases.js';
export {
  aims,
  biasApplies,
  intend,
  steeringBias,
  urge,
  wish,
} from './biases.js';
