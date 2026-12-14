import {
  bondSchema,
  createEntity,
  formatIssues,
  GARDEN_TIME_SCALE,
  gameTimeParts,
  genomeSchema,
  SCHEMA_VERSION,
  seedStreams,
  type Entity,
  type EntityInit,
  type Migration,
  type TypeId,
  type World,
} from '@kith/engine';
import { z } from 'zod';
import {
  BOARD_X,
  BUSH_BERRIES,
  BUSH_X,
  BUTTERFLY_XS,
  CACTUS_X,
  CARROT_GROWTH,
  CARROT_XS,
  FOOD_MACHINE_X,
  HILL_X,
  HIVE_X,
  KITH_STAGES,
  LEVER_X,
  MUSIC_X,
  NEEDS,
  RIVER_X,
  SHELTER_X,
  TREE_X,
} from './entity-types.js';
import { registry } from './registry.js';

const ITEM_TYPES: Readonly<Record<string, TypeId>> = {
  ball: 'ball',
  doll: 'doll',
  top: 'top',
  cake: 'cake',
  berry: 'berry',
  honey: 'honey',
  shroomB: 'mushroom-brown',
  shroomR: 'mushroom-red',
};

/** The prototype's `objVal` keys, by the type each is an opinion of. */
const OPINION_TYPES = {
  hive: 'beehive',
  cactus: 'cactus',
  squirrel: 'squirrel',
  butterfly: 'butterfly',
  red: 'mushroom-red',
  brown: 'mushroom-brown',
} as const satisfies Readonly<Record<string, TypeId>>;

const level = z.number().min(0).max(1);
const opinion = z.number().min(-1).max(1);
/** Ids, names and words: the game's longest is a 120-letter word from the chat. */
const label = z.string().max(200);
/** What the log, the memory book, dreams and beliefs say. */
const prose = z.string().max(2000);

/**
 * A v2.2 prototype save, checked for the fields the world model holds. What
 * the engine keeps no equivalent of, such as a Kith's learned habits, its
 * news or the chat, passes through unchecked. A Kith's mind and the garden
 * may be missing from an older save: the prototype's loader then left a
 * Kith's mind as it was and laid out its new garden, and so does the import.
 * Strings, coins and the lists the game itself trims are bounded well above
 * anything the game writes.
 */
export const prototypeSave = z.object({
  v: z.literal(1),
  seed: z.int().min(0).max(0xffffffff),
  scale: z.number().positive().optional(),
  simTime: z.number(),
  coins: z.number().min(0).max(1_000_000_000),
  presenceMs: z.number(),
  presenceCoins: z.number(),
  playerName: label,
  sel: label.nullable().optional(),
  kith: z.array(
    z.object({
      id: label,
      name: label,
      stage: z.enum(KITH_STAGES),
      hatchAt: z.number(),
      born: z.number().nullable(),
      dies: z.number().nullable(),
      alive: z.boolean(),
      parents: z.array(label).optional(),
      gen: z.int().optional(),
      health: z.number(),
      x: z.number(),
      asleep: z.boolean().optional(),
      d: z.record(z.enum(NEEDS), level).optional(),
      genome: genomeSchema
        .extend({ syll: z.array(label.min(1)).min(1) })
        .optional(),
      objVal: z
        .partialRecord(
          z.enum(Object.keys(OPINION_TYPES) as (keyof typeof OPINION_TYPES)[]),
          opinion,
        )
        .optional(),
      riverFear: level.optional(),
      lex: z.record(label, z.object({ m: label, s: z.number() })).optional(),
      beliefs: z
        .array(
          z.object({
            about: label,
            feel: opinion,
            text: prose,
            s: level,
          }),
        )
        .max(20)
        .optional(),
      rel: bondSchema.optional(),
      kin: z.record(label, bondSchema).optional(),
      robotRel: bondSchema.optional(),
    }),
  ),
  robot: z.object({ name: label, x: z.number() }),
  items: z.array(
    z.object({
      id: label,
      type: label,
      x: z.number(),
      born: z.number(),
      rotten: z.boolean().optional(),
      held: z.boolean().optional(),
    }),
  ),
  log: z
    .array(
      z.object({
        t: z.number(),
        type: label,
        text: prose,
        who: label.nullable().optional(),
      }),
    )
    .max(1000),
  moments: z.array(z.object({ t: z.number(), text: prose, id: label })),
  dreams: z
    .array(z.object({ t: z.number(), who: label, text: prose }))
    .max(100),
  pending: z.array(
    z.object({
      id: label,
      since: z.number(),
      until: z.number(),
      wx: z.number(),
    }),
  ),
  bridge: z.boolean(),
  shelters: z
    .array(z.object({ x: z.number(), integ: z.number() }))
    .default([{ x: SHELTER_X, integ: 1 }]),
  patch: z.array(z.number()).default([...CARROT_GROWTH]),
  patchX: z.array(z.number()).default([...CARROT_XS]),
  bushes: z
    .array(z.object({ x: z.number(), n: z.number() }))
    .default([{ x: BUSH_X, n: BUSH_BERRIES }]),
  fauna: z
    .object({
      hive: z.object({ x: z.number(), honey: z.number(), anger: z.number() }),
      squirrel: z.object({
        x: z.number(),
        up: z.boolean(),
        upUntil: z.number(),
      }),
      butterflies: z.array(z.object({ x: z.number() })),
    })
    .default({
      hive: { x: HIVE_X, honey: 2, anger: 0 },
      squirrel: { x: TREE_X, up: false, upUntil: 0 },
      butterflies: BUTTERFLY_XS.map((x) => ({ x })),
    }),
  pos: z
    .object({ board: z.number(), music: z.number(), vendor: z.number() })
    .default({ board: BOARD_X, music: MUSIC_X, vendor: FOOD_MACHINE_X }),
  vendor: z.object({ stock: z.number() }).default({ stock: 3 }),
  musicUntil: z.number().default(0),
});
type PrototypeSave = z.infer<typeof prototypeSave>;

