import {
  critterShape,
  GAME_DAY_MS,
  GARDEN_TIME_SCALE,
  languageShape,
  mindShape,
  motionShape,
  plannerShape,
  socialShape,
  type AffordanceDef,
  type CritterDef,
  type Effect,
  type EntityType,
  type Expr,
  type LifecycleDef,
  type MotionDef,
  type OutcomeDef,
  type Predicate,
  type ShopItem,
} from '@kith/engine';
import { z } from 'zod';
import { BOARD_WORDS } from './meanings.js';
import {
  KITH_LANGUAGE,
  KITH_MIND,
  KITH_SOCIAL,
  SEED_CAKE_PRICE,
  TOCK_PLANNER,
} from './tunables.js';

// Body sizes and salience are placeholders until art (#17) tunes them; the
// brain does not weigh salience yet.

const foodState = z.object({
  born: z.number().default(0),
  rotten: z.boolean().default(false),
  /** Until when a Kith that eats it was fed by hand: the prototype's `byHand`. */
  byHandUntil: z.number().default(0),
});

const toyState = z.object({});

const handheld = { carryable: true, draggable: true } as const;

const HOUR_MS = 3_600_000;
/** The prototype counted these durations in real milliseconds. */
const REAL = GARDEN_TIME_SCALE;

/** Food the player puts down counts as fed by hand for 2 real minutes. */
const handFedFood = {
  ...handheld,
  byHand: { field: 'byHandUntil', ms: 120_000 * REAL },
} as const;

/** The prototype's garden, 2400 px wide, where purchases land. */
const GARDEN: readonly [number, number] = [0, 2400];

/** Bought food is fresh. */
const bornNow: Effect = { kind: 'setState', field: 'born', value: 'now' };

/** A purchase placed where the player buys it, clear of hazards. */
const placed = (
  sku: string,
  label: string,
  note: string,
  price: number,
  placement: Omit<
    Extract<ShopItem['placement'], { kind: 'place' }>,
    'kind' | 'within'
  > = {},
): ShopItem => ({
  sku,
  label,
  note,
  price,
  placement: { kind: 'place', within: GARDEN, ...placement },
});

const age: Expr = { sum: ['now', { product: [-1, { state: 'born' }] }] };

/** Food rots three garden days after it appeared, and is gone after five. */
const rots: LifecycleDef = [
  {
    when: { all: [{ not: { is: 'rotten' } }, { gt: [age, 3 * GAME_DAY_MS] }] },
    effects: [{ kind: 'setState', field: 'rotten', value: true }],
  },
  {
    when: { all: [{ is: 'rotten' }, { gt: [age, 5 * GAME_DAY_MS] }] },
    effects: [{ kind: 'remove' }],
  },
];

/** The prototype's tree, where a garden's `shade` stands. */
export const TREE_X = 380;

/** The prototype's dock, where Tock potters and buys. */
export const DOCK_X = 700;

/** Where the prototype's fixed landmarks stand; its river spans x 1180 to 1300. */
export const RIVER_X = 1240;
export const LEVER_X = 1135;
export const CACTUS_X = 2090;
export const HILL_X = 2250;

/** Where the prototype's new game set out its shelter, plants, critters and gadgets. */
export const SHELTER_X = 95;
export const CARROT_XS = [470, 515, 560] as const;
export const CARROT_GROWTH = [1, 0.55, 0.2] as const;
export const BUSH_X = 1520;
export const BUSH_BERRIES = 2;
export const HIVE_X = 1060;
export const BUTTERFLY_XS = [700, 2150] as const;
export const BOARD_X = 830;
export const MUSIC_X = 970;
export const FOOD_MACHINE_X = 1760;

/** The prototype's mushroom spots, as offsets from the shade at the tree. */
export const SHADY_SPOTS = [320, 450, 1950, 2160, 1420].map((x) => x - TREE_X);

