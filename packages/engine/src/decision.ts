import { attend, biasFor, perceives, reachable, worth } from './attention.js';
import { entityOf, mindOf, selfOf, withMind, type Self } from './brain.js';
import { anyAbove, between, isLoose } from './entity-state.js';
import type { Entity, TypeId, VerbId } from './entity.js';
import type { Act, Activity, Levels, Mind, ValueCategory } from './mind.js';
import type { Registry } from './registry.js';
import { nextFloat } from './rng.js';
import type { Presence } from './step.js';
import type { Target } from './target.js';
import { clamp } from './clamp.js';
import { biasApplies } from './biases.js';
import {
  rollBehaviour,
  withEntity,
  type EntityId,
  type World,
} from './world.js';
import { zonesOf } from './zone.js';

/** One thing decision weighed: a verb on a target, or an activity. */
export interface Option {
  readonly verb: VerbId;
  /** `null` for what the mind does alone. */
  readonly target: Extract<Target, { kind: 'entity' | 'player' }> | null;
  readonly type: TypeId | null;
  readonly category: ValueCategory;
  readonly x: number;
  readonly score: number;
}

function dominant(needs: Levels): string {
  let best = '';
  let level = -1;
  for (const [need, value] of Object.entries(needs)) {
    if (value > level) [best, level] = [need, value];
  }
  return best;
}

/** Whether a live bias names `target` itself, such as a wish or an intent. */
function wishedFor(
  mind: Mind,
  now: number,
  verb: VerbId,
  target: EntityId,
): boolean {
  return mind.biases.some(
    (bias) => bias.target === target && biasApplies(bias, now, verb, target),
  );
}

/** A verb on the best attended target that offers it, or that it's wished for. */
function attendedOptions(
  world: World,
  registry: Registry,
  self: Self,
  mind: Mind,
  now: number,
): Option[] {
  const { def } = self;
  const weighed: Option[] = [];
  const offered = new Set<VerbId>();
  for (const target of attend(world, registry, self.id).slice(
    0,
    def.attention.attend,
  )) {
    for (const verb of target.verbs) {
      if (offered.has(verb) && !wishedFor(mind, now, verb, target.id)) {
        continue;
      }
      offered.add(verb);
      weighed.push({
        verb,
        target: { kind: 'entity', id: target.id },
        type: target.type,
        category: target.category,
        x: target.x,
        score: mind.opinions[target.type] ?? 0,
      });
    }
  }
  return weighed;
}

/** The mind's activities: idling, wandering, sleeping, and approaching the hand. */
function aloneOptions(
  world: World,
  registry: Registry,
  self: Self,
  mind: Mind,
  me: Entity,
  presence: Presence,
): Option[] {
  const { def } = self;
  const { activities } = def;
  const weighed: Option[] = [];
  const alone = (verb: Exclude<Activity, 'approach'>, score: number) =>
    weighed.push({
      verb,
      target: null,
      type: null,
      category: 'self',
      x: me.x,
      score,
    });
  alone('idle', activities.idle.base);
  alone(
    'wander',
    activities.wander.base +
      activities.wander.curiosity * mind.genome.curiosity,
  );
  if (anyAbove(mind.needs, activities.sleep.whenAbove)) alone('sleep', 0);
  if (
    presence.watching &&
    presence.handX !== null &&
    reachable(zonesOf(world, registry), mind, def, me.x, presence.handX)
  ) {
    weighed.push({
      verb: 'approach',
      target: { kind: 'player' },
      type: null,
      category: 'player',
      x: presence.handX,
      score: 0,
    });
  }
  return weighed;
}

/**
 * The options decide weighs before noise: a verb on the best attended target
 * that offers it, and on any attended target it is wished for, plus the
 * mind's activities.
 */
function weighedOptions(
  world: World,
  registry: Registry,
  self: Self,
  mind: Mind,
  me: Entity,
  presence: Presence,
  now: number,
): Option[] {
  return [
    ...attendedOptions(world, registry, self, mind, now),
    ...aloneOptions(world, registry, self, mind, me, presence),
  ];
}

/**
 * Scores each verb on the best attended target that offers it, and on any
 * attended target it is wished for, and the mind's activities:
 * `Σ need_i × value[need_i][verb][category]` + opinion + biases + noise
 * drawn from the `behaviour` stream. Best first.
 */
