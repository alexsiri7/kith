import { z } from 'zod';
import type { Effect, KnownContent, Predicate } from './affordance.js';
import { adjustOpinion, urge } from './brain.js';
import {
  formatIssues,
  type Category,
  type Entity,
  type MeaningId,
  type TypeId,
  type VerbId,
} from './entity.js';
import type { GameEvent } from './event.js';
import { affect, checkInteraction, interact, test } from './interact.js';
import { nameOf, teach, tell } from './language.js';
import type { Levels, Mind, MindDef } from './mind.js';
import type { Registry } from './registry.js';
import type { Bond } from './relationship.js';
import { nextFloat } from './rng.js';
import { adjustBond } from './social.js';
import type { Presence, StepResult } from './step.js';
import { weatherAt } from './weather.js';
import { spendCoins, withEntity, type EntityId, type World } from './world.js';
import { crossings, sideOf, zonesOf, type Zone } from './zone.js';

/**
 * Rules an entity follows to look after others, in priority order: lower a
 * bridge for one stranded, feed one starving, see one in danger of the cold
 * to shelter. Distances are in px, speeds in px per game second, durations in
 * sim milliseconds; "any above" means any listed need is above its level.
 */
export interface PlannerDef {
  /** Entities of this category with a mind are the ones it looks after. */
  readonly looksAfter: Category;
  readonly movement: {
    /** Its speed with a task, and without. */
    readonly busy: number;
    readonly idle: number;
    readonly arriveWithin: number;
    readonly bounds: readonly [number, number];
    /** How far from one it looks after it stands to lead, feed or escort it. */
    readonly beside: number;
  };
  /** The word it uses for each meaning it says or teaches. */
  readonly words: Readonly<Record<MeaningId, string>>;
  readonly say: {
    readonly bridge: string;
    readonly food: string;
    readonly machine: string;
    readonly home: string;
    readonly broke: string;
  };
  /** One across a zone from its dock in a storm, or with any need above `cold`, is stranded. */
  readonly bridge: {
    readonly lever: TypeId;
    readonly verb: VerbId;
    /** The lever's state field naming the zone it makes passable. */
    readonly link: string;
    /** How far from a lever or machine it stands to use it. */
    readonly offset: number;
    readonly cold: Levels;
  };
  readonly feed: {
    /** Any above `above`, or any above `weak.above` with health below `weak.health`. */
    readonly hungry: {
      readonly above: Levels;
      readonly weak: { readonly above: Levels; readonly health: number };
    };
    readonly verb: VerbId;
    readonly meaning: MeaningId;
    readonly teach: number;
    /** Food of the bought type this close, for which `fresh` holds, is enough. */
    readonly nearby: { readonly within: number; readonly fresh: Predicate };
    /** Leads it to food it could eat itself, at most once every `everyMs`. */
    readonly lead: {
      readonly everyMs: number;
      readonly ms: number;
      readonly strength: number;
    };
    readonly machine: {
      readonly type: TypeId;
      readonly verb: VerbId;
      readonly offset: number;
    };
    /** Bought with the player's coins at its dock. */
    readonly buy: {
      readonly price: number;
      readonly spawn: Extract<Effect, { kind: 'spawn' }>;
    };
    /** Where it puts the food down, from the one it feeds. */
    readonly drop: number;
    /** How often it says it has no coins. */
    readonly brokeEveryMs: number;
    readonly bond: Partial<Bond>;
  };
  readonly shelter: {
    readonly types: readonly TypeId[];
    readonly sound: Predicate;
    /** One this close to a sound shelter is in it. */
    readonly within: number;
    /** Any above `above`; in a storm any above `storm`; or weak and any above `weak.above`. */
    readonly when: {
      readonly above: Levels;
      readonly storm: Levels;
      readonly weak: { readonly above: Levels; readonly health: number };
    };
    readonly bias: {
      readonly verb: VerbId;
      readonly ms: number;
      readonly strength: number;
    };
    readonly meaning: MeaningId;
    readonly teach: number;
    /** How long it walks beside one it led, until that one is in shelter. */
    readonly escortMs: number;
    readonly bond: Partial<Bond>;
  };
  /** Pottering within `range` around its dock. */
  readonly idle: {
    readonly range: number;
    readonly ms: readonly [number, number];
  };
  /** Naming what an awake one nearby is going for, else the player or itself. */
  readonly naming: {
    readonly within: number;
    readonly every: readonly [number, number];
    readonly strength: number;
    /** How strongly names are taught. */
    readonly names: number;
    /** The chance it names the player, while watched, rather than the other. */
    readonly player: number;
  };
  /** Warning one off a hazard zone it would cross, or a hazard it goes for. */
  readonly warning: {
    readonly refuse: MeaningId;
    readonly strength: number;
    readonly opinion: number;
    readonly zones: {
      readonly everyMs: number;
      readonly within: number;
      /** How close to the zone's edge one must be. */
      readonly bank: number;
    };
    /** Only while the other thinks at least `below` of the hazard. */
    readonly hazards: {
      readonly types: readonly TypeId[];
      readonly everyMs: number;
      readonly within: number;
      readonly below: number;
    };
  };
}