function item(
  category: 'food' | 'toy',
  id: string,
  meaning: string,
  body: EntityType['body'],
  salience: number,
  own: Pick<EntityType, 'state' | 'affordances' | 'aura' | 'shop'> = {
    state: category === 'food' ? foodState : toyState,
    affordances: [],
  },
): EntityType {
  const food = category === 'food';
  return {
    id,
    category,
    meaning,
    // In the river, toys float to the bank and food sinks.
    body: { ...body, ...(food ? { sinks: true } : { floats: true }) },
    perception: { salience },
    sprite: id,
    ...own,
    ...(food ? { lifecycle: rots } : {}),
  };
}

/**
 * Eating relieves `hunger` and uses the food up as `used` says. Like the
 * prototype, a Kith comes to think nothing of a food for eating it, so a fed
 * Kith leaves food to a hungry one; only brown mushrooms grow on it.
 */
const eat = (
  hunger: number,
  available: Predicate,
  used: Effect,
  valence = 0,
): AffordanceDef => ({
  verb: 'eat',
  actors: ['kith'],
  approach: 'touch',
  available,
  outcomes: [
    {
      effects: [
        used,
        { kind: 'need', need: 'hunger', delta: -hunger },
        { kind: 'emit', event: 'ate' },
      ],
      valence,
    },
  ],
});

const fresh: Predicate = { not: { is: 'rotten' } };

// Eating food the player put down by hand warms the Kith to the player, by
// the prototype's affection +0.03 and trust +0.02.
const handFed: OutcomeDef = {
  chance: { if: { gt: [{ state: 'byHandUntil' }, 'now'] }, then: 1, else: 0 },
  effects: [{ kind: 'bond', deltas: { affection: 0.03, trust: 0.02 } }],
  valence: 0,
};

/** Seed cake, berries and honey, with the prototype's FOOD values. */
const eatWhole = (hunger: number, valence?: number) => {
  const eatIt = eat(hunger, fresh, { kind: 'remove' }, valence);
  return {
    state: foodState,
    affordances: [{ ...eatIt, outcomes: [...eatIt.outcomes, handFed] }],
  };
};

/** The prototype's ball, its numbers turned from real into game time. */
const BALL_MOTION: MotionDef = {
  gravity: 700 / REAL ** 2,
  keep: { air: 0.85 ** (1 / REAL), ground: 0.35 ** (1 / REAL) },
  bounce: { ground: 0.45, bound: 0.6 },
  settle: { rolling: 4 / REAL, bouncing: 40 / REAL },
  kick: { lift: 120 / REAL, perPower: 0.6 },
  bounds: [20, 2380],
  splashBelow: 2,
  // A Kith that plays after the player's kick is playing catch: 30 real
  // seconds to reach the ball, as in the prototype, and up to 40 at play.
  playerKick: { field: 'catchUntil', ms: 75_000 * REAL },
};

/** Playing with a toy relieves boredom by `perHour` while it lasts. */
const play = (perHour: number, effects: Effect[] = []): AffordanceDef => ({
  verb: 'play',
  actors: ['kith'],
  approach: 'touch',
  duration: [20_000 * REAL, 40_000 * REAL],
  continuous: [{ kind: 'need', need: 'bored', delta: -perHour / 3600 }],
  outcomes: [{ effects, valence: 0 }],
});

// A game of catch, once per player's kick, pays the player 2 coins.
const caught: OutcomeDef = {
  chance: { if: { gt: [{ state: 'catchUntil' }, 'now'] }, then: 1, else: 0 },
  effects: [
    { kind: 'setState', field: 'catchUntil', value: 0 },
    { kind: 'coins', coins: 2 },
  ],
  valence: 0,
};

// A Kith at play kicks the ball along the ground when it is done.
const kickBack = play(1.2, [{ kind: 'kick', power: [60 / REAL, 130 / REAL] }]);
const playBall: AffordanceDef = {
  ...kickBack,
  approach: 'follow',
  outcomes: [...kickBack.outcomes, caught],
};

