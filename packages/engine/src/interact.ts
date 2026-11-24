import { z } from 'zod';
import type {
  ActorKind,
  AffordanceDef,
  Effect,
  EffectContext,
  EffectList,
  Expr,
  Predicate,
  Subject,
} from './affordance.js';
import {
  createEntity,
  type Category,
  type Entity,
  type VerbId,
} from './entity.js';
import type { GameEvent } from './event.js';
import { lexiconOf, listens, teach } from './language.js';
import { launch } from './motion.js';
import type { Registry } from './registry.js';
import { BOND_KEYS, bondSchema } from './relationship.js';
import { nextFloat } from './rng.js';
import { weatherAt } from './weather.js';
import {
  addCoins,
  addMoment,
  withEntity,
  type EntityId,
  type World,
} from './world.js';

export interface Interaction extends EffectContext {
  readonly verb: VerbId;
}

export interface Refusal {
  readonly ok: false;
  readonly reason: string;
}

export interface OutcomeRoll {
  /** The outcome's chance, evaluated before any outcome applied. */
  readonly chance: number;
  readonly fired: boolean;
  /** Valence of whichever branch applied, or 0 when none did. */
  readonly valence: number;
}

export type InteractionResult =
  | Refusal
  | {
      readonly ok: true;
      readonly world: World;
      readonly events: readonly GameEvent[];
      /** One roll per declared outcome, in order. */
      readonly outcomes: readonly OutcomeRoll[];
      readonly valence: number;
    };

type State = Readonly<Record<string, unknown>>;

const ACTOR_KINDS: Partial<Record<Category, ActorKind>> = {
  kith: 'kith',
  robot: 'robot',
  critter: 'critter',
};

function isRecord(value: unknown): value is State {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clamp(value: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, value));
}

function entityOf(world: World, id: EntityId): Entity {
  const entity = world.entities[id];
  if (entity === undefined) throw new Error(`No entity "${id}"`);
  return entity;
}

function stateOf(entity: Entity): State {
  if (!isRecord(entity.state)) {
    throw new Error(`${entity.type} ${entity.id} has no state fields`);
  }
  return entity.state;
}

function actorId(ctx: EffectContext): EntityId | null {
  return ctx.actor.kind === 'entity' ? ctx.actor.id : null;
}

function resolve(
  world: World,
  ctx: EffectContext,
  subject: Subject = 'target',
): EntityId {
  if (subject === 'target') return ctx.target;
  if (subject === 'actor') {
    const id = actorId(ctx);
    if (id === null) throw new Error('The player has no entity');
    return id;
  }
  const id = stateOf(entityOf(world, ctx.target))[subject.linked];
  if (typeof id !== 'string') {
    throw new Error(`${ctx.target}.${subject.linked} does not name an entity`);
  }
  return entityOf(world, id).id;
}

function field(world: World, id: EntityId, name: string): unknown {
  const entity = entityOf(world, id);
  const state = stateOf(entity);
  if (!(name in state)) {
    throw new Error(`${entity.type} ${id} has no state field "${name}"`);
  }
  return state[name];
}

/** `what` names the value in the error, and is only built for one. */
function typed<T>(
  value: unknown,
  check: (value: unknown) => value is T,
  what: () => string,
): T {
  if (!check(value)) throw new Error(`${what()} is ${JSON.stringify(value)}`);
  return value;
}

const isNumber = (value: unknown): value is number => typeof value === 'number';
const isBoolean = (value: unknown): value is boolean =>
  typeof value === 'boolean';
const isString = (value: unknown): value is string => typeof value === 'string';

export function evaluate(world: World, ctx: EffectContext, expr: Expr): number {
  if (typeof expr === 'number') return expr;
  if (expr === 'now') return world.clock.simTime;
  if ('weather' in expr) return weatherAt(world.seed, world.clock.simTime).temp;
  if ('count' in expr) {
    const types = new Set(expr.count);
    return Object.values(world.entities).filter((e) => types.has(e.type))
      .length;
  }
  if ('state' in expr) {
    const id = resolve(world, ctx, expr.of);
    return typed(
      field(world, id, expr.state),
      isNumber,
      () => `${id}.${expr.state}`,
    );
  }
  if ('sum' in expr) {
    return expr.sum.reduce<number>(
      (total, e) => total + evaluate(world, ctx, e),
      0,
    );
  }
  if ('product' in expr) {
    return expr.product.reduce<number>(
      (total, e) => total * evaluate(world, ctx, e),
      1,
    );
  }
  return evaluate(
    world,
    ctx,
    test(world, ctx, expr.if) ? expr.then : expr.else,
  );
}