const id = z.string();

const taskSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('lever'), lever: id }),
  z.object({ kind: z.literal('lead'), kith: id }),
  z.object({ kind: z.literal('vend'), kith: id, machine: id }),
  z.object({ kind: z.literal('buy'), kith: id }),
  z.object({ kind: z.literal('feed'), kith: id, item: id }),
  z.object({ kind: z.literal('guide'), kith: id, shelter: id }),
  z.object({ kind: z.literal('escort'), kith: id, until: z.number() }),
]);

/** The state fields a planner reads and writes, spread into its type's state. */
export const plannerShape = {
  /** Where it potters and buys. */
  dock: z.number().default(0),
  task: taskSchema.nullable().default(null),
  /** Where it potters to while it has no task. */
  tx: z.number().nullable().default(null),
  idleUntil: z.number().default(0),
  /** By id: when it last led each one to food. */
  led: z.record(z.string(), z.number()).default({}),
  brokeAt: z.number().nullable().default(null),
  nextName: z.number().default(0),
  nextWarn: z.number().default(0),
  nextHazard: z.number().default(0),
};

export const plannerState = z.object(plannerShape);
export type Planner = z.infer<typeof plannerState>;
export type Task = NonNullable<Planner['task']>;

/** Checks a planner against the known content, phrased to follow `type "<id>" `. */
export function plannerProblems(
  def: PlannerDef,
  defaults: unknown,
  known: KnownContent,
): string[] {
  const problems: string[] = [];
  const state = plannerState.safeParse(defaults);
  if (!state.success) {
    for (const issue of formatIssues(state.error)) {
      problems.push(`planner needs state field ${issue}`);
    }
  }
  const types = [
    def.bridge.lever,
    def.feed.machine.type,
    def.feed.buy.spawn.type,
    ...def.shelter.types,
    ...def.warning.hazards.types,
  ];
  for (const type of new Set(types)) {
    if (!known.types.has(type)) {
      problems.push(`planner uses unknown type "${type}"`);
    }
  }
  const needs = [
    def.bridge.cold,
    def.feed.hungry.above,
    def.feed.hungry.weak.above,
    def.shelter.when.above,
    def.shelter.when.storm,
    def.shelter.when.weak.above,
  ].flatMap(Object.keys);
  for (const need of new Set(needs)) {
    if (!known.needs.has(need)) {
      problems.push(`planner uses unknown need "${need}"`);
    }
  }
  for (const meaning of Object.keys(def.words)) {
    if (!known.meanings.has(meaning)) {
      problems.push(`planner has a word for unknown meaning "${meaning}"`);
    }
  }
  for (const meaning of [
    def.feed.meaning,
    def.shelter.meaning,
    def.warning.refuse,
  ]) {
    if (!(meaning in def.words)) {
      problems.push(`planner has no word for meaning "${meaning}"`);
    }
  }
  const verbs = [
    def.bridge.verb,
    def.feed.verb,
    def.feed.machine.verb,
    def.shelter.bias.verb,
  ];
  for (const verb of new Set(verbs)) {
    if (!known.verbs.has(verb)) {
      problems.push(`planner uses unknown verb "${verb}"`);
    }
  }
  return problems;
}