const hugDoll: AffordanceDef = {
  verb: 'hug',
  actors: ['kith'],
  approach: 'touch',
  duration: [30_000 * REAL, 30_000 * REAL],
  continuous: [
    { kind: 'need', need: 'lonely', delta: -0.35 / 3600 },
    { kind: 'need', need: 'fear', delta: -0.4 / 3600 },
  ],
  outcomes: [{ effects: [], valence: 0 }],
};

const sound: Predicate = { not: { is: 'damaged' } };

// A tired Kith that rests in a shelter goes to sleep there, with its doll.
const restInShelter: AffordanceDef = {
  verb: 'rest-in',
  actors: ['kith'],
  approach: 'inside',
  available: sound,
  duration: [15_000 * REAL, 30_000 * REAL],
  brings: { types: ['doll'], within: 50 },
  outcomes: [
    {
      effects: [{ kind: 'bias', verb: 'sleep', ms: 5_000 * REAL, strength: 2 }],
      valence: 0,
    },
  ],
};

const notPlaying: Predicate = {
  not: { gt: [{ state: 'playingUntil' }, 'now'] },
};

const playMusic: AffordanceDef = {
  verb: 'use',
  actors: ['player', 'kith'],
  approach: 'touch',
  available: notPlaying,
  outcomes: [
    {
      effects: [
        {
          kind: 'setState',
          field: 'playingUntil',
          value: { sum: ['now', 30_000 * REAL] },
        },
      ],
      valence: 0,
    },
  ],
};

const spinTop: AffordanceDef = {
  verb: 'spin',
  actors: ['kith', 'player'],
  approach: 'touch',
  outcomes: [
    {
      effects: [
        {
          kind: 'setState',
          field: 'spinUntil',
          value: { sum: ['now', 8_000 * REAL] },
        },
      ],
      valence: 0,
    },
  ],
};

const eatRedMushroom: AffordanceDef = {
  verb: 'eat',
  actors: ['kith'],
  approach: 'touch',
  outcomes: [
    {
      effects: [
        { kind: 'remove' },
        { kind: 'need', need: 'hunger', delta: -0.15 },
        { kind: 'emit', event: 'ate' },
        { kind: 'sick', ms: 2 * HOUR_MS },
        { kind: 'health', delta: -0.08 },
        { kind: 'need', need: 'fear', delta: 0.3 },
        { kind: 'need', need: 'hunger', delta: 0.2 },
        { kind: 'emit', event: 'sick' },
      ],
      valence: -0.6,
    },
    handFed,
  ],
};

const pokeHive: AffordanceDef = {
  verb: 'poke',
  actors: ['kith'],
  approach: 'touch',
  outcomes: [
    {
      chance: { if: { gt: [{ state: 'honey' }, 0] }, then: 1, else: 0 },
      effects: [
        { kind: 'incState', field: 'honey', by: -1 },
        { kind: 'need', need: 'hunger', delta: -0.3 },
        { kind: 'need', need: 'bored', delta: -0.4 },
        { kind: 'emit', event: 'gotHoney' },
      ],
      valence: 0.3,
    },
    {
      effects: [{ kind: 'incState', field: 'anger', by: 0.45, range: [0, 1] }],
      valence: 0,
    },
    {
      chance: {
        sum: [
          { if: { gt: [{ state: 'honey' }, 0] }, then: 0.3, else: 0.55 },
          { product: [0.5, { state: 'anger' }] },
        ],
      },
      effects: [
        { kind: 'health', delta: -0.05 },
        { kind: 'need', need: 'fear', delta: 0.5 },
        { kind: 'swarm', ms: 6_000 * REAL },
        { kind: 'flee', ms: 8_000 * REAL },
        { kind: 'emit', event: 'stung' },
      ],
      valence: -0.7,
    },
  ],
};

