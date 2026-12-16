import { fears, perceives } from './attention.js';
import {
  actor,
  entityOf,
  mindOf,
  withMind,
  HOUR_MS,
  type Self,
} from './brain.js';
import { clamp } from './clamp.js';
import { between, isLoose, stepToward } from './entity-state.js';
import type { TypeId } from './entity.js';
import type { GameEvent } from './event.js';
import {
  affect,
  checkInteraction,
  engage,
  interact,
  type Interaction,
} from './interact.js';
import { changeOpinion } from './learning.js';
import type { Entity } from './entity.js';
import type { Act, Mind } from './mind.js';
import { addLevels } from './needs.js';
import type { Presence } from './step.js';
import { rollBehaviour, type EntityId, type World } from './world.js';
import { crossings, sideOf, zonesOf, type Zone } from './zone.js';

function stop(world: World, self: Self, act: Act): World {
  return withMind(world, self, {
    act: { ...act, done: true, until: world.clock.simTime },
  });
}

/** Falls into `zone`: its continuous effects befall the mind, and its opinion shifts. */
function fallInto(
  world: World,
  self: Self,
  zone: Zone,
  act: Act | null,
  from: -1 | 1,
  now: number,
  events: GameEvent[],
): World {
  const { fallIn } = zone;
  world = withMind(
    world,
    self,
    {
      act,
      asleep: false,
      inZone: { zone: zone.id, from, until: now + fallIn.ms },
    },
    zone.x,
  );
  const fell = affect(
    world,
    self.registry,
    { actor: actor(self), target: zone.id },
    fallIn.effects,
  );
  events.push(...fell.events);
  return changeOpinion(
    fell.world,
    self,
    zone.type,
    fallIn.valence * mindOf(fell.world, self.id).genome.learnRate,
  );
}

/** Crosses into `zone`: stopped at its bank when feared, else the fall-in befalls it. */
function crossInto(
  world: World,
  self: Self,
  mind: Mind,
  zone: Zone,
  me: Entity,
  now: number,
  events: GameEvent[],
): World {
  const { movement } = self.def;
  const from = sideOf(zone, me.x) === -1 ? -1 : 1;
  const act = mind.act && { ...mind.act, done: true, until: now };
  if (fears(mind, self.def, zone.type)) {
    events.push({ type: 'avoided', actor: self.id, target: zone.id });
    const bank =
      from === -1 ? zone.lo - movement.bank.stop : zone.hi + movement.bank.stop;
    return withMind(world, self, { act }, bank);
  }
  return fallInto(world, self, zone, act, from, now, events);
}

/**
 * Walks toward `tx`. Entering an impassable hazard zone either stops it at
 * the bank, when it fears the zone, or lets the zone's fall-in befall it.
 */
export function move(
  world: World,
  self: Self,
  tx: number,
  dtMs: number,
  events: GameEvent[],
): World {
  const { movement } = self.def;
  const me = entityOf(world, self.id);
  const mind = mindOf(world, self.id);
  const now = world.clock.simTime;
  const dx = tx - me.x;
  if (Math.abs(dx) <= 4) return world;
  let speed =
    (movement.speed[mind.stage] ?? movement.defaultSpeed) *
    (mind.sickUntil > now ? movement.sickFactor : 1);
  for (const slow of movement.slow) {
    if ((mind.needs[slow.need] ?? 0) > slow.above) speed *= slow.factor;
  }
  const nx = stepToward(me.x, tx, speed, dtMs);
  const zone = crossings(zonesOf(world, self.registry), me.x, nx)[0];
  if (zone === undefined) return withMind(world, self, {}, nx);
  return crossInto(world, self, mind, zone, me, now, events);
}

/** Held in a zone it fell into, until it climbs out on the side it came from. */
export function wade(
  world: World,
  self: Self,
  dtMs: number,
  events: GameEvent[],
): World {
  const { inZone } = mindOf(world, self.id);
  if (inZone === null) return world;
  const zone = zonesOf(world, self.registry).find((z) => z.id === inZone.zone);
  if (zone === undefined) return withMind(world, self, { inZone: null });
  const { bank } = self.def.movement;
  if (world.clock.simTime >= inZone.until) {
    const x =
      inZone.from === -1 ? zone.lo - bank.climbOut : zone.hi + bank.climbOut;
    return withMind(world, self, { inZone: null }, x);
  }
  const held = affect(
    world,
    self.registry,
    { actor: actor(self), target: zone.id },
    zone.fallIn.continuous ?? [],
    dtMs / 1000,
  );
  events.push(...held.events);
  return held.world;
}