/** An entity whose type declares a planner. */
interface Self {
  readonly id: EntityId;
  readonly def: PlannerDef;
  readonly registry: Registry;
}

/** One it looks after: hatched, alive and not held by a zone. */
interface Ward {
  readonly id: EntityId;
  readonly x: number;
  readonly mind: Mind;
  readonly def: MindDef;
  readonly name: string;
}

const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));

const between = (r: number, [min, max]: readonly [number, number]) =>
  min + r * (max - min);

function anyAbove(needs: Levels, levels: Levels): boolean {
  for (const need in levels) {
    if ((needs[need] ?? 0) > levels[need]!) return true;
  }
  return false;
}

const loose = (entity: Entity) =>
  entity.carriedBy === undefined && entity.heldByPlayer !== true;

const reaches = (zones: readonly Zone[], from: number, to: number) =>
  crossings(zones, from, to).length === 0;

/** Unchecked, for speed, like `mindOf`: states are validated on creation and load. */
function plannerOf(world: World, self: Self): Planner {
  return world.entities[self.id]!.state as Planner;
}

function withPlanner(
  world: World,
  self: Self,
  change: Partial<Planner>,
  x?: number,
): World {
  const entity = world.entities[self.id]!;
  const state = { ...(entity.state as Planner), ...change };
  return withEntity(world, { ...entity, ...(x !== undefined && { x }), state });
}

function roll(world: World): [number, World] {
  const draw = nextFloat(world.rng.behaviour);
  return [
    draw.value,
    { ...world, rng: { ...world.rng, behaviour: draw.state } },
  ];
}

/** What it sees this step: the hazard zones, and those it looks after. */
interface Scene {
  readonly zones: readonly Zone[];
  readonly wards: readonly Ward[];
}

function sceneOf(world: World, self: Self): Scene {
  return { zones: zonesOf(world, self.registry), wards: wardsOf(world, self) };
}

function wardsOf(world: World, self: Self): Ward[] {
  const wards: Ward[] = [];
  for (const entity of Object.values(world.entities)) {
    const type = self.registry.types.get(entity.type);
    if (type?.mind === undefined || type.category !== self.def.looksAfter) {
      continue;
    }
    const mind = entity.state as Mind;
    if (!mind.alive || mind.stage === 'egg' || mind.inZone !== null) continue;
    const { id, x, state } = entity;
    wards.push({ id, x, mind, def: type.mind, name: nameOf(state) });
  }
  return wards;
}

const going = (mind: Mind) => mind.act !== null && !mind.act.done;

/** Where it stands to use something at `x`, on the side it comes from. */
const standBy = (x: number, from: number, offset: number) =>
  x + (from < x ? -offset : offset);

/** Where it stands by one at `x`: past it, unless that is out of bounds or across a zone. */
function beside(def: PlannerDef, zones: readonly Zone[], x: number): number {
  const { beside, bounds } = def.movement;
  const past = x + beside;
  return past > bounds[1] || !reaches(zones, x, past) ? x - beside : past;
}

function said(self: Self, text: string, events: GameEvent[]) {
  events.push({ type: 'said', actor: self.id, text });
}

function teachWord(
  world: World,
  self: Self,
  ward: EntityId,
  meaning: MeaningId,
  strength: number,
  events: GameEvent[],
): World {
  const word = self.def.words[meaning];
  if (word === undefined) return world;
  const taught = teach(world, self.registry, ward, word, meaning, strength);
  events.push(...taught.events);
  return taught.world;
}

function hungry(def: PlannerDef, ward: Ward): boolean {
  const { above, weak } = def.feed.hungry;
  const { needs, health } = ward.mind;
  return (
    anyAbove(needs, above) ||
    (anyAbove(needs, weak.above) && health < weak.health)
  );
}

function coldOrScared(def: PlannerDef, ward: Ward, storm: boolean): boolean {
  const { above, storm: scared, weak } = def.shelter.when;
  const { needs, health } = ward.mind;
  return (
    anyAbove(needs, above) ||
    (storm && anyAbove(needs, scared)) ||
    (anyAbove(needs, weak.above) && health < weak.health)
  );
}