// What a player's tap does to the hive, the squirrel and the cactus, as in
// the prototype.
const tapHive: AffordanceDef = {
  verb: 'use',
  actors: ['player'],
  approach: 'touch',
  outcomes: [
    {
      effects: [{ kind: 'incState', field: 'anger', by: 0.5, range: [0, 1] }],
      valence: 0,
    },
    {
      chance: { if: { gt: [{ state: 'honey' }, 0] }, then: 1, else: 0 },
      effects: [
        { kind: 'incState', field: 'honey', by: -1, range: [0, 2] },
        {
          kind: 'spawn',
          type: 'honey',
          offsets: [40],
          computed: { born: 'now' },
        },
      ],
      valence: 0,
    },
  ],
};

// It dashes up the tree.
const tapSquirrel: AffordanceDef = {
  verb: 'use',
  actors: ['player'],
  approach: 'touch',
  outcomes: [
    {
      effects: [
        {
          kind: 'setState',
          field: 'hiddenUntil',
          value: { sum: ['now', 20_000 * REAL] },
        },
      ],
      valence: 0,
    },
  ],
};

const tapCactus: AffordanceDef = {
  verb: 'use',
  actors: ['player'],
  approach: 'touch',
  outcomes: [{ effects: [], valence: 0 }],
};

const pokeCactus: AffordanceDef = {
  verb: 'poke',
  actors: ['kith'],
  approach: 'touch',
  outcomes: [
    {
      chance: 0.85,
      effects: [
        { kind: 'health', delta: -0.02 },
        { kind: 'need', need: 'fear', delta: 0.3 },
        { kind: 'emit', event: 'pricked' },
      ],
      valence: -0.55,
      otherwise: {
        effects: [{ kind: 'need', need: 'bored', delta: -0.3 }],
        valence: 0.05,
      },
    },
  ],
};

const pullLever: AffordanceDef = {
  verb: 'use',
  actors: ['player', 'robot'],
  approach: 'touch',
  outcomes: [
    {
      effects: [
        {
          kind: 'setState',
          of: { linked: 'river' },
          field: 'bridge',
          value: { test: { not: { is: 'bridge', of: { linked: 'river' } } } },
        },
      ],
      valence: 0,
    },
  ],
};

const useWordBoard: AffordanceDef = {
  verb: 'use',
  actors: ['player', 'kith'],
  approach: 'touch',
  outcomes: [
    {
      effects: [
        {
          kind: 'lesson',
          words: BOARD_WORDS,
          strength: { player: 0.6, kith: 0.9 },
          within: 320,
          ms: 12_000 * REAL,
        },
      ],
      valence: 0,
    },
  ],
};

const useFoodMachine: AffordanceDef = {
  verb: 'use',
  actors: ['player', 'robot', 'kith'],
  approach: 'touch',
  available: { gt: [{ state: 'stock' }, 0] },
  outcomes: [
    {
      effects: [
        { kind: 'incState', field: 'stock', by: -1 },
        { kind: 'spawn', type: 'cake', computed: { born: 'now' } },
      ],
      valence: 0,
    },
  ],
};

/** Keeping another Kith company; being near is what does it good. */
const keepCompany: AffordanceDef = {
  verb: 'social',
  actors: ['kith'],
  approach: 'follow',
  available: {
    all: [{ is: 'alive' }, { not: { state: 'stage', oneOf: ['egg'] } }],
  },
  duration: [10_000 * REAL, 20_000 * REAL],
  outcomes: [{ effects: [], valence: 0 }],
};

/** Chasing a critter relieves boredom while it lasts, wherever it runs to. */
const chase = (available: Predicate): AffordanceDef => ({
  verb: 'chase',
  actors: ['kith'],
  approach: 'follow',
  available,
  duration: [10_000 * REAL, 20_000 * REAL],
  continuous: [{ kind: 'need', need: 'bored', delta: -1.1 / 3600 }],
  outcomes: [{ effects: [], valence: 0.02 }],
});

