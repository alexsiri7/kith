import { z } from 'zod';
import {
  conditionProblems,
  type EffectContext,
  type KnownContent,
  type Predicate,
} from './affordance.js';
import { formatIssues, type Entity, type TypeId } from './entity.js';
import { test } from './interact.js';
import { freeToAct, type Mind } from './mind.js';
import type { Registry } from './registry.js';
import { nextFloat } from './rng.js';
import { withEntity, type World } from './world.js';
import { crossings, zonesOf, type Zone } from './zone.js';

/**
 * How a critter potters about, flees and hides by itself. Distances are px,
 * speeds px per game second and times game ms.
 */
export interface CritterDef {
  /** The nearest entity of this type is its home: it potters about it, flees to it and hides there. */
  readonly home?: TypeId;
  /** The x-range it keeps to. */
  readonly bounds: readonly [number, number];
  readonly wander: {
    /** Picks spots up to this far either side of home, or of where it stands without one. */
    readonly range: number;
    readonly speed: number;
    /** On average it picks a new spot this often, as well as on arriving. */
    readonly everyMs: number;
  };
  readonly flee: {
    /** An awake mind this close whose current act is aimed at it sets it off. */
    readonly chasedWithin?: number;
    /** Any awake mind this close sets it off. */
    readonly nearWithin?: number;
    /** Holding, tested on itself, such as having just been poked, sets it off. */
    readonly when?: Predicate;
    readonly speed: number;
    /**
     * `home` runs home and hides there; `away` darts `distance` from the
     * nearest awake mind, as `home` does when no home stands in the garden.
     */
    readonly to: 'home' | 'away';
    readonly distance: number;
    /** It gives up fleeing after this long. */
    readonly ms: number;
    /** How long it stays hidden once it reaches home. */
    readonly hideMs?: number;
  };
  /** It hides while this holds, tested on itself: at home when it has one, else where it is. */
  readonly hideWhen?: Predicate;
}

/**
 * The state fields a critter reads and writes. A type with `critter` spreads
 * this shape into its state.
 */
export const critterShape = {
  /** Where it is pottering to; null until it picks a spot. */
  tx: z.number().nullable().default(null),
  fleeing: z
    .object({ tx: z.number(), until: z.number() })
    .nullable()
    .default(null),
  hidden: z.boolean().default(false),
  hiddenUntil: z.number().default(0),
};

export const critterState = z.object(critterShape);
export type Critter = z.infer<typeof critterState>;

/** It counts as having arrived this close to where it is going. */
const ARRIVE_WITHIN = 4;

/** Checks a critter definition, phrased to follow `type "<id>" `. */
export function critterProblems(
  def: CritterDef,
  defaults: Readonly<Record<string, unknown>>,
  known: KnownContent,
): string[] {
  const problems: string[] = [];
  for (const field of Object.keys(critterShape)) {
    if (!(field in defaults)) {
      problems.push(`critter needs state field "${field}"`);
    }
  }
  const state = critterState.safeParse(defaults);
  if (!state.success) {
    for (const issue of formatIssues(state.error)) {
      problems.push(`critter needs state field ${issue}`);
    }
  }
  const { home, bounds, wander, flee } = def;
  if (home !== undefined && !known.types.has(home)) {
    problems.push(`critter has unknown home type "${home}"`);
  }
  if (flee.to === 'home' && home === undefined) {
    problems.push('critter flees home but has none');
  }
  if (!(bounds[0] <= bounds[1])) {
    problems.push(`critter has invalid bounds [${bounds.join(', ')}]`);
  }
  const amounts = [
    wander.range,
    wander.speed,
    flee.speed,
    flee.distance,
    flee.ms,
    flee.hideMs ?? 0,
    flee.chasedWithin ?? 0,
    flee.nearWithin ?? 0,
  ];
  if (!amounts.every((amount) => amount >= 0) || !(wander.everyMs > 0)) {
    problems.push('critter has a negative or invalid distance, speed or time');
  }
  if (
    flee.chasedWithin === undefined &&
    flee.nearWithin === undefined &&
    flee.when === undefined
  ) {
    problems.push('critter has nothing that makes it flee');
  }
  const predicates = [flee.when, def.hideWhen].filter((p) => p !== undefined);
  for (const problem of conditionProblems(predicates, [], defaults, known)) {
    problems.push(`critter ${problem}`);
  }
  return problems;
}

function critterOf(entity: Entity): Critter {
  return entity.state as Critter;
}

/** Minds that would frighten a critter: alive, awake, hatched and free to move. */
function awakeMinds(world: World, registry: Registry): Entity[] {
  return Object.values(world.entities).filter((entity) => {
    if (registry.types.get(entity.type)?.mind === undefined) return false;
    return freeToAct(entity.state as Mind);
  });
}

function nearest(x: number, entities: readonly Entity[]): Entity | undefined {
  let best: Entity | undefined;
  for (const entity of entities) {
    if (best === undefined || Math.abs(entity.x - x) < Math.abs(best.x - x)) {
      best = entity;
    }
  }
  return best;
}

const chasing = (mind: Entity, id: string) => {
  const { act } = mind.state as Mind;
  return (
    act !== null &&
    !act.done &&
    act.target?.kind === 'entity' &&
    act.target.id === id
  );
};