function foodNear(world: World, self: Self, ward: Ward): boolean {
  const { nearby, buy } = self.def.feed;
  return Object.values(world.entities).some(
    (item) =>
      item.type === buy.spawn.type &&
      loose(item) &&
      Math.abs(item.x - ward.x) < nearby.within &&
      test(world, { actor: actor(self), target: item.id }, nearby.fresh),
  );
}

/** Food it could reach and would eat by itself. */
function freeFood(
  world: World,
  self: Self,
  zones: readonly Zone[],
  ward: Ward,
): boolean {
  const verb = self.def.feed.verb;
  return Object.values(world.entities).some(
    (food) =>
      loose(food) &&
      (ward.mind.opinions[food.type] ?? 0) >= ward.def.attention.avoidBelow &&
      reaches(zones, ward.x, food.x) &&
      checkInteraction(world, self.registry, {
        actor: { kind: 'entity', id: ward.id },
        target: food.id,
        verb,
      }).ok,
  );
}

function shelters(world: World, self: Self): Entity[] {
  const { types } = self.def.shelter;
  return Object.values(world.entities).filter((e) => types.includes(e.type));
}

function sound(world: World, self: Self, shelter: Entity): boolean {
  return test(
    world,
    { actor: actor(self), target: shelter.id },
    self.def.shelter.sound,
  );
}

function sheltered(world: World, self: Self, x: number): boolean {
  return shelters(world, self).some(
    (shelter) =>
      Math.abs(shelter.x - x) < self.def.shelter.within &&
      sound(world, self, shelter),
  );
}

/** The nearest sound shelter it could walk to, else the nearest of any. */
function nearestShelter(
  world: World,
  self: Self,
  zones: readonly Zone[],
  ward: Ward,
): Entity | undefined {
  const all = shelters(world, self).sort(
    (a, b) => Math.abs(a.x - ward.x) - Math.abs(b.x - ward.x),
  );
  return (
    all.find(
      (shelter) =>
        sound(world, self, shelter) && reaches(zones, ward.x, shelter.x),
    ) ?? all[0]
  );
}

function urged(mind: Mind, now: number, verb: VerbId): boolean {
  return mind.biases.some((bias) => bias.verb === verb && bias.until > now);
}

function actor(self: Self) {
  return { kind: 'entity', id: self.id } as const;
}

/** The levers that make each impassable zone passable, by zone. */
function leversOf(
  world: World,
  self: Self,
  zones: readonly Zone[],
): { readonly lever: Entity; readonly zone: Zone }[] {
  const { lever: type, link } = self.def.bridge;
  const levers: { lever: Entity; zone: Zone }[] = [];
  for (const lever of Object.values(world.entities)) {
    if (lever.type !== type) continue;
    const opens = (lever.state as Readonly<Record<string, unknown>>)[link];
    const zone = zones.find((z) => z.id === opens && !z.passable);
    if (zone !== undefined) levers.push({ lever, zone });
  }
  return levers;
}

/** A lever task for the nearest zone in the way from `from` to `to`, if it can reach its lever. */
function leverTask(
  world: World,
  self: Self,
  zones: readonly Zone[],
  from: number,
  to: number,
): Task | null {
  const blocking = crossings(zones, from, to)[0];
  if (blocking === undefined) return null;
  const found = leversOf(world, self, zones).find(
    ({ lever, zone }) =>
      zone.id === blocking.id &&
      reaches(zones, from, standBy(lever.x, from, self.def.bridge.offset)),
  );
  return found === undefined ? null : { kind: 'lever', lever: found.lever.id };
}

function machineFor(
  world: World,
  self: Self,
  zones: readonly Zone[],
  x: number,
): Entity | undefined {
  const { type, verb, offset } = self.def.feed.machine;
  return Object.values(world.entities)
    .filter(
      (machine) =>
        machine.type === type &&
        reaches(zones, x, standBy(machine.x, x, offset)) &&
        checkInteraction(world, self.registry, {
          actor: actor(self),
          target: machine.id,
          verb,
        }).ok,
    )
    .sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0];
}

