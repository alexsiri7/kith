import type { AwaySummary } from '@kith/content';
import {
  lexiconOf,
  shopCatalogue,
  simToRealMs,
  wordFor,
  type EntityId,
  type Registry,
  type World,
} from '@kith/engine';
import type { Action } from './blocks.js';
import {
  causeWord,
  daysText,
  kithIds,
  kithOf,
  nounOf,
  realSpan,
} from './labels.js';

/** The prototype's suggested names for an egg. */
const NAMES = [
  'Pip',
  'Moss',
  'Tansy',
  'Bram',
  'Wren',
  'Nib',
  'Olly',
  'Fen',
  'Juniper',
  'Quill',
] as const;

export function suggestName(random: () => number): string {
  return NAMES[Math.floor(random() * NAMES.length)]!;
}

/** Two different names to suggest for the first two eggs. */
export function suggestNames(random: () => number): [string, string] {
  const first = suggestName(random);
  let second = suggestName(random);
  while (second === first) second = suggestName(random);
  return [first, second];
}

/** The intro's two egg names: what the player typed, else the suggestion; never the same twice. */
export function eggNames(
  typed: readonly [string, string],
  suggested: readonly [string, string],
): [string, string] {
  const first = typed[0].trim() || suggested[0];
  const second = typed[1].trim() || suggested[1];
  return [first, second === first ? `${second} II` : second];
}

export interface NameView {
  readonly title: string;
  readonly text: string;
  readonly placeholder: string;
}

export function eggNameView(
  world: World,
  registry: Registry,
  id: EntityId,
  random: () => number,
): NameView {
  const egg = kithOf(world, registry, id);
  const parents = egg?.parents ?? [];
  const hatchIn = simToRealMs(
    world.clock,
    (egg?.hatchAt ?? world.clock.simTime) - world.clock.simTime,
  );
  return {
    title: 'A new egg!',
    text:
      parents.length > 0
        ? `${parents.map((p) => nounOf(world, p)).join(' and ')} made an egg together. It will hatch in about ${realSpan(hatchIn)}.`
        : 'A new egg for the garden.',
    placeholder: egg?.name || suggestName(random),
  };
}

export function renameView(
  world: World,
  registry: Registry,
  id: EntityId,
): NameView {
  const name = kithOf(world, registry, id)?.name ?? '';
  return { title: `Rename ${name}`, text: '', placeholder: name };
}

export interface MemorialView {
  readonly title: string;
  readonly cause: string;
  readonly moments: readonly string[];
  readonly button: string;
  /** What answering does; null only closes it. */
  readonly action: Action | null;
}

/**
 * The death memorial: how it died and the moments it shared. With others
 * left it goes back to them; without, it offers a new egg of its kind.
 */
export function memorialView(
  world: World,
  registry: Registry,
  id: EntityId,
  cause: string,
): MemorialView {
  const dead = kithOf(world, registry, id);
  const name = dead?.name || id;
  const now = world.clock.simTime;
  const aged = daysText(now - (dead?.born ?? now));
  const others = kithIds(world, registry).filter(
    (other) => other !== id && kithOf(world, registry, other)!.alive,
  );
  const base = {
    title: `${name} has died`,
    cause: `${name} died of ${causeWord(cause)}, aged ${aged}.`,
    moments: world.moments.filter((m) => m.kith === id).map((m) => m.text),
  };
  if (others.length > 0) {
    const selected = kithOf(world, registry, world.selectedKith);
    const next =
      others.find((o) => kithOf(world, registry, o)!.stage !== 'egg') ??
      others[0]!;
    return {
      ...base,
      button: 'Go back to the others',
      action: selected?.alive === true ? null : { kind: 'select', kith: next },
    };
  }
  const type = world.entities[id]?.type;
  const egg = shopCatalogue(registry).find((item) => item.type === type);
  return egg === undefined
    ? { ...base, button: 'Close', action: null }
    : {
        ...base,
        button: 'Place a new egg',
        action: { kind: 'adopt', sku: egg.sku },
      };
}

export interface HomecomingView {
  readonly title: string;
  readonly lines: readonly string[];
  readonly button: string;
}

export function homecomingView(
  world: World,
  registry: Registry,
  summary: AwaySummary,
): HomecomingView {
  const { hours } = summary;
  const kith = kithOf(world, registry, world.selectedKith);
  return {
    title: `You were away ${hours < 1 ? `${Math.round(hours * 60)} minutes` : `${hours.toFixed(1)} hours`}`,
    lines: summary.lines,
    button:
      kith === null || !kith.alive
        ? 'Back to the garden'
        : kith.stage === 'egg'
          ? 'Back to the egg'
          : `Go to ${kith.name}`,
  };
}

/** What a Kith that knows a word for you says when you come back. */
export function greeting(
  world: World,
  registry: Registry,
  id: EntityId | null,
): string | null {
  const kith = kithOf(world, registry, id);
  const entity = id === null ? undefined : world.entities[id];
  const language = entity && registry.types.get(entity.type)?.language;
  if (kith === null || id === null || language === undefined) return null;
  if (!kith.alive || kith.stage === 'egg' || kith.asleep) return null;
  const word = wordFor(lexiconOf(world, registry, id), 'you', language);
  return word === null ? null : `${word}!`;
}