export function test(
  world: World,
  ctx: EffectContext,
  predicate: Predicate,
): boolean {
  if ('weather' in predicate) {
    return weatherAt(world.seed, world.clock.simTime)[predicate.weather];
  }
  if ('is' in predicate) {
    const id = resolve(world, ctx, predicate.of);
    return typed(
      field(world, id, predicate.is),
      isBoolean,
      () => `${id}.${predicate.is}`,
    );
  }
  if ('oneOf' in predicate) {
    const id = resolve(world, ctx, predicate.of);
    const value = typed(
      field(world, id, predicate.state),
      isString,
      () => `${id}.${predicate.state}`,
    );
    return predicate.oneOf.includes(value);
  }
  if ('gt' in predicate) {
    const [a, b] = predicate.gt;
    return evaluate(world, ctx, a) > evaluate(world, ctx, b);
  }
  if ('lt' in predicate) {
    const [a, b] = predicate.lt;
    return evaluate(world, ctx, a) < evaluate(world, ctx, b);
  }
  if ('not' in predicate) return !test(world, ctx, predicate.not);
  if ('all' in predicate)
    return predicate.all.every((p) => test(world, ctx, p));
  return predicate.any.some((p) => test(world, ctx, p));
}

/**
 * Replaces one state field of an entity, checking it against its type so an
 * effect can never leave an entity invalid. Every other field is valid
 * already, so only the one that changed is checked when the type's state is
 * an object. A value that does not change leaves the world as it is.
 */
function setField(
  world: World,
  registry: Registry,
  id: EntityId,
  name: string,
  update: (current: unknown) => unknown,
): World {
  const entity = entityOf(world, id);
  const current = field(world, id, name);
  const value = update(current);
  if (Object.is(value, current)) return world;
  const schema = registry.types.get(entity.type)?.state;
  if (schema === undefined) {
    throw new Error(`Unknown entity type "${entity.type}" for entity ${id}`);
  }
  const fieldSchema =
    schema instanceof z.ZodObject ? schema.shape[name] : undefined;
  const parsed =
    fieldSchema === undefined
      ? schema.safeParse({ ...stateOf(entity), [name]: value })
      : fieldSchema.safeParse(value);
  if (!parsed.success) {
    throw new Error(
      `Effect left ${entity.type} ${id} invalid: ${parsed.error.message}`,
    );
  }
  const state =
    fieldSchema === undefined
      ? parsed.data
      : { ...stateOf(entity), [name]: parsed.data };
  return withEntity(world, { ...entity, state });
}

export function freeId(world: World, type: string): EntityId {
  let n = 1;
  while (`${type}-${n}` in world.entities) n++;
  return `${type}-${n}`;
}