/**
 * Picks a task by its rules in priority order, each over everyone it looks
 * after before the next: the bridge, then food, then shelter. One it cannot
 * reach gets the bridge lowered first.
 */
function choose(
  world: World,
  self: Self,
  { zones, wards }: Scene,
  events: GameEvent[],
): World {
  const { def } = self;
  const now = world.clock.simTime;
  const { x } = world.entities[self.id]!;
  const { dock, led, brokeAt } = plannerOf(world, self);
  const storm = weatherAt(world.seed, now).storm;
  const take = (task: Task) => withPlanner(world, self, { task });

  for (const { lever, zone } of leversOf(world, self, zones)) {
    const stranded = wards.some((ward) => {
      const side = sideOf(zone, ward.x);
      return (
        side !== 0 &&
        side !== sideOf(zone, dock) &&
        (storm || anyAbove(ward.mind.needs, def.bridge.cold))
      );
    });
    if (stranded && reaches(zones, x, standBy(lever.x, x, def.bridge.offset))) {
      return take({ kind: 'lever', lever: lever.id });
    }
  }

  for (const ward of wards) {
    if (!hungry(def, ward) || foodNear(world, self, ward)) continue;
    if (going(ward.mind) && ward.mind.act?.verb === def.feed.verb) continue;
    const by = beside(def, zones, ward.x);
    if (!reaches(zones, x, by)) {
      const lever = leverTask(world, self, zones, x, by);
      if (lever !== null) return take(lever);
      continue;
    }
    const last = led[ward.id];
    if (
      (last === undefined || now - last > def.feed.lead.everyMs) &&
      freeFood(world, self, zones, ward)
    ) {
      return take({ kind: 'lead', kith: ward.id });
    }
    const machine = machineFor(world, self, zones, x);
    if (machine !== undefined) {
      return take({ kind: 'vend', kith: ward.id, machine: machine.id });
    }
    if (world.player.coins >= def.feed.buy.price) {
      return take({ kind: 'buy', kith: ward.id });
    }
    if (brokeAt === null || now - brokeAt > def.feed.brokeEveryMs) {
      world = withPlanner(world, self, { brokeAt: now });
      said(self, def.say.broke, events);
    }
  }

  for (const ward of wards) {
    if (
      !coldOrScared(def, ward, storm) ||
      sheltered(world, self, ward.x) ||
      urged(ward.mind, now, def.shelter.bias.verb)
    ) {
      continue;
    }
    const shelter = nearestShelter(world, self, zones, ward);
    if (shelter === undefined) continue;
    const by = beside(def, zones, ward.x);
    if (!reaches(zones, x, by)) {
      const lever = leverTask(world, self, zones, x, by);
      if (lever !== null) return take(lever);
      continue;
    }
    return take({ kind: 'guide', kith: ward.id, shelter: shelter.id });
  }
  return world;
}

/** Where the task takes it, or undefined once it cannot be done or is over. */
function whereTo(
  world: World,
  self: Self,
  zones: readonly Zone[],
  task: Task,
  x: number,
) {
  const { def } = self;
  if (task.kind === 'lever') {
    const lever = world.entities[task.lever];
    return lever && standBy(lever.x, x, def.bridge.offset);
  }
  if (task.kind === 'buy') return plannerOf(world, self).dock;
  if (task.kind === 'vend') {
    const machine = world.entities[task.machine];
    return machine && standBy(machine.x, x, def.feed.machine.offset);
  }
  const ward = world.entities[task.kith];
  if (ward === undefined || !(ward.state as Mind).alive) return undefined;
  if (task.kind === 'feed' && world.entities[task.item] === undefined) {
    return undefined;
  }
  if (task.kind === 'guide' && world.entities[task.shelter] === undefined) {
    return undefined;
  }
  if (
    task.kind === 'escort' &&
    (world.clock.simTime > task.until || sheltered(world, self, ward.x))
  ) {
    return undefined;
  }
  return beside(def, zones, ward.x);
}

/** Ends its task, putting down whatever it carries where it stands. */
function drop(world: World, self: Self): World {
  const { task } = plannerOf(world, self);
  const item = task?.kind === 'feed' ? world.entities[task.item] : undefined;
  if (item !== undefined) {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { carriedBy, ...put } = item;
    world = withEntity(world, put);
  }
  return withPlanner(world, self, { task: null });
}

