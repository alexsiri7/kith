import { entityOf, mindOf, selfOf, withMind, type Self } from './brain.js';
import { clamp } from './clamp.js';
import { anyAbove, putDown } from './entity-state.js';
import type { TypeId, VerbId } from './entity.js';
import type { GameEvent } from './event.js';
import { addLevels } from './needs.js';
import type { Act, Levels, Mind, MindDef, ValueCategory } from './mind.js';
import type { Registry } from './registry.js';
import type { StepResult } from './step.js';
import { type EntityId, type World } from './world.js';
import { zonesOf } from './zone.js';

/** What doing `verb` to `category` is worth to `need`, learned or instinctive. */
export function valueOf(
  mind: Mind,
  def: MindDef,
  need: string,
  verb: VerbId,
  category: ValueCategory,
): number {
  return (
    mind.values[need]?.[verb]?.[category] ??
    def.instincts[need]?.[verb]?.[category] ??
    0
  );
}

/**
 * Moves `delta` along `value[need][verb][category]` and emits
 * `learnedSkill` or `unlearnedSkill` when it crosses a skill threshold.
 */
function learn(
  mind: Mind,
  self: Self,
  need: string,
  verb: VerbId,
  category: ValueCategory,
  delta: number,
  events: GameEvent[],
): Mind {
  const { learning } = self.def;
  const [lo, hi] = learning.values;
  const before = valueOf(mind, self.def, need, verb, category);
  const after = clamp(before + delta, lo, hi);
  const values = {
    ...mind.values,
    [need]: {
      ...mind.values[need],
      [verb]: { ...mind.values[need]?.[verb], [category]: after },
    },
  };
  const skill = `${need}:${verb}:${category}`;
  const known = mind.skills.includes(skill);
  let { skills } = mind;
  if (after >= learning.skill.learned && !known) {
    skills = [...skills, skill];
    events.push({ type: 'learnedSkill', actor: self.id, skill });
  } else if (after < learning.skill.unlearned && known) {
    skills = skills.filter((s) => s !== skill);
    events.push({ type: 'unlearnedSkill', actor: self.id, skill });
  }
  return { ...mind, values, skills };
}

export function changeOpinion(
  world: World,
  self: Self,
  type: TypeId,
  delta: number,
): World {
  const mind = mindOf(world, self.id);
  const opinion = clamp((mind.opinions[type] ?? 0) + delta, -1, 1);
  return withMind(world, self, {
    opinions: { ...mind.opinions, [type]: opinion },
  });
}

/** Another entity changes what the mind thinks of `type`. */
export function adjustOpinion(
  world: World,
  registry: Registry,
  id: EntityId,
  type: TypeId,
  delta: number,
): World {
  const self = selfOf(world, registry, id);
  return self === null ? world : changeOpinion(world, self, type, delta);
}

/**
 * Ends the current act and learns from it: each need that mattered when it
 * began moves the act's value by how much the act relieved it.
 */
export function finish(world: World, self: Self, events: GameEvent[]): World {
  const { act } = mindOf(world, self.id);
  if (act === null) return world;
  world = putDown(world, self.id);
  let mind = mindOf(world, self.id);
  const { learning } = self.def;
  const rate = learning.rate * mind.genome.learnRate;
  const [lo, hi] = learning.range;
  for (const [need, before] of Object.entries(act.before)) {
    if (before < learning.minNeed) continue;
    const relief = (before - (mind.needs[need] ?? before)) * learning.gain;
    mind = learn(
      mind,
      self,
      need,
      act.verb,
      act.category,
      rate * clamp(relief, lo, hi) * before,
      events,
    );
  }
  return withMind(world, self, {
    values: mind.values,
    skills: mind.skills,
    act: null,
    last: {
      verb: act.verb,
      type: act.type,
      category: act.category,
      need: act.need,
      end: world.clock.simTime,
    },
  });
}

type Feedback = MindDef['feedback'];

/** The tickle reward: relieves comfort needs, and more while one runs high. */
function tickled(
  fb: Feedback,
  mind: Mind,
): { needs: Levels; act: Act | null; opinions: Record<TypeId, number> } {
  let needs = addLevels(mind.needs, fb.tickle.needs);
  if (anyAbove(mind.needs, fb.tickle.comfort.when)) {
    needs = addLevels(needs, fb.tickle.comfort.needs);
  }
  return { needs, act: mind.act, opinions: { ...mind.opinions } };
}

/**
 * The scold penalty: ends the act it was aimed at and lowers the mind's
 * opinion of it, and of a hazard zone it stands near.
 */
function scolded(
  world: World,
  registry: Registry,
  id: EntityId,
  fb: Feedback,
  mind: Mind,
): { needs: Levels; act: Act | null; opinions: Record<TypeId, number> } {
  const needs = addLevels(mind.needs, fb.scold.needs);
  let act = mind.act;
  const opinions: Record<TypeId, number> = { ...mind.opinions };
  const think = (type: TypeId, delta: number) => {
    opinions[type] = clamp((opinions[type] ?? 0) + delta, -1, 1);
  };
  if (act !== null && act.type !== null && act.target?.kind === 'entity') {
    think(act.type, fb.scold.opinion);
    act = { ...act, done: true };
  }
  const x = entityOf(world, id).x;
  if (mind.inZone === null) {
    for (const zone of zonesOf(world, registry)) {
      const edge = Math.min(Math.abs(x - zone.lo), Math.abs(x - zone.hi));
      if (edge < fb.scold.zone.within) {
        think(zone.type, fb.scold.zone.opinion * mind.genome.learnRate);
      }
    }
  }
  return { needs, act, opinions };
}

/** Learns from the act the feedback is aimed at, the current one or a recent one. */
function rewardedMind(
  mind: Mind,
  self: Self,
  fb: Feedback,
  kind: 'tickle' | 'scold',
  now: number,
  events: GameEvent[],
): Mind {
  const aimed =
    mind.act !== null && !mind.act.done
      ? mind.act
      : mind.last !== null && now - mind.last.end < fb.windowMs
        ? mind.last
        : null;
  if (aimed === null) return mind;
  const reward = kind === 'tickle' ? fb.tickle.reward : fb.scold.reward;
  return learn(
    mind,
    self,
    aimed.need,
    aimed.verb,
    aimed.category,
    reward * fb.rate * mind.genome.learnRate,
    events,
  );
}

/**
 * The player's tickle or scold: feedback on the current act, or the one that
 * just ended, plus its effect on needs. A scold also lowers the mind's
 * opinion of what it was going after, and of a hazard zone it stands near.
 */
export function feedback(
  world: World,
  registry: Registry,
  id: EntityId,
  kind: 'tickle' | 'scold',
): StepResult {
  const self = selfOf(world, registry, id);
  if (self === null) return { world, events: [] };
  const before = mindOf(world, id);
  if (!before.alive || before.stage === 'egg') return { world, events: [] };
  const { feedback: fb } = self.def;
  const now = world.clock.simTime;
  const events: GameEvent[] = [];
  const mind = rewardedMind(before, self, fb, kind, now, events);
  const { needs, act, opinions } =
    kind === 'tickle'
      ? tickled(fb, mind)
      : scolded(world, registry, id, fb, mind);
  return {
    world: withMind(world, self, {
      values: mind.values,
      skills: mind.skills,
      needs,
      act,
      opinions,
    }),
    events,
  };
}