function actorEffect(
  world: World,
  registry: Registry,
  ctx: EffectContext,
  effect: Effect,
  events: GameEvent[],
): World {
  const id = actorId(ctx);
  if (id === null) return world;
  const now = world.clock.simTime;
  const set = (name: string, update: (current: unknown) => unknown) =>
    setField(world, registry, id, name, update);
  switch (effect.kind) {
    case 'need':
      return set('needs', (needs) => {
        const current = isRecord(needs) ? needs[effect.need] : undefined;
        if (!isRecord(needs) || typeof current !== 'number') {
          throw new Error(`${id} has no need "${effect.need}"`);
        }
        return { ...needs, [effect.need]: clamp(current + effect.delta) };
      });
    case 'health':
      return set('health', (health) =>
        clamp(typed(health, isNumber, () => `${id}.health`) + effect.delta),
      );
    case 'flee':
      return set('fleeing', () => ({
        from: resolve(world, ctx, effect.from),
        until: now + effect.ms,
      }));
    case 'teach': {
      const { word, meaning, strength } = effect;
      const taught = teach(world, registry, id, word, meaning, strength);
      events.push(...taught.events);
      return taught.world;
    }
    case 'emit':
      events.push({ type: effect.event, actor: id, target: ctx.target });
      return world;
    case 'moment':
      return addCoins(addMoment(world, id, effect.text), effect.coins ?? 0);
    case 'swarm':
      return setField(world, registry, ctx.target, 'swarm', () => ({
        victim: id,
        until: now + effect.ms,
      }));
    case 'sick':
      return set('sickUntil', (until) =>
        Math.max(
          typed(until, isNumber, () => `${id}.sickUntil`),
          now + effect.ms,
        ),
      );
    case 'bias':
      return set('biases', (biases) => [
        ...(Array.isArray(biases) ? biases : []).filter(
          (bias: unknown) =>
            isRecord(bias) &&
            typeof bias.until === 'number' &&
            bias.until > now,
        ),
        {
          verb: effect.verb,
          until: now + effect.ms,
          strength: effect.strength,
        },
      ]);
    case 'bond':
      return set('player', (current) => {
        const bond = bondSchema.safeParse(current);
        if (!bond.success) throw new Error(`${id} has no bond with the player`);
        return Object.fromEntries(
          BOND_KEYS.map((k) => [
            k,
            clamp(bond.data[k] + (effect.deltas[k] ?? 0)),
          ]),
        );
      });
    default:
      throw new Error(`${effect.kind} is not an effect on the actor`);
  }
}

function applyEffect(
  world: World,
  registry: Registry,
  ctx: EffectContext,
  effect: Effect,
  events: GameEvent[],
): World {
  switch (effect.kind) {
    case 'setState': {
      const { value } = effect;
      const next =
        typeof value === 'boolean'
          ? value
          : typeof value === 'object' && 'test' in value
            ? test(world, ctx, value.test)
            : evaluate(world, ctx, value);
      const id = resolve(world, ctx, effect.of);
      return setField(world, registry, id, effect.field, () => next);
    }
    case 'incState': {
      const id = resolve(world, ctx, effect.of);
      const [min, max] = effect.range ?? [-Infinity, Infinity];
      return setField(world, registry, id, effect.field, (current) =>
        clamp(
          typed(current, isNumber, () => `${id}.${effect.field}`) + effect.by,
          min,
          max,
        ),
      );
    }
    case 'spawn': {
      const near = entityOf(world, resolve(world, ctx, effect.near));
      let spawning = world.rng.spawning;
      const draw = () => {
        const next = nextFloat(spawning);
        spawning = next.state;
        return next.value;
      };
      const { offsets = [0], spread = 0 } = effect;
      const offset =
        offsets.length > 1
          ? offsets[Math.floor(draw() * offsets.length)]!
          : offsets[0]!;
      const jitter = spread > 0 ? (draw() * 2 - 1) * spread : 0;
      const computed = Object.entries(effect.computed ?? {}).map(
        ([name, expr]) => [name, evaluate(world, ctx, expr)],
      );
      const spawned = createEntity(registry, {
        id: freeId(world, effect.type),
        type: effect.type,
        x: near.x + offset + jitter,
        state: { ...effect.state, ...Object.fromEntries(computed) },
      });
      return withEntity({ ...world, rng: { ...world.rng, spawning } }, spawned);
    }
    case 'remove': {
      const id = resolve(world, ctx, effect.of);
      const entities = Object.entries(world.entities).filter(
        ([key]) => key !== id,
      );
      return { ...world, entities: Object.fromEntries(entities) };
    }
    case 'carry': {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { carriedBy, heldByPlayer, ...entity } = entityOf(
        world,
        resolve(world, ctx, effect.of),
      );
      const holder = actorId(ctx);
      return withEntity(
        world,
        holder === null
          ? { ...entity, heldByPlayer: true }
          : { ...entity, carriedBy: holder },
      );
    }
    case 'lesson':
      return lesson(world, registry, ctx, effect, events);
    case 'kick': {
      let { behaviour } = world.rng;
      const draw = () => {
        const next = nextFloat(behaviour);
        behaviour = next.state;
        return next.value;
      };
      const dir = draw() < 0.5 ? -1 : 1;
      const [min, max] = effect.power;
      const power = min + draw() * (max - min);
      const kicked = { ...world, rng: { ...world.rng, behaviour } };
      return launch(kicked, registry, ctx.target, dir * power, 0);
    }
    case 'coins':
      return addCoins(world, effect.coins);
    case 'custom': {
      const fn = registry.customEffects.get(effect.fn);
      if (fn === undefined) {
        throw new Error(`Unregistered custom effect "${effect.fn}"`);
      }
      return fn(world, ctx);
    }
    default:
      return actorEffect(world, registry, ctx, effect, events);
  }
}