/** The id of the one entity in `after` that `before` did not have. */
function added(before: World, after: World): EntityId | undefined {
  return Object.keys(after.entities).find((id) => !(id in before.entities));
}

function carry(world: World, self: Self, item: EntityId): World {
  return affect(world, self.registry, { actor: actor(self), target: item }, [
    { kind: 'carry' },
  ]).world;
}

/** Does what it came to do, once there. */
function arrive(
  world: World,
  self: Self,
  task: Task,
  events: GameEvent[],
): World {
  const { def, registry } = self;
  const now = world.clock.simTime;
  const done = () => withPlanner(world, self, { task: null });
  switch (task.kind) {
    case 'lever': {
      const { link } = def.bridge;
      const lever = world.entities[task.lever]!;
      const opens = (lever.state as Readonly<Record<string, unknown>>)[link];
      const zone = zonesOf(world, registry).find((z) => z.id === opens);
      if (zone !== undefined && !zone.passable) {
        const used = interact(world, registry, {
          actor: actor(self),
          target: lever.id,
          verb: def.bridge.verb,
        });
        if (used.ok) {
          world = used.world;
          events.push(...used.events);
          said(self, def.say.bridge, events);
        }
      }
      return done();
    }
    case 'lead': {
      const { lead } = def.feed;
      const { led } = plannerOf(world, self);
      world = withPlanner(world, self, { led: { ...led, [task.kith]: now } });
      world = urge(world, registry, task.kith, {
        verb: def.feed.verb,
        ms: lead.ms,
        strength: lead.strength,
      });
      said(self, def.say.food, events);
      world = teachWord(
        world,
        self,
        task.kith,
        def.feed.meaning,
        def.feed.teach,
        events,
      );
      return done();
    }
    case 'vend': {
      const used = interact(world, registry, {
        actor: actor(self),
        target: task.machine,
        verb: def.feed.machine.verb,
      });
      const item = used.ok ? added(world, used.world) : undefined;
      if (!used.ok || item === undefined) return done();
      events.push(...used.events);
      world = carry(used.world, self, item);
      said(self, def.say.machine, events);
      return withPlanner(world, self, {
        task: { kind: 'feed', kith: task.kith, item },
      });
    }
    case 'buy': {
      const { price, spawn } = def.feed.buy;
      const paid = spendCoins(world, price);
      if (paid === null) return done();
      const bought = affect(
        paid,
        registry,
        { actor: actor(self), target: self.id },
        [spawn],
      ).world;
      const item = added(paid, bought)!;
      world = carry(bought, self, item);
      events.push({ type: 'tockBought', actor: self.id, sku: spawn.type });
      return withPlanner(world, self, {
        task: { kind: 'feed', kith: task.kith, item },
      });
    }
    case 'feed': {
      const ward = world.entities[task.kith]!;
      const [min, max] = def.movement.bounds;
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { carriedBy, ...item } = world.entities[task.item]!;
      world = withEntity(world, {
        ...item,
        x: clamp(ward.x + def.feed.drop, min, max),
      });
      said(self, def.say.food, events);
      world = teachWord(
        world,
        self,
        task.kith,
        def.feed.meaning,
        def.feed.teach,
        events,
      );
      world = adjustBond(world, registry, task.kith, self.id, def.feed.bond);
      return done();
    }
    case 'guide': {
      const { shelter } = def;
      world = urge(world, registry, task.kith, {
        ...shelter.bias,
        target: task.shelter,
      });
      said(self, def.say.home, events);
      world = teachWord(
        world,
        self,
        task.kith,
        shelter.meaning,
        shelter.teach,
        events,
      );
      world = adjustBond(world, registry, task.kith, self.id, shelter.bond);
      return withPlanner(world, self, {
        task: {
          kind: 'escort',
          kith: task.kith,
          until: now + shelter.escortMs,
        },
      });
    }
    case 'escort':
      return world;
  }
}

