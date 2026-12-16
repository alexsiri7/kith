import { mindOf, selfOf, withMind, type Self } from './brain.js';
import type { Wish } from './command.js';
import type { VerbId } from './entity.js';
import type { Bias, Mind } from './mind.js';
import type { Registry } from './registry.js';
import type { Target } from './target.js';
import { type EntityId, type World } from './world.js';

export type BiasSource = NonNullable<Bias['from']>;

/** Whether `bias` aims at `verb` on `target`: same verb, and any target or that one. */
export function aims(
  bias: Bias,
  verb: VerbId,
  target: EntityId | null | undefined,
): boolean {
  return (
    bias.verb === verb && (bias.target === undefined || bias.target === target)
  );
}

/** Whether `bias` is live at `now` and aims at `verb` on `target`. */
export function biasApplies(
  bias: Bias,
  now: number,
  verb: VerbId,
  target: EntityId | null | undefined,
): boolean {
  return bias.until > now && aims(bias, verb, target);
}

/** The first live bias steering the act under way, of source `from` when given. */
export function steeringBias(
  mind: Pick<Mind, 'act' | 'biases'>,
  now: number,
  from?: BiasSource,
): Bias | undefined {
  const { act } = mind;
  if (act === null) return undefined;
  const aimed = act.target?.kind === 'entity' ? act.target.id : undefined;
  return mind.biases.find(
    (bias) =>
      (from === undefined || bias.from === from) &&
      biasApplies(bias, now, act.verb, aimed),
  );
}

function addBiases(
  world: World,
  self: Self,
  keep: (bias: Bias) => boolean,
  added: readonly Bias[],
): World {
  const now = world.clock.simTime;
  const biases = mindOf(world, self.id).biases.filter(
    (bias) => bias.until > now && keep(bias),
  );
  return withMind(world, self, { biases: [...biases, ...added] });
}

/** A cortex intent: a time-limited bias toward `verb`, on `target` when it is an entity or zone. */
export function intend(
  world: World,
  registry: Registry,
  id: EntityId,
  verb: VerbId,
  target: Target,
): World {
  const self = selfOf(world, registry, id);
  if (self === null) return world;
  const { ms, strength } = self.def.biases.cortex;
  return addBiases(world, self, () => true, [
    {
      verb,
      ...('id' in target && { target: target.id }),
      until: world.clock.simTime + ms,
      strength,
      from: 'cortex',
    },
  ]);
}

/**
 * Another entity presses `verb` on the mind: a bias that lasts `ms`, and it
 * wakes and drops what it was doing.
 */
export function urge(
  world: World,
  registry: Registry,
  id: EntityId,
  bias: {
    readonly verb: VerbId;
    readonly target?: EntityId;
    readonly ms: number;
    readonly strength: number;
    readonly from: 'command' | 'urge';
  },
): World {
  const self = selfOf(world, registry, id);
  if (self === null || !mindOf(world, id).alive) return world;
  const now = world.clock.simTime;
  world = addBiases(world, self, () => true, [
    {
      verb: bias.verb,
      ...(bias.target !== undefined && { target: bias.target }),
      until: now + bias.ms,
      strength: bias.strength,
      from: bias.from,
    },
  ]);
  const { act } = mindOf(world, id);
  return withMind(world, self, {
    asleep: false,
    act: act && { ...act, until: now },
  });
}

/** Replaces the mind's wishes, each a bias that lasts until it is done or expires. */
export function wish(
  world: World,
  registry: Registry,
  id: EntityId,
  wishes: readonly Wish[],
): World {
  const self = selfOf(world, registry, id);
  if (self === null) return world;
  const { ms, strength } = self.def.biases.wish;
  const until = world.clock.simTime + ms;
  return addBiases(
    world,
    self,
    (bias) => bias.wish !== true,
    wishes.map((w) => ({
      verb: w.verb,
      ...(w.target !== undefined && { target: w.target }),
      until,
      strength,
      wish: true as const,
      from: 'wish' as const,
    })),
  );
}