export function decide(
  world: World,
  registry: Registry,
  id: EntityId,
  presence: Presence,
): { readonly options: Option[]; readonly world: World } {
  const self = selfOf(world, registry, id);
  if (self === null) return { options: [], world };
  const { def } = self;
  const mind = mindOf(world, id);
  const me = entityOf(world, id);
  const now = world.clock.simTime;
  const weighed = weighedOptions(
    world,
    registry,
    self,
    mind,
    me,
    presence,
    now,
  );
  const noise =
    (def.decision.noise[mind.stage] ?? def.decision.defaultNoise) *
    (1 + mind.genome.curiosity);
  const options: Option[] = [];
  let { behaviour } = world.rng;
  for (const option of weighed) {
    const draw = nextFloat(behaviour);
    behaviour = draw.state;
    const r = draw.value;
    const target = option.target?.kind === 'entity' ? option.target.id : null;
    options.push({
      ...option,
      score:
        option.score +
        worth(mind, def, option.verb, option.category) +
        biasFor(mind, now, option.verb, target) +
        (r - 0.5) * noise,
    });
  }
  return {
    options: options.sort((a, b) => b.score - a.score),
    world: { ...world, rng: { ...world.rng, behaviour } },
  };
}

/** Picks up what the affordance it sets out to do `brings`, if any is near. */
function pickUp(world: World, self: Self, best: Option): World {
  if (best.target?.kind !== 'entity' || best.type === null) return world;
  const brings = self.registry.types
    .get(best.type)
    ?.affordances.find((affordance) => affordance.verb === best.verb)?.brings;
  if (brings === undefined) return world;
  const { x } = entityOf(world, self.id);
  let nearest: Entity | undefined;
  for (const entity of Object.values(world.entities)) {
    if (
      !brings.types.includes(entity.type) ||
      !isLoose(entity) ||
      Math.abs(entity.x - x) > brings.within
    ) {
      continue;
    }
    if (
      nearest === undefined ||
      Math.abs(entity.x - x) < Math.abs(nearest.x - x)
    ) {
      nearest = entity;
    }
  }
  return nearest === undefined
    ? world
    : withEntity(world, { ...nearest, carriedBy: self.id });
}

/**
 * What `self` perceives of other entities now, or still remembers of what it
 * doesn't. Attention reads memory only for what it does not perceive, so
 * this is written back to the mind together with the act it leads to.
 */
function rememberedNearby(
  world: World,
  self: Self,
  me: Entity,
): Record<EntityId, number> {
  const before = mindOf(world, self.id);
  const memory: Record<EntityId, number> = {};
  for (const other of Object.values(world.entities)) {
    const type = self.registry.types.get(other.type);
    if (other.id === self.id || type === undefined) continue;
    const remembered = before.memory[other.id];
    if (perceives(self.def, me, other, type)) memory[other.id] = other.x;
    else if (remembered !== undefined) memory[other.id] = remembered;
  }
  return memory;
}

/**
 * Times `act`: for an activity, draws from `behaviour` where and how long;
 * approaching the player keeps the act's default timing.
 */
function timedAct(
  world: World,
  self: Self,
  act: Act,
  best: Option,
  me: Entity,
  now: number,
): { readonly world: World; readonly act: Act; readonly asleep: boolean } {
  let asleep = false;
  const { activities, movement } = self.def;
  if (best.target === null) {
    let r: number;
    if (best.verb === 'wander') {
      [r, world] = rollBehaviour(world);
      const [min, max] = movement.bounds;
      act = {
        ...act,
        tx: clamp(me.x + (r - 0.5) * activities.wander.range, min, max),
      };
      [r, world] = rollBehaviour(world);
      act = { ...act, until: now + between(r, activities.wander.ms) };
    } else if (best.verb === 'sleep') {
      asleep = true;
      act = { ...act, until: now };
    } else {
      [r, world] = rollBehaviour(world);
      act = { ...act, until: now + between(r, activities.idle.ms) };
    }
  } else if (best.target.kind === 'player') {
    act = { ...act, until: now + activities.approach.ms };
  }
  return { world, act, asleep };
}

/** Picks the mind's next act: the best-scoring option, timed and targeted. */
export function choose(world: World, self: Self, presence: Presence): World {
  const me = entityOf(world, self.id);
  const memory = rememberedNearby(world, self, me);
  const decided = decide(world, self.registry, self.id, presence);
  world = decided.world;
  const best = decided.options[0]!;
  const now = world.clock.simTime;
  const mind = mindOf(world, self.id);
  const act: Act = {
    verb: best.verb,
    target: best.target,
    type: best.type,
    category: best.category,
    need: dominant(mind.needs),
    before: mind.needs,
    until: now + self.def.decision.pursueMs,
    tx: best.x,
    engagedUntil: null,
    done: false,
  };
  const timed = timedAct(world, self, act, best, me, now);
  world = pickUp(timed.world, self, best);
  return withMind(world, self, {
    memory,
    act: timed.act,
    asleep: timed.asleep,
    lastScores: decided.options.slice(0, 4).map((option) => ({
      verb: option.verb,
      target:
        option.target === null
          ? null
          : option.target.kind === 'player'
            ? 'player'
            : option.target.id,
      score: option.score,
    })),
  });
}