const clamp = (x: number, [lo, hi]: readonly [number, number]) =>
  Math.min(hi, Math.max(lo, x));

/** Whether a mind chasing it, a mind too near or its own `flee.when` sets it off. */
function startled(
  world: World,
  def: CritterDef,
  self: EffectContext & { readonly target: string },
  x: number,
  minds: readonly Entity[],
): boolean {
  const { chasedWithin, nearWithin, when } = def.flee;
  return (
    (chasedWithin !== undefined &&
      minds.some(
        (mind) =>
          Math.abs(mind.x - x) <= chasedWithin && chasing(mind, self.target),
      )) ||
    (nearWithin !== undefined &&
      minds.some((mind) => Math.abs(mind.x - x) <= nearWithin)) ||
    (when !== undefined && test(world, self, when))
  );
}

/** Where going from `x` to `nx` stops before the first impassable zone, if one is in the way. */
function stopShort(
  zones: readonly Zone[],
  x: number,
  nx: number,
): number | undefined {
  const [zone] = crossings(zones, x, nx);
  if (zone === undefined) return undefined;
  return nx > x ? zone.lo - 1 : zone.hi + 1;
}

/**
 * Moves every free critter for `dtMs`: it hides while its `hideWhen` holds or
 * after running home, flees when chased, approached or startled, and
 * otherwise potters about its home. It never walks into an impassable zone.
 * Draws on the `behaviour` stream.
 */
export function moveCritters(
  world: World,
  registry: Registry,
  dtMs: number,
): World {
  let next = world;
  let minds: Entity[] | undefined;
  let zones: Zone[] | undefined;
  const now = world.clock.simTime;
  const draw = () => {
    const result = nextFloat(next.rng.behaviour);
    next = { ...next, rng: { ...next.rng, behaviour: result.state } };
    return result.value;
  };
  for (const entity of Object.values(world.entities)) {
    const def = registry.types.get(entity.type)?.critter;
    if (
      def === undefined ||
      entity.carriedBy !== undefined ||
      entity.heldByPlayer === true
    ) {
      continue;
    }
    minds ??= awakeMinds(world, registry);
    const { flee, wander } = def;
    const self = {
      actor: { kind: 'entity', id: entity.id },
      target: entity.id,
    } as const;
    const homes =
      def.home === undefined
        ? []
        : Object.values(world.entities).filter((e) => e.type === def.home);
    const home = nearest(entity.x, homes);
    let { x } = entity;
    let critter = critterOf(entity);

    const hiding =
      (def.hideWhen !== undefined && test(world, self, def.hideWhen)) ||
      now < critter.hiddenUntil;
    if (hiding) {
      critter = { ...critter, hidden: true, fleeing: null, tx: null };
      zones ??= zonesOf(world, registry);
      x = stopShort(zones, x, home?.x ?? x) ?? home?.x ?? x;
    } else {
      critter = { ...critter, hidden: false };
      if (critter.fleeing !== null && critter.fleeing.until <= now) {
        critter = { ...critter, fleeing: null };
      }
      if (critter.fleeing === null && startled(world, def, self, x, minds)) {
        let tx: number;
        if (flee.to === 'home' && home !== undefined) {
          tx = home.x;
        } else {
          const threat = nearest(x, minds);
          const away = threat === undefined ? draw() - 0.5 : x - threat.x;
          tx = clamp(x + (away < 0 ? -1 : 1) * flee.distance, def.bounds);
        }
        critter = {
          ...critter,
          tx: null,
          fleeing: { tx, until: now + flee.ms },
        };
      }
      let goal: { readonly tx: number; readonly speed: number };
      if (critter.fleeing !== null) {
        goal = { tx: critter.fleeing.tx, speed: flee.speed };
      } else {
        let { tx } = critter;
        const due = draw() < dtMs / wander.everyMs;
        if (tx === null || Math.abs(tx - x) <= ARRIVE_WITHIN || due) {
          const spot = (home?.x ?? x) + (draw() - 0.5) * 2 * wander.range;
          tx = clamp(spot, def.bounds);
          critter = { ...critter, tx };
        }
        goal = { tx, speed: wander.speed };
      }
      const reach = Math.min(Math.abs(goal.tx - x), (goal.speed * dtMs) / 1000);
      const nx = x + Math.sign(goal.tx - x) * reach;
      zones ??= zonesOf(world, registry);
      const short = stopShort(zones, x, nx);
      if (short !== undefined) {
        critter = { ...critter, tx: null, fleeing: null };
      }
      x = short ?? nx;
      const { fleeing } = critter;
      if (fleeing !== null && Math.abs(fleeing.tx - x) <= ARRIVE_WITHIN) {
        const hides = flee.to === 'home' && home !== undefined;
        const hideUntil = now + (flee.hideMs ?? 0);
        critter = {
          ...critter,
          fleeing: null,
          ...(hides ? { hidden: true, hiddenUntil: hideUntil } : {}),
        };
      }
    }
    // Unchecked, as motion writes bodies: the fields are the critter's own.
    const state = { ...(entity.state as object), ...critter };
    next = withEntity(next, { ...entity, x, state });
  }
  return next;
}