/** Now and then, names what an awake one nearby is going for, else the player or that one. */
function name(
  world: World,
  self: Self,
  { wards }: Scene,
  presence: Presence,
  events: GameEvent[],
): World {
  const { def, registry } = self;
  const now = world.clock.simTime;
  if (now <= plannerOf(world, self).nextName) return world;
  const { x } = world.entities[self.id]!;
  const ward = wards.find(
    (ward) => !ward.mind.asleep && Math.abs(ward.x - x) < def.naming.within,
  );
  if (ward === undefined) return world;
  let r: number;
  [r, world] = roll(world);
  world = withPlanner(world, self, {
    nextName: now + between(r, def.naming.every),
  });
  const { act } = ward.mind;
  const focus =
    act !== null && !act.done && act.type !== null
      ? registry.types.get(act.type)?.meaning
      : undefined;
  const word = focus === undefined ? undefined : def.words[focus];
  let told: StepResult | null = null;
  if (focus !== undefined && word !== undefined) {
    told = tell(
      world,
      registry,
      self.id,
      ward.id,
      word,
      focus,
      def.naming.strength,
    );
  } else {
    const player = world.player.name;
    let callsPlayer = false;
    if (presence.watching && player !== '') {
      [r, world] = roll(world);
      callsPlayer = r < def.naming.player;
    }
    if (callsPlayer) {
      said(self, `${player}!`, events);
      told = teach(world, registry, ward.id, player, 'you', def.naming.names);
    } else if (ward.name !== '') {
      told = tell(
        world,
        registry,
        self.id,
        ward.id,
        ward.name,
        'self',
        def.naming.names,
      );
    }
  }
  if (told === null) return world;
  events.push(...told.events);
  return told.world;
}

/** Says `word, no!`, thinks the other worse of `type`, and teaches it the words. */
function warn(
  world: World,
  self: Self,
  ward: Ward,
  type: TypeId,
  meanings: readonly MeaningId[],
  events: GameEvent[],
): World {
  const { warning, words } = self.def;
  said(self, `${words[meanings[0]!]}, no!`, events);
  world = adjustOpinion(world, self.registry, ward.id, type, warning.opinion);
  for (const meaning of meanings) {
    world = teachWord(world, self, ward.id, meaning, warning.strength, events);
  }
  events.push({ type: 'warned', actor: self.id, target: ward.id });
  return world;
}

function fears(ward: Ward, type: TypeId): boolean {
  const { base, curiosity } = ward.def.zoneFear;
  return (
    (ward.mind.opinions[type] ?? 0) <=
    -(base + curiosity * ward.mind.genome.curiosity)
  );
}

/** Warns one near a zone's bank, going across it unafraid. */
function warnOffZones(
  world: World,
  self: Self,
  scene: Scene,
  events: GameEvent[],
): World {
  const { def, registry } = self;
  const { within, bank, everyMs } = def.warning.zones;
  const now = world.clock.simTime;
  if (now <= plannerOf(world, self).nextWarn) return world;
  const { x } = world.entities[self.id]!;
  const zones = scene.zones.filter((zone) => !zone.passable);
  for (const ward of scene.wards) {
    const { act } = ward.mind;
    if (act === null || act.done || Math.abs(ward.x - x) > within) continue;
    for (const zone of zones) {
      const meaning = registry.types.get(zone.type)?.meaning;
      if (
        meaning === undefined ||
        !(meaning in def.words) ||
        fears(ward, zone.type) ||
        Math.min(Math.abs(ward.x - zone.lo), Math.abs(ward.x - zone.hi)) >=
          bank ||
        sideOf(zone, act.tx) === sideOf(zone, ward.x)
      ) {
        continue;
      }
      world = withPlanner(world, self, { nextWarn: now + everyMs });
      return warn(world, self, ward, zone.type, [meaning], events);
    }
  }
  return world;
}

