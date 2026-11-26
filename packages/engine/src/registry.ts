import {
  affordanceProblems,
  effectListProblems,
  type CustomEffect,
  type KnownContent,
} from './affordance.js';
import { auraProblems } from './aura.js';
import { critterProblems } from './critter.js';
import { economyProblems, type EconomyDef } from './economy.js';
import {
  formatIssues,
  type EntityType,
  type MeaningId,
  type NeedId,
  type TypeId,
  type VerbId,
} from './entity.js';
import { languageProblems } from './language.js';
import { lifecycleProblems } from './lifecycle.js';
import { mindProblems } from './mind.js';
import { motionProblems } from './motion.js';
import { plannerProblems } from './planner.js';
import { shopProblems } from './shop.js';
import { socialProblems } from './social.js';

export interface ContentDefinitions {
  readonly types: readonly EntityType[];
  readonly needs: readonly NeedId[];
  readonly meanings: readonly MeaningId[];
  readonly verbs: readonly VerbId[];
  readonly customEffects?: Readonly<Record<string, CustomEffect>>;
  /** What the player earns; without it, nothing. */
  readonly economy?: EconomyDef;
}

export interface Registry {
  readonly types: ReadonlyMap<TypeId, EntityType>;
  readonly meanings: ReadonlySet<MeaningId>;
  readonly verbs: ReadonlySet<VerbId>;
  readonly customEffects: ReadonlyMap<string, CustomEffect>;
  readonly economy?: EconomyDef;
}

function uniqueSet<T>(
  values: readonly T[],
  what: string,
  problems: string[],
): Set<T> {
  const set = new Set<T>();
  for (const value of values) {
    if (set.has(value)) problems.push(`duplicate ${what} "${String(value)}"`);
    set.add(value);
  }
  return set;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function typeProblems(type: EntityType, known: KnownContent): string[] {
  const problems: string[] = [];
  if (type.meaning !== undefined && !known.meanings.has(type.meaning)) {
    problems.push(`type "${type.id}" has unknown meaning "${type.meaning}"`);
  }
  const defaults = type.state.safeParse({});
  if (!defaults.success) {
    for (const issue of formatIssues(defaults.error)) {
      problems.push(`type "${type.id}" state needs defaults: ${issue}`);
    }
    return problems;
  }
  const state = isRecord(defaults.data) ? defaults.data : {};
  for (const problem of affordanceProblems(type.affordances, state, known)) {
    problems.push(`type "${type.id}" ${problem}`);
  }
  const { zone, mind, language, social, lifecycle, planner } = type;
  const field = zone?.passableWhen;
  if (field !== undefined && typeof state[field] !== 'boolean') {
    problems.push(
      `type "${type.id}" zone is passable when "${field}", which is not a boolean state field`,
    );
  }
  if (zone !== undefined) {
    const effects = [...zone.fallIn.effects, ...(zone.fallIn.continuous ?? [])];
    if (!(zone.fallIn.ms >= 0)) {
      problems.push(
        `type "${type.id}" zone holds for invalid ${zone.fallIn.ms} ms`,
      );
    }
    for (const problem of effectListProblems(effects, state, known)) {
      problems.push(`type "${type.id}" zone fall-in ${problem}`);
    }
    const { current } = zone;
    if (current !== undefined && !(current.speed >= 0 && current.bank >= 0)) {
      problems.push(
        `type "${type.id}" zone current has a negative or invalid speed or bank`,
      );
    }
  }
  if (type.body.motion !== undefined) {
    for (const problem of motionProblems(type.body.motion, state)) {
      problems.push(`type "${type.id}" ${problem}`);
    }
  }
  const { byHand } = type.body;
  if (byHand !== undefined) {
    if (typeof state[byHand.field] !== 'number') {
      problems.push(
        `type "${type.id}" body marks a hand placement in "${byHand.field}", which is not a number state field`,
      );
    }
    if (!(byHand.ms >= 0)) {
      problems.push(
        `type "${type.id}" body marks a hand placement for invalid ${byHand.ms} ms`,
      );
    }
  }
  if (type.aura !== undefined) {
    for (const problem of auraProblems(type.aura, state, known)) {
      problems.push(`type "${type.id}" ${problem}`);
    }
  }
  if (type.critter !== undefined) {
    if (mind !== undefined) {
      problems.push(`type "${type.id}" critter and mind would both move it`);
    }
    for (const problem of critterProblems(type.critter, state, known)) {
      problems.push(`type "${type.id}" ${problem}`);
    }
  }
  if (lifecycle !== undefined) {
    for (const problem of lifecycleProblems(lifecycle, state, known)) {
      problems.push(`type "${type.id}" ${problem}`);
    }
  }
  if (mind !== undefined) {
    for (const problem of mindProblems(mind, defaults.data, known)) {
      problems.push(`type "${type.id}" ${problem}`);
    }
  }
  if (language !== undefined) {
    if (mind === undefined) {
      problems.push(`type "${type.id}" language needs a mind`);
    }
    for (const problem of languageProblems(language, defaults.data, known)) {
      problems.push(`type "${type.id}" ${problem}`);
    }
  }
  if (social !== undefined) {
    if (mind === undefined || language === undefined) {
      problems.push(`type "${type.id}" social needs a mind and language`);
    }
    for (const problem of socialProblems(social, type, defaults.data, known)) {
      problems.push(`type "${type.id}" ${problem}`);
    }
  }
  if (planner !== undefined) {
    for (const problem of plannerProblems(planner, defaults.data, known)) {
      problems.push(`type "${type.id}" ${problem}`);
    }
  }
  for (const problem of shopProblems(type, state, known)) {
    problems.push(`type "${type.id}" ${problem}`);
  }
  return problems;
}

/** Validates content definitions, throwing one error that lists every problem. */
export function createRegistry(defs: ContentDefinitions): Registry {
  const problems: string[] = [];
  const needs = uniqueSet(defs.needs, 'need', problems);
  const meanings = uniqueSet(defs.meanings, 'meaning', problems);
  const verbs = uniqueSet(defs.verbs, 'verb', problems);
  const types = uniqueSet(
    defs.types.map((type) => type.id),
    'type id',
    problems,
  );
  uniqueSet(
    defs.types.flatMap((type) => type.shop ?? []).map((item) => item.sku),
    'shop sku',
    problems,
  );
  const customEffects = new Map(Object.entries(defs.customEffects ?? {}));
  const known: KnownContent = {
    types,
    needs,
    meanings,
    verbs,
    customEffects: new Set(customEffects.keys()),
  };
  for (const type of defs.types) {
    problems.push(...typeProblems(type, known));
  }
  if (defs.economy !== undefined) {
    problems.push(...economyProblems(defs.economy));
  }
  if (problems.length > 0) {
    throw new Error(
      `Invalid content:\n${problems.map((p) => `- ${p}`).join('\n')}`,
    );
  }
  return {
    types: new Map(defs.types.map((type) => [type.id, type])),
    meanings,
    verbs,
    customEffects,
    ...(defs.economy === undefined ? {} : { economy: defs.economy }),
  };
}