/**
 * Prototype times are epoch milliseconds and game time is `t * scale`.
 * Imported times keep that absolute game time, so the weather, which is keyed
 * on the game day, stays the one the prototype showed.
 */
function simTimeConverter(save: PrototypeSave): (t: number) => number {
  const scale = save.scale ?? 1;
  return (t) => t * scale;
}

function itemType(prototypeType: string): TypeId {
  const type = ITEM_TYPES[prototypeType];
  if (type === undefined) {
    throw new Error(`Unknown prototype item type "${prototypeType}"`);
  }
  return type;
}

/**
 * What a Kith knows, believes, thinks of things and feels for others, as far
 * as its save holds it; what it lacks takes the engine's defaults.
 */
function mindOf(k: PrototypeSave['kith'][number]) {
  const opinions: Record<TypeId, number> = {};
  for (const [key, opinion] of Object.entries(k.objVal ?? {})) {
    opinions[OPINION_TYPES[key as keyof typeof OPINION_TYPES]] = opinion;
  }
  if (k.riverFear !== undefined) opinions.river = -k.riverFear;
  return {
    asleep: k.asleep,
    needs: k.d,
    genome: k.genome,
    syllables: k.genome?.syll,
    opinions,
    lexicon:
      k.lex &&
      Object.fromEntries(
        Object.entries(k.lex).map(([word, { m, s }]) => [
          word,
          { meaning: m, strength: s },
        ]),
      ),
    beliefs: k.beliefs?.map(({ s, ...belief }) => ({ ...belief, strength: s })),
    player: k.rel,
    bonds: { ...k.kin, ...(k.robotRel && { tock: k.robotRel }) },
  };
}

function importEntities(
  save: PrototypeSave,
  toSim: (t: number) => number,
): Record<string, Entity> {
  const inits: EntityInit[] = [
    ...save.kith.map((k) => ({
      id: k.id,
      type: 'kith',
      x: k.x,
      state: {
        name: k.name,
        stage: k.stage,
        alive: k.alive,
        health: k.health,
        ...mindOf(k),
        hatchAt: toSim(k.hatchAt),
        born: k.born === null ? null : toSim(k.born),
        dies: k.dies === null ? null : toSim(k.dies),
        parents: k.parents ?? [],
        generation: k.gen ?? 1,
      },
    })),
    {
      id: 'tock',
      type: 'tock',
      x: save.robot.x,
      state: { name: save.robot.name },
    },
    ...save.items.map((item) => {
      const type = itemType(item.type);
      return {
        id: item.id,
        type,
        x: item.x,
        state:
          registry.types.get(type)?.category === 'food'
            ? { born: toSim(item.born), rotten: item.rotten ?? false }
            : {},
        ...(item.held === true && { heldByPlayer: true }),
      };
    }),
    { id: 'river', type: 'river', x: RIVER_X, state: { bridge: save.bridge } },
    ...gardenOf(save, toSim),
  ];
  return Object.fromEntries(
    inits.map((init) => [init.id, createEntity(registry, init)]),
  );
}