/** Warns one going for a hazard it does not yet think badly enough of. */
function warnOffHazards(
  world: World,
  self: Self,
  { wards }: Scene,
  events: GameEvent[],
): World {
  const { def, registry } = self;
  const { types, within, below, everyMs } = def.warning.hazards;
  const now = world.clock.simTime;
  if (now <= plannerOf(world, self).nextHazard) return world;
  const { x } = world.entities[self.id]!;
  for (const ward of wards) {
    const { act } = ward.mind;
    if (act === null || act.done || act.type === null) continue;
    if (act.target?.kind !== 'entity' || !types.includes(act.type)) continue;
    if (Math.abs(ward.x - x) > within) continue;
    if ((ward.mind.opinions[act.type] ?? 0) < below) continue;
    const meaning = registry.types.get(act.type)?.meaning;
    if (meaning === undefined || !(meaning in def.words)) continue;
    world = withPlanner(world, self, { nextHazard: now + everyMs });
    return warn(
      world,
      self,
      ward,
      act.type,
      [meaning, def.warning.refuse],
      events,
    );
  }
  return world;
}

/**
 * Walks toward where its task takes it, or about its dock without one, and
 * does the task once there. A task across an impassable zone becomes
 * lowering its bridge, or is given up when it cannot.
 */
function walk(
  world: World,
  self: Self,
  { zones }: Scene,
  dtMs: number,
  events: GameEvent[],
): World {
  const { def } = self;
  const now = world.clock.simTime;
  const { x } = world.entities[self.id]!;
  let { task } = plannerOf(world, self);
  let tx: number | undefined;
  let pottering: Partial<Planner> = {};
  if (task !== null) {
    tx = whereTo(world, self, zones, task, x);
    if (tx !== undefined && task.kind !== 'lever' && !reaches(zones, x, tx)) {
      world = drop(world, self);
      task = leverTask(world, self, zones, x, tx);
      world = withPlanner(world, self, { task });
      tx = task === null ? undefined : whereTo(world, self, zones, task, x);
    }
    if (tx === undefined) return drop(world, self);
  } else {
    const planner = plannerOf(world, self);
    tx = planner.tx ?? x;
    if (now > planner.idleUntil) {
      let r: number;
      [r, world] = roll(world);
      const [min, max] = def.movement.bounds;
      const potter = clamp(planner.dock + (r - 0.5) * def.idle.range, min, max);
      tx = reaches(zones, x, potter) ? potter : x;
      [r, world] = roll(world);
      pottering = { tx, idleUntil: now + between(r, def.idle.ms) };
    }
  }
  const speed = task === null ? def.movement.idle : def.movement.busy;
  const nx =
    x + Math.sign(tx - x) * Math.min(Math.abs(tx - x), (speed * dtMs) / 1000);
  const moves = nx !== x && reaches(zones, x, nx);
  if (moves || 'tx' in pottering) {
    world = withPlanner(world, self, pottering, moves ? nx : undefined);
  }
  if (moves) {
    const item = task?.kind === 'feed' ? world.entities[task.item] : undefined;
    if (item !== undefined) world = withEntity(world, { ...item, x: nx });
  }
  const at = world.entities[self.id]!.x;
  if (task === null || Math.abs(tx - at) >= def.movement.arriveWithin) {
    return world;
  }
  return arrive(world, self, task, events);
}

/**
 * One step of an entity that looks after others: with no task it picks one
 * by its rules, else potters about its dock naming things; it walks to where
 * its task takes it and does it there; and on duty or not, it warns others
 * off hazards. It never crosses an impassable zone: a task on the far side
 * waits for the bridge.
 */
export function planStep(
  world: World,
  registry: Registry,
  presence: Presence,
  live: boolean,
  id: EntityId,
  dtMs: number,
): StepResult {
  const entity = world.entities[id];
  const def = entity && registry.types.get(entity.type)?.planner;
  if (def === undefined) return { world, events: [] };
  const self: Self = { id, def, registry };
  const events: GameEvent[] = [];
  let scene = sceneOf(world, self);
  if (plannerOf(world, self).task === null) {
    world = choose(world, self, scene, events);
  }
  const { task } = plannerOf(world, self);
  world = walk(world, self, scene, dtMs, events);
  // Walking can pull a lever, which changes the zones.
  scene = sceneOf(world, self);
  if (task === null && live) {
    world = name(world, self, scene, presence, events);
  }
  world = warnOffZones(world, self, scene, events);
  world = warnOffHazards(world, self, scene, events);
  return { world, events };
}
