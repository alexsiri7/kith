import type { Bias, EntityId, Registry, World } from '@kith/engine';
import type { Why } from './blocks.js';
import {
  ageOf,
  clockLine,
  doingOf,
  kithIds,
  kithOf,
  needAdjective,
  opinionWords,
  plannerName,
  stageWord,
  type KithState,
} from './labels.js';
import type { Asked } from './notices.js';
import { kithHue } from './sprites/kith.js';

export interface Header {
  readonly name: string;
  readonly age: string;
  readonly coins: number;
}

export interface Chip {
  readonly id: EntityId;
  readonly name: string;
  readonly stage: string;
  readonly hue: number;
  readonly pressed: boolean;
}

export interface Status {
  readonly doing: string;
  readonly clock: string;
}

export function headerView(
  world: World,
  registry: Registry,
  causes: ReadonlyMap<EntityId, string>,
): Header {
  const id = world.selectedKith;
  const kith = kithOf(world, registry, id);
  return {
    name: kith?.name ?? '',
    age: ageOf(world, registry, id, id === null ? undefined : causes.get(id)),
    coins: world.player.coins,
  };
}

/** A chip for each living Kith, eggs too, once there are two to choose from. */
export function rosterView(world: World, registry: Registry): Chip[] {
  const chips = kithIds(world, registry).flatMap((id) => {
    const kith = kithOf(world, registry, id)!;
    if (!kith.alive) return [];
    return [
      {
        id,
        name: kith.name,
        stage: stageWord(kith.stage),
        hue: kithHue(world.entities[id]!),
        pressed: id === world.selectedKith,
      },
    ];
  });
  return chips.length < 2 ? [] : chips;
}

export function statusView(world: World, registry: Registry): Status {
  return {
    doing: doingOf(world, registry, world.selectedKith),
    clock: clockLine(world),
  };
}

/**
 * Why a Kith wants what it wishes for. Wishes carry no reason, so it is the
 * Kith's own: its strongest belief about the thing or the doing, else what it
 * thinks of that kind of thing.
 */
export function wishReason(
  world: World,
  registry: Registry,
  kith: KithState,
  wish: Pick<Bias, 'verb' | 'target'>,
): string {
  const target =
    wish.target === undefined ? undefined : world.entities[wish.target];
  const meaning = target && registry.types.get(target.type)?.meaning;
  const belief = kith.beliefs
    .filter((b) => b.about === meaning || b.about === wish.verb)
    .reduce<KithState['beliefs'][number] | null>(
      (best, b) => (best === null || b.strength > best.strength ? b : best),
      null,
    );
  if (belief !== null) return belief.text;
  const opinion = target && kith.opinions[target.type];
  if (opinion !== undefined) return opinionWords(opinion);
  return 'it wants to';
}

/** The live bias that steers the act under way, if any. */
function steeringBias(kith: KithState, now: number): Bias | undefined {
  const { act } = kith;
  if (act === null) return undefined;
  const aimed = act.target?.kind === 'entity' ? act.target.id : undefined;
  return kith.biases.find(
    (bias) =>
      bias.until > now &&
      bias.verb === act.verb &&
      (bias.target === undefined || bias.target === aimed),
  );
}

/**
 * The prototype's "why" line: what moves a Kith, and what it does about it.
 * A bias the player's command added reads "you asked", a wish reads its
 * reason, and any other bias is the planner's urging.
 */
export function whyLine(
  world: World,
  registry: Registry,
  id: EntityId | null,
  asked: ReadonlyMap<EntityId, Asked>,
): Why {
  const kith = kithOf(world, registry, id);
  if (kith === null || id === null) return { name: null, text: '' };
  if (kith.stage === 'egg') {
    return { name: null, text: `${kith.name} is still an egg.` };
  }
  const { name } = kith;
  if (!kith.alive) return { name: null, text: '' };
  if (kith.inZone !== null) {
    return { name, text: 'scared, soaked → trying to get out' };
  }
  if (kith.asleep) return { name, text: 'tired → sleeping' };
  const { act } = kith;
  if (act === null) return { name: null, text: '' };
  const now = world.clock.simTime;
  const level = kith.needs[act.need] ?? 0;
  const mood =
    (act.before[act.need] ?? 0) <= 0.3
      ? 'content'
      : `${level > 0.75 ? 'very ' : ''}${needAdjective(act.need)}`;
  const said = doingOf(world, registry, id);
  const doing = said.charAt(0).toLowerCase() + said.slice(1);
  const bias = steeringBias(kith, now);
  if (bias === undefined) return { name, text: `${mood} → ${doing}` };
  if (bias.wish === true) {
    const feel = kith.genome.curiosity > 0.5 ? 'curious' : 'happy';
    const reason = wishReason(world, registry, kith, bias);
    return { name, text: `content, ${feel} → ${doing} “${reason}”` };
  }
  const command = asked.get(id);
  if (
    command !== undefined &&
    command.until > now &&
    command.verb === act.verb
  ) {
    return { name, text: `${mood}, you asked → ${doing}` };
  }
  return {
    name,
    text: `${plannerName(world, registry)} said so → ${doing}`,
  };
}
