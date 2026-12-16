import type { ActorKind } from './affordance.js';
import { actor, entityOf, mindOf, selfOf, type Self } from './brain.js';
import { isLoose } from './entity-state.js';
import type { Category, Entity, EntityType, TypeId, VerbId } from './entity.js';
import { actorKind, refusalOf, type Interaction } from './interact.js';
import { valueOf } from './learning.js';
import type { Mind, MindDef, ValueCategory } from './mind.js';
import type { Registry } from './registry.js';
import type { Social } from './relationship.js';
import { type EntityId, type World } from './world.js';
import { enters, zonesOf, type Zone } from './zone.js';

/** A target attention picked out, with what the mind can do to it. */
export interface Attended {
  readonly id: EntityId;
  readonly type: TypeId;
  readonly category: Category;
  /** Where the mind sees or remembers it. */
  readonly x: number;
  readonly verbs: readonly VerbId[];
  readonly score: number;
}

export function perceives(
  def: MindDef,
  me: Entity,
  other: Entity,
  type: EntityType,
) {
  return (
    type.perception.sky === true ||
    Math.abs(other.x - me.x) <= def.attention.range
  );
}

/** Whether the mind has come to fear hazard zones of `type`, and stops at their bank. */
export function fears(mind: Mind, def: MindDef, type: TypeId): boolean {
  const { base, curiosity } = def.zoneFear;
  return (
    (mind.opinions[type] ?? 0) <= -(base + curiosity * mind.genome.curiosity)
  );
}

/** Whether the way from `from` to `to` crosses no zone the mind fears. */
export function reachable(
  zones: readonly Zone[],
  mind: Mind,
  def: MindDef,
  from: number,
  to: number,
): boolean {
  return !zones.some(
    (zone) => enters(zone, from, to) && fears(mind, def, zone.type),
  );
}

/** `Σ need_i × value[need_i][verb][category]`. */
export function worth(
  mind: Mind,
  def: MindDef,
  verb: VerbId,
  category: ValueCategory,
): number {
  let total = 0;
  for (const need in mind.needs) {
    const level = mind.needs[need]!;
    if (level !== 0) total += level * valueOf(mind, def, need, verb, category);
  }
  return total;
}

export function biasFor(
  mind: Mind,
  now: number,
  verb: VerbId,
  target: EntityId | null,
): number {
  let total = 0;
  for (const bias of mind.biases) {
    if (
      bias.until > now &&
      bias.verb === verb &&
      (bias.target === undefined || bias.target === target)
    ) {
      total += bias.strength;
    }
  }
  return total;
}

/** The verbs `other`'s type offers that aren't refused, with their best relevance and bias. */
function offeredAffordances(
  world: World,
  mind: Mind,
  now: number,
  acting: Interaction['actor'],
  kind: ActorKind | undefined,
  other: Entity,
  type: EntityType,
  def: MindDef,
): {
  readonly verbs: VerbId[];
  readonly relevance: number;
  readonly bias: number;
} {
  const verbs: VerbId[] = [];
  let relevance = -Infinity;
  let bias = 0;
  for (const affordance of type.affordances) {
    const { verb } = affordance;
    const interaction = { actor: acting, target: other.id, verb };
    if (refusalOf(world, interaction, other, affordance, kind) !== undefined) {
      continue;
    }
    verbs.push(verb);
    relevance = Math.max(relevance, worth(mind, def, verb, type.category));
    bias = Math.max(bias, biasFor(mind, now, verb, other.id));
  }
  return { verbs, relevance, bias };
}

/**
 * Scores `other` by the need relevance of what the mind could do there, its
 * opinion of the type, its affection for the entity, novelty, distance and
 * biases, or null when it's not loose, too little thought of, offers
 * nothing, or lies beyond a hazard zone the mind fears.
 */
function attendedTo(
  world: World,
  self: Self,
  mind: Mind,
  me: Entity,
  zones: readonly Zone[],
  acting: Interaction['actor'],
  kind: ActorKind | undefined,
  now: number,
  other: Entity,
): Attended | null {
  const { def, registry } = self;
  if (!isLoose(other)) return null;
  const type = registry.types.get(other.type);
  if (type === undefined || type.affordances.length === 0) return null;
  const x = perceives(def, me, other, type) ? other.x : mind.memory[other.id];
  if (x === undefined) return null;
  const opinion = mind.opinions[type.id] ?? 0;
  if (opinion < def.attention.avoidBelow) return null;
  if (!reachable(zones, mind, def, me.x, x)) return null;
  const { verbs, relevance, bias } = offeredAffordances(
    world,
    mind,
    now,
    acting,
    kind,
    other,
    type,
    def,
  );
  if (verbs.length === 0) return null;
  const novelty =
    type.id in mind.opinions
      ? 0
      : def.attention.curiosity * mind.genome.curiosity;
  const { bonds } = me.state as Partial<Social>;
  return {
    id: other.id,
    type: type.id,
    category: type.category,
    x,
    verbs,
    score:
      relevance +
      opinion +
      (bonds?.[other.id]?.affection ?? 0) +
      novelty -
      Math.abs(x - me.x) * def.attention.distance +
      bias,
  };
}

/**
 * Scores what the mind perceives or remembers by the need relevance of what
 * it could do there, its opinion of the type, its affection for the entity
 * itself, novelty, distance and biases. Types it thinks too little of, and
 * targets beyond a hazard zone it fears, are left out. Best first.
 */
export function attend(
  world: World,
  registry: Registry,
  id: EntityId,
): Attended[] {
  const self = selfOf(world, registry, id);
  if (self === null) return [];
  const mind = mindOf(world, id);
  const me = entityOf(world, id);
  const now = world.clock.simTime;
  const zones = zonesOf(world, registry);
  const acting = actor(self);
  const kind = actorKind(world, registry, { actor: acting, target: id });
  const attended: Attended[] = [];
  for (const other of Object.values(world.entities)) {
    if (other.id === id) continue;
    const candidate = attendedTo(
      world,
      self,
      mind,
      me,
      zones,
      acting,
      kind,
      now,
      other,
    );
    if (candidate !== null) attended.push(candidate);
  }
  return attended.sort((a, b) => b.score - a.score);
}
