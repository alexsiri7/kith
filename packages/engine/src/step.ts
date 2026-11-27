import { feedback, intend, think, wish } from './brain.js';
import type { Command } from './command.js';
import { moveCritters } from './critter.js';
import { earn } from './economy.js';
import type { GameEvent } from './event.js';
import { dragTo, placeAt } from './hand.js';
import { interact } from './interact.js';
import { hear, languageStep, notice } from './language.js';
import { runLifecycles } from './lifecycle.js';
import { kick, moveBodies, playerKicked } from './motion.js';
import { planStep } from './planner.js';
import type { Registry } from './registry.js';
import { adopt, buy } from './shop.js';
import { befriend, grieve, socialStep } from './social.js';
import type { EntityId, World } from './world.js';
import { zoneCurrents } from './zone.js';

export type Presence =
  | { readonly watching: false }
  | {
      readonly watching: true;
      readonly cameraX: number;
      readonly handX: number | null;
    };

export interface StepContext {
  readonly registry: Registry;
  readonly presence: Presence;
  /** False while catching up: systems may step coarsely. */
  readonly live: boolean;
}

export interface StepResult {
  readonly world: World;
  readonly events: readonly GameEvent[];
}

/** Six game minutes: the prototype's one real minute. */
export const CATCH_UP_STEP_MS = 360_000;

/**
 * Advances the world by `dtMs` game milliseconds, pays the player for
 * watching, applies `commands` in order, then runs every lifecycle, moves
 * every kicked body, runs every zone current and moves every critter, then
 * lets every entity whose type declares a planner look after the others,
 * every one whose type declares a mind think, every one whose type declares
 * language remember, forget and chatter, and every one whose type declares
 * social life hatch, keep company, warn, lay eggs and grieve. Pure: returns a
 * new world and never mutates its input.
 *
 * `use` is the player's interaction through the target's affordances and
 * does nothing when refused. `tickle`, `scold`, `say` and `point` reach the
 * selected Kith; `cortexIntent` and `setWants` bias a Kith's choices;
 * `rename` names a Kith or an egg; `kick` kicks any entity whose type declares
 * motion, at `power` px per game second, marking it as the player's kick;
 * `buy` buys from the shop at `x`, telling `bought`, and does nothing when
 * refused; `adopt` places a shop item free once none of its type is left,
 * and likewise does nothing when refused. `drag` picks up a draggable entity
 * that can be carried, or slides any other;
 * `place` puts down what the player holds, marked per its body's `byHand`,
 * or drops a draggable structure clear of every zone. `spin` has no effect:
 * the player spins through `use`.
 */
