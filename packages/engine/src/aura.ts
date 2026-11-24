import {
  conditionProblems,
  type EffectContext,
  type KnownContent,
  type Predicate,
} from './affordance.js';
import type { TypeId } from './entity.js';
import { test } from './interact.js';
import type { Levels } from './mind.js';
import type { Registry } from './registry.js';
import type { EntityId, World } from './world.js';

/** How an entity affects the needs of minds near it, without anyone acting. */
export interface AuraDef {
  /** Reaches minds within this many px; a carried entity is where its carrier is. */
  readonly within: number;
  /** On only while this holds, tested on the entity itself. */
  readonly when?: Predicate;
  /**
   * Scales each need's `awake` and `asleep` drift, as `genome` and `stage`
   * do, and how fast it follows the weather's exposure; the rates while the
   * player watches are left alone.
   */
  readonly drift?: Levels;
  /** Scales what the weather exposes each need to, as a roof does. */
  readonly exposure?: Levels;
  /** Added per game hour to each need of awake minds in reach. */
  readonly relief?: Levels;
}

/** Checks an aura, phrased to follow `type "<id>" `. */
export function auraProblems(
  aura: AuraDef,
  defaults: Readonly<Record<string, unknown>>,
  known: KnownContent,
): string[] {
  const problems: string[] = [];
  if (!(aura.within >= 0)) problems.push('aura reaches a negative distance');
  const needs = [
    ...Object.keys(aura.drift ?? {}),
    ...Object.keys(aura.exposure ?? {}),
    ...Object.keys(aura.relief ?? {}),
  ];
  for (const need of new Set(needs)) {
    if (!known.needs.has(need)) {
      problems.push(`aura changes unknown need "${need}"`);
    }
  }
  if (!Object.values(aura.drift ?? {}).every((factor) => factor >= 0)) {
    problems.push('aura scales a drift by a negative factor');
  }
  if (!Object.values(aura.exposure ?? {}).every((factor) => factor >= 0)) {
    problems.push('aura scales an exposure by a negative factor');
  }
  const when = aura.when === undefined ? [] : [aura.when];
  for (const problem of conditionProblems(when, [], defaults, known)) {
    problems.push(`aura ${problem}`);
  }
  return problems;
}

export interface Reaching {
  readonly id: EntityId;
  readonly type: TypeId;
  readonly aura: AuraDef;
}

/**
 * The auras that reach the mind `id` now, one per type however many of its
 * entities are near. Nothing the player holds reaches anyone.
 */
export function aurasReaching(
  world: World,
  registry: Registry,
  id: EntityId,
): Reaching[] {
  const me = world.entities[id];
  if (me === undefined) return [];
  const reaching = new Map<TypeId, Reaching>();
  for (const other of Object.values(world.entities)) {
    const aura = registry.types.get(other.type)?.aura;
    if (
      aura === undefined ||
      other.id === id ||
      other.heldByPlayer === true ||
      reaching.has(other.type)
    ) {
      continue;
    }
    const carrier =
      other.carriedBy === undefined
        ? undefined
        : world.entities[other.carriedBy];
    const x = (carrier ?? other).x;
    if (Math.abs(x - me.x) > aura.within) continue;
    const self: EffectContext = {
      actor: { kind: 'entity', id: other.id },
      target: other.id,
    };
    if (aura.when !== undefined && !test(world, self, aura.when)) {
      continue;
    }
    reaching.set(other.type, { id: other.id, type: other.type, aura });
  }
  return [...reaching.values()];
}