/** A word this strong is half known, and shown again before a new one. */
const HALF_KNOWN = 0.5;

/** Shows the board's next word, as the prototype's word board picked it. */
function lesson(
  world: World,
  registry: Registry,
  ctx: EffectContext,
  effect: Extract<Effect, { kind: 'lesson' }>,
  events: GameEvent[],
): World {
  const { words } = effect;
  const learner = actorId(ctx) ?? world.selectedKith;
  const lexicon = learner === null ? {} : lexiconOf(world, registry, learner);
  const shown = typed(
    field(world, ctx.target, 'shown'),
    isNumber,
    () => 'shown',
  );
  const at = (k: number) => (shown + k) % words.length;
  const strength = (k: number) => {
    const { word, meaning } = words[at(k)]!;
    const entry = lexicon[word];
    return entry?.meaning === meaning ? entry.strength : 0;
  };
  const offsets = [...words.keys()];
  const half = offsets.find((k) => strength(k) > 0 && strength(k) < HALF_KNOWN);
  const unknown = offsets.map((k) => k + 1).find((k) => strength(k) === 0);
  const pick = at(half ?? unknown ?? 1);
  world = setField(world, registry, ctx.target, 'shown', () => pick);
  world = setField(
    world,
    registry,
    ctx.target,
    'shownUntil',
    () => world.clock.simTime + effect.ms,
  );
  const board = entityOf(world, ctx.target);
  if (
    learner === null ||
    !listens(world, registry, learner) ||
    Math.abs(entityOf(world, learner).x - board.x) > effect.within
  ) {
    return world;
  }
  const { word, meaning } = words[pick]!;
  const kind = actorKind(world, registry, ctx);
  const taught = teach(
    world,
    registry,
    learner,
    word,
    meaning,
    (kind && effect.strength[kind]) ?? 0,
  );
  events.push(...taught.events);
  return taught.world;
}

function applyEffects(
  world: World,
  registry: Registry,
  ctx: EffectContext,
  effects: readonly Effect[],
  events: GameEvent[],
): World {
  return effects.reduce(
    (next, effect) => applyEffect(next, registry, ctx, effect, events),
    world,
  );
}

export function actorKind(
  world: World,
  registry: Registry,
  ctx: EffectContext,
): ActorKind | undefined {
  if (ctx.actor.kind === 'player') return 'player';
  const actor = world.entities[ctx.actor.id];
  const type = actor && registry.types.get(actor.type);
  return type && ACTOR_KINDS[type.category];
}

/**
 * Why an actor of `kind` cannot do `affordance` to its `entity` now, or
 * `undefined` when it can.
 */
export function refusalOf(
  world: World,
  interaction: Interaction,
  entity: Entity,
  affordance: AffordanceDef,
  kind: ActorKind | undefined,
): string | undefined {
  const { verb } = interaction;
  if (kind === undefined || !affordance.actors.includes(kind)) {
    return `${kind ?? 'that actor'} cannot ${verb} ${entity.type}`;
  }
  if ((entity.cooldowns?.[verb] ?? -Infinity) > world.clock.simTime) {
    return `${entity.type} is cooling down from ${verb}`;
  }
  if (
    affordance.available !== undefined &&
    !test(world, interaction, affordance.available)
  ) {
    return `${entity.type} cannot be used for ${verb} now`;
  }
  return undefined;
}