type EntityAct = Act & {
  readonly target: { readonly kind: 'entity'; readonly id: EntityId };
  readonly type: TypeId;
};

function isEntityAct(act: Act): act is EntityAct {
  return act.target?.kind === 'entity' && act.type !== null;
}

/** The affordance is done: resolves it, and clears any wish it answered. */
function resolveUse(
  world: World,
  self: Self,
  act: EntityAct,
  events: GameEvent[],
): World {
  const interaction: Interaction = {
    actor: actor(self),
    target: act.target.id,
    verb: act.verb,
  };
  const result = interact(world, self.registry, interaction);
  if (!result.ok) return stop(world, self, act);
  events.push(...result.events);
  world = result.world;
  const mind = mindOf(world, self.id);
  world = changeOpinion(
    world,
    self,
    act.type,
    result.valence * mind.genome.learnRate,
  );
  const biases = mindOf(world, self.id).biases.filter(
    (bias) =>
      !(
        bias.wish === true &&
        bias.verb === act.verb &&
        (bias.target === undefined || bias.target === act.target.id)
      ),
  );
  return withMind(world, self, { biases, act: { ...act, done: true } });
}

/** Once there: engages for the affordance's duration, then resolves it. */
function useTarget(
  world: World,
  self: Self,
  act: EntityAct,
  dtMs: number,
  events: GameEvent[],
): World {
  const interaction: Interaction = {
    actor: actor(self),
    target: act.target.id,
    verb: act.verb,
  };
  const now = world.clock.simTime;
  let { engagedUntil } = act;
  if (engagedUntil === null) {
    const check = checkInteraction(world, self.registry, interaction);
    if (!check.ok) return stop(world, self, act);
    const duration = check.affordance.duration ?? [0, 0];
    let r = 0;
    if (duration[1] > duration[0]) [r, world] = rollBehaviour(world);
    engagedUntil = now + between(r, duration);
    act = { ...act, engagedUntil };
    world = withMind(world, self, { act });
  }
  if (now < engagedUntil) {
    const engaged = engage(world, self.registry, interaction, dtMs);
    if (!engaged.ok) return stop(world, self, act);
    events.push(...engaged.events);
    return engaged.world;
  }
  return resolveUse(world, self, act, events);
}

/** Where the act's target is now, or null when it should give up the chase. */
function trackedTx(
  world: World,
  self: Self,
  act: Act,
  presence: Presence,
): number | null {
  if (isEntityAct(act)) {
    const target = world.entities[act.target.id];
    const type = target && self.registry.types.get(target.type);
    if (target === undefined || type === undefined || !isLoose(target)) {
      return null;
    }
    return perceives(self.def, entityOf(world, self.id), target, type)
      ? target.x
      : act.tx;
  }
  if (act.target?.kind === 'player') {
    return presence.watching && presence.handX !== null ? presence.handX : null;
  }
  return act.tx;
}

/** Goes after the current act's target and does the act once there. */
export function pursue(
  world: World,
  self: Self,
  presence: Presence,
  dtMs: number,
  events: GameEvent[],
): World {
  const { def } = self;
  let act = mindOf(world, self.id).act;
  if (act === null) return world;
  const tx = trackedTx(world, self, act, presence);
  if (tx === null) return stop(world, self, act);
  if (tx !== act.tx) {
    act = { ...act, tx };
    world = withMind(world, self, { act });
  }
  world = move(world, self, tx, dtMs, events);
  const mind = mindOf(world, self.id);
  if (mind.act === null || mind.act.done || mind.inZone !== null) return world;
  if (Math.abs(tx - entityOf(world, self.id).x) >= def.movement.arriveWithin) {
    return world;
  }
  if (isEntityAct(act)) return useTarget(world, self, act, dtMs, events);
  if (act.target?.kind === 'player') {
    const hours = dtMs / HOUR_MS;
    const relief = Object.fromEntries(
      Object.entries(def.activities.approach.relief).map(([need, perHour]) => [
        need,
        perHour * hours,
      ]),
    );
    return withMind(world, self, { needs: addLevels(mind.needs, relief) });
  }
  return world;
}

export function flee(
  world: World,
  self: Self,
  from: EntityId,
  dtMs: number,
  events: GameEvent[],
): World {
  const me = entityOf(world, self.id);
  const source = world.entities[from];
  const away = source === undefined ? 0 : Math.sign(me.x - source.x) || 1;
  const [min, max] = self.def.movement.bounds;
  const tx = clamp(me.x + away * self.def.movement.fleeDistance, min, max);
  return move(world, self, tx, dtMs, events);
}
