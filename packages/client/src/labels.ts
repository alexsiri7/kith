import {
  gameTimeParts,
  GAME_DAY_MS,
  nameOf,
  simToRealMs,
  weatherAt,
  type EntityId,
  type Language,
  type Mind,
  type Registry,
  type Social,
  type World,
} from '@kith/engine';

/** What the chrome reads of a Kith: its mind, words and ties, all typed fields. */
export type KithState = Mind & Language & Social & { readonly name: string };

const NEED_LABEL: Readonly<Record<string, string>> = {
  hunger: 'Hunger',
  cold: 'Cold',
  tired: 'Tired',
  bored: 'Bored',
  lonely: 'Lonely',
  fear: 'Scared',
};

const NEED_ADJECTIVE: Readonly<Record<string, string>> = {
  hunger: 'hungry',
  cold: 'cold',
  tired: 'tired',
  bored: 'bored',
  lonely: 'lonely',
  fear: 'scared',
};

const CAUSE_WORD: Readonly<Record<string, string>> = {
  hunger: 'hunger',
  cold: 'cold',
  tired: 'exhaustion',
  bored: 'boredom',
  lonely: 'loneliness',
  fear: 'fright',
  health: 'ill health',
};

const STAGE_WORD: Readonly<Record<string, string>> = {
  egg: 'egg',
  baby: 'baby',
  child: 'child',
  adult: 'adult',
  elder: 'elder',
  dead: '†',
};

const VERB_LABEL: Readonly<Record<string, string>> = {
  eat: 'Eat',
  poke: 'Poke',
  chase: 'Chase',
  play: 'Play with',
  kick: 'Kick',
  hug: 'Hug',
  use: 'Use',
  'rest-in': 'Rest in',
  climb: 'Climb',
  fetch: 'Fetch',
  spin: 'Spin',
  shake: 'Shake',
  nest: 'Nest in',
  social: 'Go to',
  idle: 'Sit still',
  wander: 'Wander',
  sleep: 'Sleep here',
  approach: 'Come to you',
};

/** What each type is called in a sentence; others fall back to their id. */
const TYPE_NOUN: Readonly<Record<string, string>> = {
  ball: 'the ball',
  doll: 'its doll',
  top: 'the spinning top',
  cake: 'the seed cake',
  berry: 'a berry',
  honey: 'the honey',
  'mushroom-brown': 'a brown mushroom',
  'mushroom-red': 'a red mushroom',
  carrot: 'a carrot',
  'berry-bush': 'the berry bush',
  beehive: 'the beehive',
  cactus: 'the cactus',
  river: 'the river',
  lever: 'the lever',
  'word-board': 'the word board',
  'food-machine': 'the food machine',
  'music-box': 'the music box',
  shelter: 'the shelter',
  tree: 'the tree',
  flowers: 'the flowers',
  squirrel: 'the squirrel',
  butterfly: 'a butterfly',
  shade: 'the shade',
};

/** What the prototype's Doing line said for a verb, by what it is aimed at. */
const DOING: Readonly<Record<string, (noun: string) => string>> = {
  eat: (noun) => `Going for ${noun}`,
  poke: (noun) => `Poking ${noun}`,
  chase: (noun) => `Chasing ${noun}`,
  play: (noun) => `Playing with ${noun}`,
  kick: (noun) => `Kicking ${noun}`,
  hug: (noun) => `Hugging ${noun}`,
  use: (noun) => `Off to ${noun}`,
  'rest-in': (noun) => `Heading to ${noun}`,
  climb: (noun) => `Climbing ${noun}`,
  fetch: (noun) => `Fetching ${noun}`,
  spin: (noun) => `Spinning ${noun}`,
  shake: (noun) => `Shaking ${noun}`,
  nest: (noun) => `Nesting in ${noun}`,
  social: (noun) => `Going to ${noun}`,
  approach: () => 'Coming to you',
  wander: () => 'Wandering',
  idle: () => 'Looking around',
  sleep: () => 'Dozing off',
};

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export const needLabel = (need: string) => NEED_LABEL[need] ?? capital(need);
export const needAdjective = (need: string) => NEED_ADJECTIVE[need] ?? need;
export const causeWord = (cause: string) => CAUSE_WORD[cause] ?? cause;
export const stageWord = (stage: string) => STAGE_WORD[stage] ?? stage;
export const verbLabel = (verb: string) => VERB_LABEL[verb] ?? capital(verb);

/** What a habit is done to, by the category it learned it on. */
const CATEGORY_WORD: Readonly<Record<string, string>> = {
  self: '',
  player: ' you',
  kith: ' a friend',
  robot: ' the robot',
  food: ' food',
  toy: ' a toy',
  structure: ' a shelter',
  gadget: ' a gadget',
  plant: ' a plant',
  critter: ' a critter',
  hazard: ' a hazard',
  terrain: ' the ground',
  sky: ' the sky',
};