/**
 * The prototype's squirrel, its numbers turned from real into game time: it
 * potters near its tree, runs up it from a Kith chasing it and stays up a
 * while, and spends the night up there.
 */
const SQUIRREL: CritterDef = {
  home: 'tree',
  bounds: [150, 1100],
  wander: { range: 210, speed: 45 / REAL, everyMs: 8_000 * REAL },
  flee: {
    chasedWithin: 90,
    speed: 150 / REAL,
    to: 'home',
    distance: 120,
    ms: 20_000 * REAL,
    hideMs: 25_000 * REAL,
  },
  hideWhen: { weather: 'night' },
};

/** The prototype's butterflies: out on dry days, darting from any Kith near. */
const BUTTERFLY: CritterDef = {
  bounds: [40, 2360],
  wander: { range: 120, speed: 25 / REAL, everyMs: 4_000 * REAL },
  flee: {
    nearWithin: 35,
    speed: 90 / REAL,
    to: 'away',
    distance: 100,
    ms: 3_000 * REAL,
  },
  hideWhen: { any: [{ weather: 'night' }, { weather: 'rain' }] },
};

const mushroomSpot = {
  offsets: SHADY_SPOTS,
  spread: 25,
  computed: { born: 'now' },
} as const;

export const KITH_STAGES = [
  'egg',
  'baby',
  'child',
  'adult',
  'elder',
  'dead',
] as const;

export const NEEDS = [
  'hunger',
  'cold',
  'tired',
  'bored',
  'lonely',
  'fear',
] as const;

