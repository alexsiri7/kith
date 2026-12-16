import type { AuraDef } from './aura.js';
import { aurasReaching } from './aura.js';
import { entityOf, mindOf, withMind, HOUR_MS, type Self } from './brain.js';
import { clamp } from './clamp.js';
import { putDown } from './entity-state.js';
import type { NeedId } from './entity.js';
import type { GameEvent } from './event.js';
import type { Levels, Mind, MindDef, NeedDrift } from './mind.js';
import type { Presence } from './step.js';
import { weatherAt, type Weather } from './weather.js';
import type { World } from './world.js';

export function addLevels(needs: Levels, deltas: Levels, times = 1): Levels {
  const next = { ...needs };
  for (const [need, delta] of Object.entries(deltas)) {
    const level = next[need];
    if (level !== undefined) next[need] = clamp(level + delta * times);
  }
  return next;
}

/** What the weather draws `need` toward, at `trait` scale. */
function exposureOf(
  exposure: NonNullable<NeedDrift['exposure']>,
  weather: Weather,
  auras: readonly AuraDef[],
  need: NeedId,
  trait: number,
): number {
  let exposed =
    clamp((exposure.below - weather.temp) / exposure.range) +
    (weather.rain ? exposure.rain : 0) +
    (weather.storm ? exposure.storm : 0);
  for (const aura of auras) exposed *= aura.exposure?.[need] ?? 1;
  return clamp(exposed * trait);
}

/** `need`'s level after `hours` of drift, scaled by genome, stage and auras. */
function driftOne(
  need: NeedId,
  d: NeedDrift,
  level: number,
  mind: Mind,
  presence: Presence,
  me: { readonly x: number },
  auras: readonly AuraDef[],
  weather: Weather,
  hours: number,
): number {
  const trait =
    d.genome === undefined
      ? 1
      : d.genome.base + d.genome.per * mind.genome[d.genome.trait];
  let sped = 1;
  for (const aura of auras) sped *= aura.drift?.[need] ?? 1;
  let rate: number;
  if (d.watched !== undefined && presence.watching) {
    const near =
      presence.handX !== null &&
      Math.abs(presence.handX - me.x) < d.watched.within;
    rate = near ? d.watched.nearHand : d.watched.far;
  } else {
    rate =
      (mind.asleep ? d.asleep : d.awake) *
      trait *
      (d.stage?.[mind.stage] ?? 1) *
      sped;
  }
  if (!mind.asleep) {
    for (const aura of auras) rate += aura.relief?.[need] ?? 0;
  }
  let next = level + rate * hours;
  if (d.exposure !== undefined) {
    const exposed = exposureOf(d.exposure, weather, auras, need, trait);
    next += (exposed - next) * Math.min(1, d.exposure.perHour * sped * hours);
  }
  return clamp(next);
}

/** Each need's level after `hours`, drifting with time, the weather and auras. */
function driftNeeds(
  def: MindDef,
  mind: Mind,
  presence: Presence,
  me: { readonly x: number },
  auras: readonly AuraDef[],
  weather: Weather,
  hours: number,
): Record<NeedId, number> {
  const needs: Record<string, number> = { ...mind.needs };
  for (const [need, d] of Object.entries(def.needs)) {
    const level = needs[need];
    if (level === undefined) continue;
    needs[need] = driftOne(
      need,
      d,
      level,
      mind,
      presence,
      me,
      auras,
      weather,
      hours,
    );
  }
  return needs;
}

/** Health after `hours`, lost to the worst need harming it unless it heals. */
function updateHealth(
  def: MindDef,
  mind: Mind,
  needs: Levels,
  hours: number,
): {
  readonly health: number;
  readonly harms: readonly { readonly need: NeedId }[];
} {
  const { harm, heal } = def.health;
  const harms = harm
    .filter((h) => (needs[h.need] ?? 0) > h.above)
    .sort((a, b) => b.perHour - a.perHour);
  const healed = Object.entries(heal.below).every(
    ([need, level]) => (needs[need] ?? 0) < level,
  );
  const loss = harms.reduce((total, h) => total + h.perHour, 0);
  const health = clamp(
    mind.health + ((healed ? heal.perHour : 0) - loss) * hours,
  );
  return { health, harms };
}

/**
 * Needs and health drift with time and the weather, as auras that reach the
 * mind scale and relieve them; health running out kills.
 */
export function drift(
  world: World,
  self: Self,
  presence: Presence,
  dtMs: number,
  events: GameEvent[],
): World {
  const { def } = self;
  const mind = mindOf(world, self.id);
  const me = entityOf(world, self.id);
  const hours = dtMs / HOUR_MS;
  const auras = aurasReaching(world, self.registry, self.id).map(
    (reaching) => reaching.aura,
  );
  const weather = weatherAt(world.seed, world.clock.simTime);
  const needs = driftNeeds(def, mind, presence, me, auras, weather, hours);
  const { health, harms } = updateHealth(def, mind, needs, hours);
  if (health > 0) return withMind(world, self, { needs, health });
  events.push({
    type: 'died',
    actor: self.id,
    cause: harms[0]?.need ?? 'health',
  });
  world = putDown(world, self.id);
  return withMind(world, self, { needs, health, alive: false, act: null });
}
