import { mindOf, selfOf, withMind, type Self } from './brain.js';
import type { Wish } from './command.js';
import type { VerbId } from './entity.js';
import type { Bias } from './mind.js';
import type { Registry } from './registry.js';
import type { Target } from './target.js';
import { type EntityId, type World } from './world.js';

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
    })),
  );
}