export const ENTITY_TYPES: readonly EntityType[] = [
  {
    id: 'kith',
    category: 'kith',
    meaning: 'friend',
    state: z.object({
      ...mindShape,
      ...languageShape,
      ...socialShape,
      name: z.string().default(''),
      stage: z.enum(KITH_STAGES).default('egg'),
      dies: z.number().nullable().default(null),
      needs: z
        .object(
          Object.fromEntries(
            NEEDS.map((need) => [need, z.number().min(0).max(1)]),
          ),
        )
        .default({
          hunger: 0.3,
          cold: 0,
          tired: 0.2,
          bored: 0.3,
          lonely: 0.3,
          fear: 0,
        }),
    }),
    body: { w: 24, h: 28 },
    perception: { salience: 1, moving: true },
    affordances: [keepCompany],
    mind: KITH_MIND,
    language: KITH_LANGUAGE,
    social: KITH_SOCIAL,
    shop: [
      placed(
        'egg',
        'Adopt an egg',
        'A new Kith for the garden. Six at most.',
        200,
        {
          state: { stage: 'egg', hatchAt: 0 },
          effects: [
            {
              kind: 'setState',
              field: 'hatchAt',
              value: { sum: ['now', 60_000 * REAL] },
            },
          ],
          limit: { most: 6, counting: { is: 'alive' } },
        },
      ),
    ],
    sprite: 'kith',
  },
  {
    id: 'tock',
    category: 'robot',
    meaning: 'robot',
    state: z.object({
      ...plannerShape,
      name: z.string().default('Tock'),
      dock: z.number().default(DOCK_X),
    }),
    body: { w: 26, h: 36 },
    perception: { salience: 0.6, moving: true },
    affordances: [],
    planner: TOCK_PLANNER,
    sprite: 'tock',
  },
  item(
    'toy',
    'ball',
    'ball',
    { w: 16, h: 16, ...handheld, motion: BALL_MOTION },
    0.7,
    {
      state: z.object({ ...motionShape, catchUntil: z.number().default(0) }),
      affordances: [playBall],
    },
  ),
  item('toy', 'doll', 'doll', { w: 18, h: 24, ...handheld }, 0.5, {
    state: toyState,
    affordances: [hugDoll],
    // Halves loneliness growth beside it while the player is away.
    aura: { within: 60, drift: { lonely: 0.5 } },
    shop: [
      placed(
        'doll',
        'A doll',
        'Something to hug. Eases loneliness while you’re away.',
        40,
      ),
    ],
  }),
  item('toy', 'top', 'toy', { w: 18, h: 18, ...handheld }, 0.5, {
    state: z.object({ spinUntil: z.number().default(0) }),
    affordances: [spinTop, play(0.8)],
    // Beside it while it spins, boredom falls a further 1 an hour: 1.8 at play.
    aura: {
      within: 30,
      when: { gt: [{ state: 'spinUntil' }, 'now'] },
      relief: { bored: -1 },
    },
    shop: [
      placed(
        'top',
        'A spinning top',
        'Tap it to spin. Kith can spin it too.',
        30,
      ),
    ],
  }),
  item('food', 'cake', 'food', { w: 18, h: 14, ...handFedFood }, 0.6, {
    ...eatWhole(0.45),
    shop: [
      placed('cake', 'Seed cake', 'Filling. Keeps 3 days.', SEED_CAKE_PRICE, {
        effects: [bornNow],
      }),
    ],
  }),
  item('food', 'berry', 'food', { w: 10, h: 10, ...handFedFood }, 0.5, {
    ...eatWhole(0.25),
    shop: [
      placed('berries', 'Two berries', 'A light snack each.', 12, {
        offsets: [-10, 10],
        effects: [bornNow],
      }),
    ],
  }),
  item(
    'food',
    'honey',
    'honey',
    { w: 14, h: 14, ...handFedFood },
    0.6,
    eatWhole(0.3),
  ),
  item(
    'food',
    'mushroom-brown',
    'mushroom',
    { w: 12, h: 12, ...handFedFood },
    0.4,
    eatWhole(0.2, 0.15),
  ),
  item(
    'food',
    'mushroom-red',
    'mushroom',
    { w: 12, h: 12, ...handFedFood },
    0.5,
    {
      state: foodState,
      affordances: [eatRedMushroom],
    },
  ),
  {
    id: 'river',
    category: 'terrain',
    meaning: 'water',
    state: z.object({ bridge: z.boolean().default(false) }),
    body: { w: 120, h: 40 },
    perception: { salience: 0.8 },
    affordances: [],
    zone: {
      kind: 'hazard',
      passableWhen: 'bridge',
      fallIn: {
        effects: [
          { kind: 'need', need: 'cold', delta: 0.35 },
          { kind: 'need', need: 'fear', delta: 0.6 },
          { kind: 'health', delta: -0.06 },
          { kind: 'emit', event: 'fellIn' },
        ],
        valence: -0.4,
        ms: 7_000 * REAL,
        continuous: [{ kind: 'need', need: 'cold', delta: 0.25 / REAL }],
      },
      current: { speed: 25 / REAL, bank: 14 },
    },
    lifecycle: [
      {
        when: { all: [{ weather: 'storm' }, { is: 'bridge' }] },
        effects: [
          { kind: 'setState', field: 'bridge', value: false },
          { kind: 'emit', event: 'bridgeRaised' },
        ],
      },
    ],
    sprite: 'river',
  },
  {
    id: 'beehive',
    category: 'hazard',
    meaning: 'bees',
    state: z.object({
      honey: z.int().min(0).default(2),
      anger: z.number().min(0).max(1).default(0),
      swarm: z
        .object({ victim: z.string(), until: z.number() })
        .nullable()
        .default(null),
    }),
    body: { w: 30, h: 34 },
    perception: { salience: 0.8 },
    affordances: [pokeHive, tapHive],
    lifecycle: [
      {
        everyMs: 6 * HOUR_MS,
        when: { gt: [{ weather: 'temp' }, 6] },
        effects: [{ kind: 'incState', field: 'honey', by: 1, range: [0, 2] }],
      },
      {
        perHour: true,
        effects: [
          { kind: 'incState', field: 'anger', by: -0.3, range: [0, 1] },
        ],
      },
    ],
    sprite: 'beehive',
  },
  {
    id: 'cactus',
    category: 'plant',
    meaning: 'cactus',
    state: z.object({}),
    body: { w: 28, h: 48 },
    perception: { salience: 0.6 },
    affordances: [pokeCactus, tapCactus],
    sprite: 'cactus',
  },
  {
    id: 'lever',
    category: 'gadget',
    // The river whose bridge this lever raises and lowers.
    state: z.object({ river: z.string().default('river') }),
    body: { w: 12, h: 30 },
    perception: { salience: 0.4 },
    affordances: [pullLever],
    sprite: 'lever',
  },
  {
    id: 'word-board',
    category: 'gadget',
    state: z.object({
      /** The index into its words of the word it shows. */
      shown: z.int().min(0).default(0),
      shownUntil: z.number().default(0),
    }),
    body: { w: 30, h: 44, draggable: true },
    perception: { salience: 0.5 },
    affordances: [useWordBoard],
    sprite: 'word-board',
  },
  {
    id: 'food-machine',
    category: 'gadget',
    meaning: 'machine',
    state: z.object({ stock: z.int().min(0).default(3) }),
    body: { w: 36, h: 52, draggable: true },
    perception: { salience: 0.6 },
    affordances: [useFoodMachine],
    lifecycle: [
      {
        everyMs: GAME_DAY_MS,
        effects: [{ kind: 'setState', field: 'stock', value: 3 }],
      },
    ],
    sprite: 'food-machine',
  },
  {
    id: 'music-box',
    category: 'gadget',
    meaning: 'music',
    state: z.object({ playingUntil: z.number().default(0) }),
    body: { w: 30, h: 30, draggable: true },
    perception: { salience: 0.6 },
    affordances: [playMusic],
    // Awake Kith in earshot grow less bored while it plays, and dance:
    // `aurasReaching` names them.
    aura: {
      within: 380,
      when: { not: notPlaying },
      relief: { bored: -0.6 },
    },
    sprite: 'music-box',
  },
  {
    // One slot of the carrot row.
    id: 'carrot',
    category: 'food',
    meaning: 'food',
    state: z.object({ growth: z.number().min(0).max(1).default(0.2) }),
    body: { w: 14, h: 20 },
    perception: { salience: 0.5 },
    affordances: [
      eat(
        0.35,
        { gt: [{ state: 'growth' }, 0.99] },
        { kind: 'setState', field: 'growth', value: 0 },
      ),
    ],
    lifecycle: [
      {
        when: { gt: [{ weather: 'temp' }, 4] },
        perHour: true,
        effects: [
          { kind: 'incState', field: 'growth', by: 1 / 8, range: [0, 1] },
        ],
      },
    ],
    shop: [
      placed(
        'carrots',
        'Plant a carrot row',
        'Three more carrots, where you’re looking.',
        40,
        { offsets: [-45, 0, 45] },
      ),
    ],
    sprite: 'carrot',
  },
  {
    id: 'berry-bush',
    category: 'plant',
    meaning: 'food',
    state: z.object({ berries: z.int().min(0).max(4).default(0) }),
    body: { w: 40, h: 30 },
    perception: { salience: 0.6 },
    affordances: [
      eat(
        0.25,
        { gt: [{ state: 'berries' }, 0] },
        { kind: 'incState', field: 'berries', by: -1, range: [0, 4] },
      ),
    ],
    lifecycle: [
      {
        everyMs: 3 * HOUR_MS,
        when: { gt: [{ weather: 'temp' }, 4] },
        effects: [{ kind: 'incState', field: 'berries', by: 1, range: [0, 4] }],
      },
    ],
    shop: [
      placed(
        'bush',
        'Plant a berry bush',
        'Planted where you’re looking. Regrows berries.',
        60,
      ),
    ],
    sprite: 'berry-bush',
  },
  {
    id: 'shelter',
    category: 'structure',
    meaning: 'shelter',
    state: z.object({
      integrity: z.number().min(0).max(1).default(1),
      damaged: z.boolean().default(false),
    }),
    body: { w: 60, h: 50, draggable: true },
    perception: { salience: 0.7 },
    affordances: [restInShelter],
    // Within a sound shelter the weather is kept off, a Kith warms four
    // times as fast as it would cool outside, and fear eases twice as fast.
    aura: {
      within: 55,
      when: sound,
      drift: { fear: 2, cold: 4 },
      exposure: { cold: 0 },
    },
    // Storms wear it down, and it mends itself slowly, as in the prototype.
    lifecycle: [
      {
        when: { weather: 'storm' },
        perHour: true,
        effects: [
          { kind: 'incState', field: 'integrity', by: -0.06, range: [0, 1] },
        ],
      },
      {
        when: {
          all: [
            { not: { is: 'damaged' } },
            { not: { gt: [{ state: 'integrity' }, 0.3] } },
          ],
        },
        effects: [
          { kind: 'setState', field: 'damaged', value: true },
          { kind: 'emit', event: 'shelterDamaged' },
        ],
      },
      {
        when: {
          all: [{ is: 'damaged' }, { gt: [{ state: 'integrity' }, 0.3] }],
        },
        effects: [{ kind: 'setState', field: 'damaged', value: false }],
      },
      {
        perHour: true,
        effects: [
          { kind: 'incState', field: 'integrity', by: 0.03, range: [0, 1] },
        ],
      },
    ],
    shop: [
      {
        sku: 'repair',
        label: 'Shelter repair',
        note: 'Patches storm damage on every shelter.',
        price: 30,
        placement: {
          kind: 'improve',
          effects: [
            { kind: 'incState', field: 'integrity', by: 0.5, range: [0, 1] },
          ],
        },
      },
      placed(
        'shelter',
        'Build a shelter',
        'Built where you’re looking. Drag to move it.',
        150,
      ),
    ],
    sprite: 'shelter',
  },
  {
    id: 'tree',
    category: 'plant',
    meaning: 'tree',
    state: z.object({}),
    body: { w: 60, h: 120 },
    perception: { salience: 0.7 },
    affordances: [],
    sprite: 'tree',
  },
  {
    // The flowers on the hill.
    id: 'flowers',
    category: 'plant',
    meaning: 'flower',
    state: z.object({}),
    body: { w: 40, h: 16 },
    perception: { salience: 0.5 },
    affordances: [],
    sprite: 'flowers',
  },
  {
    id: 'squirrel',
    category: 'critter',
    meaning: 'squirrel',
    state: z.object(critterShape),
    body: { w: 18, h: 16 },
    perception: { salience: 0.6, moving: true },
    // Kith leave it be at night, as in the prototype; a Kith already after it
    // keeps at it at the foot of the tree while it is up there.
    affordances: [chase({ not: { weather: 'night' } }), tapSquirrel],
    critter: SQUIRREL,
    sprite: 'squirrel',
  },
  {
    id: 'butterfly',
    category: 'critter',
    meaning: 'butterfly',
    state: z.object(critterShape),
    body: { w: 12, h: 10 },
    perception: { salience: 0.5, moving: true },
    affordances: [chase({ not: { is: 'hidden' } })],
    critter: BUTTERFLY,
    sprite: 'butterfly',
  },
  {
    // Where mushrooms come up: half a garden day apart while fewer than four
    // grow, at one of the shady spots.
    id: 'shade',
    category: 'terrain',
    state: z.object({}),
    body: { w: 1, h: 1 },
    perception: { salience: 0 },
    affordances: [],
    lifecycle: [
      {
        everyMs: 12 * HOUR_MS,
        when: { lt: [{ count: ['mushroom-brown', 'mushroom-red'] }, 4] },
        chance: 0.5,
        effects: [{ kind: 'spawn', type: 'mushroom-brown', ...mushroomSpot }],
        otherwise: [{ kind: 'spawn', type: 'mushroom-red', ...mushroomSpot }],
      },
    ],
    sprite: 'shade',
  },
];