/** A skill, "need:verb:category" as the brain names it, in words. */
export function habitText(skill: string): string {
  const [need = '', verb = '', category = ''] = skill.split(':');
  const what = CATEGORY_WORD[category] ?? ` ${category}`;
  return `when ${needAdjective(need)} → ${verbLabel(verb).toLowerCase()}${what}`;
}

/** What a type is called in a sentence. */
export const typeNoun = (type: string) =>
  TYPE_NOUN[type] ?? `the ${type.replaceAll('-', ' ')}`;

/** A Kith's state, or null when `id` is no Kith. */
export function kithOf(
  world: World,
  registry: Registry,
  id: EntityId | null,
): KithState | null {
  const entity = id === null ? undefined : world.entities[id];
  if (entity === undefined) return null;
  if (registry.types.get(entity.type)?.category !== 'kith') return null;
  return entity.state as KithState;
}

/** The Kith in the world, in the order it holds them. */
export function kithIds(world: World, registry: Registry): EntityId[] {
  return Object.values(world.entities)
    .filter((e) => registry.types.get(e.type)?.category === 'kith')
    .map((e) => e.id);
}

/** The name of whoever has one, else what its type is called. */
export function nounOf(
  world: World,
  target: EntityId | 'player' | null,
): string {
  if (target === null) return 'something';
  if (target === 'player') return 'you';
  const entity = world.entities[target];
  if (entity === undefined) return 'something';
  return nameOf(entity.state) || typeNoun(entity.type);
}

/** The first entity whose type looks after the others, as Tock does. */
export function plannerName(world: World, registry: Registry): string {
  const planner = Object.values(world.entities).find(
    (e) => registry.types.get(e.type)?.planner !== undefined,
  );
  return planner === undefined ? 'Tock' : nameOf(planner.state) || 'Tock';
}

/** What a Kith is up to, as the status line says it. */
export function doingOf(
  world: World,
  registry: Registry,
  id: EntityId | null,
): string {
  const kith = kithOf(world, registry, id);
  if (kith === null || kith.stage === 'egg' || !kith.alive) return '';
  if (kith.inZone !== null) {
    return `Struggling in ${nounOf(world, kith.inZone.zone)}!`;
  }
  if (kith.asleep) return 'Asleep';
  const { act } = kith;
  if (act === null) return 'Looking around';
  const target =
    act.target === null
      ? null
      : act.target.kind === 'player'
        ? 'player'
        : act.target.id;
  const noun = nounOf(world, target);
  const doing = DOING[act.verb];
  return doing === undefined ? capital(`${act.verb} ${noun}`) : doing(noun);
}

const HOUR_MS = 3_600_000;

/** A span of real time, as the chrome says it. */
export function realSpan(realMs: number): string {
  const seconds = Math.max(0, Math.ceil(realMs / 1000));
  if (seconds < 120) return `${seconds}s`;
  if (realMs < HOUR_MS) return `${Math.round(realMs / 60_000)} minutes`;
  return `${(realMs / HOUR_MS).toFixed(1)} hours`;
}

/** Game days, as the chrome says an age. */
export function daysText(simMs: number): string {
  const days = simMs / GAME_DAY_MS;
  return days < 1
    ? `${Math.floor(days * 24)} hours`
    : `${days.toFixed(1)} days`;
}

/** A Kith's stage and age, or how soon its egg hatches, or what it died of. */
export function ageOf(
  world: World,
  registry: Registry,
  id: EntityId | null,
  cause?: string,
): string {
  const kith = kithOf(world, registry, id);
  if (kith === null) return '';
  const now = world.clock.simTime;
  if (!kith.alive) {
    return cause === undefined ? 'Died' : `Died of ${causeWord(cause)}`;
  }
  if (kith.stage === 'egg') {
    const left = simToRealMs(world.clock, (kith.hatchAt ?? now) - now);
    return `Egg, hatching in ${realSpan(left)}`;
  }
  return `${capital(kith.stage)}, ${daysText(now - (kith.born ?? now))} old`;
}

const twoDigits = (n: number) => String(n).padStart(2, '0');

/** When in the garden a moment was: "Day 3, 08:05". */
export function whenText(simTime: number): string {
  const { day, hour, minute } = gameTimeParts(simTime);
  return `Day ${day + 1}, ${twoDigits(hour)}:${twoDigits(minute)}`;
}

/** The garden clock and the weather: "Day 1, 08:00, 12°C, rain". */
export function clockLine(world: World): string {
  const { simTime } = world.clock;
  const w = weatherAt(world.seed, simTime);
  const sky = w.storm ? ', storm' : w.snow ? ', snow' : w.rain ? ', rain' : '';
  return `${whenText(simTime)}, ${w.temp.toFixed(0)}°C${sky}`;
}

/** What the prototype said a Kith thinks of a kind of thing. */
export function opinionWords(v: number): string {
  if (v < -0.35) return 'avoids it';
  if (v < -0.1) return 'a bit wary';
  if (v > 0.35) return 'loves it';
  if (v > 0.1) return 'likes it';
  return 'not sure yet';
}