/** Finds the affordance an interaction would use, or why it cannot happen now. */
export function checkInteraction(
  world: World,
  registry: Registry,
  interaction: Interaction,
): Refusal | { readonly ok: true; readonly affordance: AffordanceDef } {
  const refuse = (reason: string): Refusal => ({ ok: false, reason });
  const { verb, target } = interaction;
  const entity = world.entities[target];
  if (entity === undefined) return refuse(`no entity "${target}"`);
  const affordance = registry.types
    .get(entity.type)
    ?.affordances.find((a) => a.verb === verb);
  if (affordance === undefined) {
    return refuse(`${entity.type} does not afford ${verb}`);
  }
  const kind = actorKind(world, registry, interaction);
  const refusal = refusalOf(world, interaction, entity, affordance, kind);
  return refusal === undefined ? { ok: true, affordance } : refuse(refusal);
}

/**
 * Resolves an interaction's outcomes: evaluates every chance against the
 * world as it stands, rolls the uncertain ones on the `behaviour` stream in
 * order, then applies each outcome's effects in order. Pure, so calling it
 * and discarding the result is a dry run.
 */
export function interact(
  world: World,
  registry: Registry,
  interaction: Interaction,
): InteractionResult {
  const check = checkInteraction(world, registry, interaction);
  if (!check.ok) return check;
  const { affordance } = check;
  let behaviour = world.rng.behaviour;
  const rolls = affordance.outcomes.map((outcome) => {
    const chance = clamp(
      outcome.chance === undefined
        ? 1
        : evaluate(world, interaction, outcome.chance),
    );
    if (Number.isNaN(chance))
      throw new Error(`${interaction.verb} chance is NaN`);
    if (chance >= 1 || chance <= 0) return { chance, fired: chance >= 1 };
    const draw = nextFloat(behaviour);
    behaviour = draw.state;
    return { chance, fired: draw.value < chance };
  });
  const events: GameEvent[] = [];
  let next: World = { ...world, rng: { ...world.rng, behaviour } };
  const outcomes = affordance.outcomes.map((outcome, i) => {
    const roll = rolls[i]!;
    const applied = roll.fired ? outcome : outcome.otherwise;
    if (applied === undefined) return { ...roll, valence: 0 };
    next = applyEffects(next, registry, interaction, applied.effects, events);
    return { ...roll, valence: applied.valence };
  });
  const target = next.entities[interaction.target];
  if (affordance.cooldownMs !== undefined && target !== undefined) {
    next = withEntity(next, {
      ...target,
      cooldowns: {
        ...target.cooldowns,
        [interaction.verb]: next.clock.simTime + affordance.cooldownMs,
      },
    });
  }
  return {
    ok: true,
    world: next,
    events,
    outcomes,
    valence: outcomes.reduce((total, o) => total + o.valence, 0),
  };
}

function scaled(effect: Effect, seconds: number): Effect {
  switch (effect.kind) {
    case 'need':
    case 'health':
      return { ...effect, delta: effect.delta * seconds };
    case 'incState':
      return { ...effect, by: effect.by * seconds };
    default:
      return effect;
  }
}

/**
 * Applies effects that no affordance declares, such as a zone's, scaling
 * per-second amounts by `seconds` when given.
 */
export function affect(
  world: World,
  registry: Registry,
  ctx: EffectContext,
  effects: EffectList,
  seconds?: number,
): { readonly world: World; readonly events: readonly GameEvent[] } {
  const events: GameEvent[] = [];
  const applied =
    seconds === undefined
      ? effects
      : effects.map((effect) => scaled(effect, seconds));
  return {
    world: applyEffects(world, registry, ctx, applied, events),
    events,
  };
}

/** Applies an affordance's `continuous` effects for `dtMs` spent engaged. */
export function engage(
  world: World,
  registry: Registry,
  interaction: Interaction,
  dtMs: number,
):
  | Refusal
  | {
      readonly ok: true;
      readonly world: World;
      readonly events: readonly GameEvent[];
    } {
  const check = checkInteraction(world, registry, interaction);
  if (!check.ok) return check;
  return {
    ok: true,
    ...affect(
      world,
      registry,
      interaction,
      check.affordance.continuous ?? [],
      dtMs / 1000,
    ),
  };
}