/** The prototype's structures, plants, gadgets and critters. */
function gardenOf(
  save: PrototypeSave,
  toSim: (t: number) => number,
): EntityInit[] {
  const { hive, squirrel, butterflies } = save.fauna;
  return [
    ...save.shelters.map((shelter, i) => ({
      id: `shelter-${i + 1}`,
      type: 'shelter',
      x: shelter.x,
      state: { integrity: shelter.integ, damaged: shelter.integ <= 0.3 },
    })),
    ...save.patch.map((growth, i) => ({
      id: `carrot-${i + 1}`,
      type: 'carrot',
      x: save.patchX[i]!,
      state: { growth },
    })),
    ...save.bushes.map((bush, i) => ({
      id: `berry-bush-${i + 1}`,
      type: 'berry-bush',
      x: bush.x,
      state: { berries: bush.n },
    })),
    {
      id: 'beehive',
      type: 'beehive',
      x: hive.x,
      state: { honey: hive.honey, anger: hive.anger },
    },
    {
      id: 'squirrel',
      type: 'squirrel',
      x: squirrel.x,
      state: { hidden: squirrel.up, hiddenUntil: toSim(squirrel.upUntil) },
    },
    ...butterflies.map((butterfly, i) => ({
      id: `butterfly-${i + 1}`,
      type: 'butterfly',
      x: butterfly.x,
    })),
    { id: 'word-board', type: 'word-board', x: save.pos.board },
    {
      id: 'music-box',
      type: 'music-box',
      x: save.pos.music,
      state: { playingUntil: toSim(save.musicUntil) },
    },
    {
      id: 'food-machine',
      type: 'food-machine',
      x: save.pos.vendor,
      state: { stock: save.vendor.stock },
    },
    { id: 'lever', type: 'lever', x: LEVER_X },
    { id: 'cactus', type: 'cactus', x: CACTUS_X },
    { id: 'tree', type: 'tree', x: TREE_X },
    { id: 'shade', type: 'shade', x: TREE_X },
    { id: 'flowers', type: 'flowers', x: HILL_X },
  ];
}

function importPrototypeV22(raw: unknown): World {
  const parsed = prototypeSave.safeParse(raw);
  if (!parsed.success) {
    throw new Error(
      `Not a prototype v2.2 save:\n${formatIssues(parsed.error)
        .map((p) => `- ${p}`)
        .join('\n')}`,
    );
  }
  const save = parsed.data;
  const toSim = simTimeConverter(save);
  const simTime = toSim(save.simTime);
  const { day } = gameTimeParts(simTime);
  const selected =
    save.kith.find((k) => k.id === save.sel) ?? save.kith.find((k) => k.alive);
  return {
    schemaVersion: SCHEMA_VERSION,
    seed: save.seed,
    clock: { simTime, scale: GARDEN_TIME_SCALE },
    // The prototype drew from Math.random, so there is no rng state to keep.
    rng: seedStreams(save.seed),
    entities: importEntities(save, toSim),
    player: {
      name: save.playerName,
      coins: save.coins,
      // Today's allowance and presence count as already paid.
      allowanceDay: day,
      presence: { day, ms: save.presenceMs, coins: save.presenceCoins },
    },
    log: save.log.map((entry) => ({
      simTime: toSim(entry.t),
      type: entry.type,
      text: entry.text,
      who: entry.who ?? null,
    })),
    moments: save.moments.map((moment) => ({
      simTime: toSim(moment.t),
      kith: moment.id,
      text: moment.text,
    })),
    dreams: save.dreams.map((dream) => ({
      simTime: toSim(dream.t),
      kith: save.kith.find((k) => k.name === dream.who)?.id ?? null,
      text: dream.text,
    })),
    pendingNights: save.pending.map((night) => ({
      kith: night.id,
      since: toSim(night.since),
      until: toSim(night.until),
      temperature: night.wx,
    })),
    selectedKith: selected?.id ?? null,
  };
}

/** Imports the prototype's v2.2 localStorage save, which has no schemaVersion. */
export const fromPrototypeV22: Migration = {
  from: 0,
  migrate: importPrototypeV22,
};