export function step(
  world: World,
  dtMs: number,
  commands: readonly Command[],
  ctx: StepContext,
): StepResult {
  if (!Number.isFinite(dtMs) || dtMs < 0) {
    throw new RangeError(`dtMs must be finite and non-negative, got ${dtMs}`);
  }
  let next: World = {
    ...world,
    clock: { ...world.clock, simTime: world.clock.simTime + dtMs },
  };
  next = earn(next, ctx.registry.economy, ctx.presence, dtMs);
  const events: GameEvent[] = [];
  for (const command of commands) {
    if (command.type === 'select') {
      next = { ...next, selectedKith: command.kith };
    } else if (command.type === 'use') {
      const result = interact(next, ctx.registry, {
        actor: { kind: 'player' },
        target: command.entity,
        verb: command.verb,
      });
      if (result.ok) {
        next = result.world;
        events.push(...result.events);
      }
    } else if (command.type === 'tickle' || command.type === 'scold') {
      const kith = next.selectedKith;
      if (kith !== null) {
        next = befriend(next, ctx.registry, kith, command.type);
        const result = feedback(next, ctx.registry, kith, command.type);
        next = result.world;
        events.push(...result.events);
      }
    } else if (command.type === 'cortexIntent') {
      const { kith, verb, target } = command;
      next = intend(next, ctx.registry, kith, verb, target);
    } else if (command.type === 'setWants') {
      next = wish(next, ctx.registry, command.kith, command.wants);
    } else if (command.type === 'say') {
      const result = hear(next, ctx.registry, command.text, command.pointing);
      next = result.world;
      events.push(...result.events);
    } else if (command.type === 'point') {
      next = notice(next, ctx.registry, command.target);
    } else if (command.type === 'rename') {
      next = rename(next, ctx.registry, command.kith, command.name);
    } else if (command.type === 'kick') {
      const { target, dir, power } = command;
      next = kick(next, ctx.registry, target, dir, power);
      next = playerKicked(next, ctx.registry, target);
    } else if (command.type === 'drag') {
      next = dragTo(next, ctx.registry, command.entity, command.x);
    } else if (command.type === 'place') {
      next = placeAt(next, ctx.registry, command.entity, command.x);
    } else if (command.type === 'buy') {
      const result = buy(next, ctx.registry, command.sku, command.x);
      if (result.ok) {
        next = result.world;
        events.push({ type: 'bought', actor: result.entity, sku: command.sku });
      }
    } else if (command.type === 'adopt') {
      const result = adopt(next, ctx.registry, command.sku, command.x);
      if (result.ok) next = result.world;
    }
  }
  const lived = runLifecycles(next, ctx.registry, world.clock.simTime);
  next = moveBodies(lived.world, ctx.registry, dtMs);
  next = zoneCurrents(next, ctx.registry, dtMs);
  next = moveCritters(next, ctx.registry, dtMs);
  events.push(...lived.events);
  for (const id of Object.keys(next.entities)) {
    const result = planStep(
      next,
      ctx.registry,
      ctx.presence,
      ctx.live,
      id,
      dtMs,
    );
    next = result.world;
    events.push(...result.events);
  }
  for (const id of Object.keys(next.entities)) {
    const result = think(next, ctx.registry, ctx.presence, id, dtMs);
    next = result.world;
    events.push(...result.events);
    for (const event of result.events) {
      if (event.type === 'died') next = grieve(next, ctx.registry, event.actor);
    }
  }
  for (const id of Object.keys(next.entities)) {
    const result = languageStep(
      next,
      ctx.registry,
      ctx.presence,
      ctx.live,
      id,
      dtMs,
    );
    next = result.world;
    events.push(...result.events);
  }
  for (const id of Object.keys(next.entities)) {
    const result = socialStep(next, ctx.registry, ctx.presence, id, dtMs);
    next = result.world;
    events.push(...result.events);
  }
  return { world: next, events };
}

/** Names an entity whose type has a `name` field; any other is left as it is. */
function rename(
  world: World,
  registry: Registry,
  id: EntityId,
  name: string,
): World {
  const entity = world.entities[id];
  const type = entity && registry.types.get(entity.type);
  if (entity === undefined || type === undefined) return world;
  if (typeof entity.state !== 'object') return world;
  const parsed = type.state.safeParse({ ...entity.state, name });
  if (!parsed.success) return world;
  return {
    ...world,
    entities: { ...world.entities, [id]: { ...entity, state: parsed.data } },
  };
}

/** Steps unattended in coarse steps of `CATCH_UP_STEP_MS` up to `toSimTime`. */
export function catchUp(
  world: World,
  registry: Registry,
  toSimTime: number,
): StepResult {
  if (!(toSimTime >= world.clock.simTime)) {
    throw new RangeError(
      `cannot catch up from ${world.clock.simTime} to ${toSimTime}`,
    );
  }
  const events: GameEvent[] = [];
  let current = world;
  let remaining = toSimTime - world.clock.simTime;
  while (remaining > 0) {
    const dtMs = Math.min(CATCH_UP_STEP_MS, remaining);
    const result = step(current, dtMs, [], {
      registry,
      presence: { watching: false },
      live: false,
    });
    current = result.world;
    events.push(...result.events);
    remaining -= dtMs;
  }
  return { world: current, events };
}
