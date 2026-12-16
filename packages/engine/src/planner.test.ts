import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { AffordanceDef } from './affordance.js';
import { mindOf } from './brain.js';
import { createEntity, type EntityInit, type EntityType } from './entity.js';
import type { GameEvent } from './event.js';
import { languageShape, lexiconOf, type LanguageDef } from './language.js';
import { mindShape, type MindDef } from './mind.js';
import { plannerShape, type Planner, type PlannerDef } from './planner.js';
import { createRegistry } from './registry.js';
import { socialShape } from './relationship.js';
import { deserialiseWorld } from './save.js';
import { bondOf, type SocialDef } from './social.js';
import { step, type Presence, type StepContext } from './step.js';
import { weatherAt } from './weather.js';
import { createWorld, serialiseWorld, type World } from './world.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const SEED = 11;

const NEEDS = ['hunger', 'cold', 'fear', 'tired', 'bored', 'lonely'] as const;

/** Needs at which a Kith needs nothing of Tock. */
const CONTENT = {
  hunger: 0.3,
  cold: 0,
  fear: 0,
  tired: 0.2,
  bored: 0,
  lonely: 0,
};

const mind: MindDef = {
  needs: Object.fromEntries(
    NEEDS.map((need) => [need, { awake: 0, asleep: 0 }]),
  ),
  health: { harm: [], heal: { perHour: 0, below: {} } },
  movement: {
    speed: {},
    defaultSpeed: 60,
    slow: [],
    sickFactor: 0.5,
    arriveWithin: 14,
    bounds: [0, 4000],
    fleeDistance: 200,
    bank: { stop: 8, climbOut: 14 },
  },
  sleep: {
    fallAsleepAbove: { tired: 0.99 },
    wake: { below: { tired: 0.06 }, above: {} },
  },
  attention: {
    range: 4000,
    attend: 3,
    curiosity: 0,
    distance: 1 / 2500,
    avoidBelow: -0.35,
  },
  decision: { noise: {}, defaultNoise: 0, pursueMs: 10 * MINUTE },
  activities: {
    idle: { base: 0.05, ms: [10_000, 10_000] },
    wander: { base: 0, curiosity: 0, range: 0, ms: [20_000, 20_000] },
    sleep: { whenAbove: { tired: 0.99 } },
    approach: { ms: 30_000, relief: {} },
  },
  instincts: {},
  learning: {
    rate: 0,
    minNeed: 1,
    gain: 0,
    range: [0, 0],
    values: [-0.5, 1.2],
    skill: { learned: 0.5, unlearned: 0.15 },
  },
  zoneFear: { base: 0.35, curiosity: 0.3 },
  feedback: {
    windowMs: 60_000,
    rate: 0,
    tickle: { reward: 0, needs: {}, comfort: { when: {}, needs: {} } },
    scold: {
      reward: 0,
      needs: {},
      opinion: 0,
      zone: { within: 0, opinion: 0 },
    },
  },
  biases: {
    wish: { ms: HOUR, strength: 0.5 },
    cortex: { ms: HOUR, strength: 2 },
  },
};

const language: LanguageDef = {
  teaching: { rate: 1, speakable: 0.3, speakableCoins: 0 },
  memory: {
    decayPerHour: 0,
    keepAbove: 0.8,
    consolidatePerHour: 0,
    consolidateAbove: 0.5,
  },
  speech: {
    maxWords: {},
    defaultMaxWords: 6,
    properNouns: [],
    babble: { words: [1, 1], repeat: 0, exclaim: 0 },
    sayMs: 5_000,
  },
  chatter: {
    every: [1000 * HOUR, 1000 * HOUR],
    feelAbove: 1,
    feelings: {},
    callPlayer: [],
    mention: 0,
    nearby: 0,
    quiet: 1,
    hearWithin: 0,
    spreadAbove: 1,
    strength: 0,
    parentStrength: 0,
  },
  overhear: { within: 0, perHour: 0, parent: 0 },
  attention: { noticeWithin: 0, lookMs: 0, attendMs: 0, attendWithin: 0 },
  hearing: {
    maxWords: 12,
    wakeBelow: {},
    plain: 1,
    pointed: 1,
    attending: 1,
    bystanders: 0,
    bystanderWithin: 0,
    ignore: [],
    feelAbove: 1,
  },
  commands: {},
  obey: {
    base: 0,
    trust: 0,
    trait: 'agreeable',
    perTrait: 0,
    needs: {},
    ms: 0,
    strength: 0,
  },
};

const social: SocialDef = {
  firstBond: { robot: { familiarity: 0, affection: 0.05, trust: 0.15 } },
  player: { watched: 0, tickle: {}, comfort: {}, scold: {} },
  company: {},
  warning: {
    within: 0,
    below: -1,
    everyMs: 1000 * HOUR,
    refuse: [],
    heed: { rate: 0, base: 0, worded: 1 },
    teach: 0,
    abandon: { below: -1, trust: 0 },
    coins: 0,
  },
  family: {
    stage: 'adult',
    within: 0,
    affection: 2,
    content: { below: {}, health: 2 },
    cooldownMs: 0,
    fewerThan: 0,
    meanMs: HOUR,
    coins: 0,
    egg: {
      hatchMs: HOUR,
      hatchInto: 'adult',
      nest: { meaning: 'shelter', offset: 0 },
      affection: 0,
    },
    genome: { mutate: 0, traits: {} },
    inherit: {
      player: {},
      bonds: {},
      parent: {},
      zones: 0,
      beliefs: { about: [], above: 1, feel: 0, strength: 0 },
    },
  },
  grief: {
    closeAbove: 1,
    needs: {},
    perAffection: {},
    belief: { about: 'night', feel: 0 },
  },
};

const planner: PlannerDef = {
  looksAfter: 'kith',
  movement: {
    busy: 75,
    idle: 30,
    arriveWithin: 10,
    bounds: [0, 4000],
    beside: 34,
  },
  words: {
    food: 'food',
    shelter: 'home',
    water: 'water',
    bees: 'bees',
    no: 'no',
  },
  say: {
    bridge: 'bridge!',
    food: 'food!',
    machine: 'machine.',
    home: 'home!',
    broke: 'no coins…',
  },
  bridge: {
    lever: 'lever',
    verb: 'use',
    link: 'river',
    offset: 20,
    cold: { cold: 0.5 },
  },
  feed: {
    hungry: {
      above: { hunger: 0.8 },
      weak: { above: { hunger: 0.6 }, health: 0.5 },
    },
    verb: 'eat',
    meaning: 'food',
    teach: 0.3,
    nearby: { within: 120, fresh: { not: { is: 'rotten' } } },
    lead: { everyMs: HOUR, ms: 5 * MINUTE, strength: 1.6 },
    machine: { type: 'machine', verb: 'use', offset: 26 },
    buy: {
      price: 10,
      spawn: { kind: 'spawn', type: 'cake', computed: { born: 'now' } },
    },
    drop: 18,
    brokeEveryMs: 2 * HOUR,
    bond: { trust: 0.03, affection: 0.02 },
  },
  shelter: {
    types: ['shelter'],
    sound: { not: { is: 'damaged' } },
    within: 55,
    when: {
      above: { cold: 0.6 },
      storm: { fear: 0.4 },
      weak: { above: { cold: 0.35 }, health: 0.5 },
    },
    bias: { verb: 'rest-in', ms: 10 * MINUTE, strength: 2 },
    meaning: 'shelter',
    teach: 0.3,
    escortMs: 5 * MINUTE,
    bond: { trust: 0.02 },
  },
  idle: { range: 300, ms: [20_000, 50_000] },
  naming: {
    within: 160,
    every: [45_000, 90_000],
    strength: 0.25,
    names: 0.2,
    player: 0.5,
  },
  warning: {
    refuse: 'no',
    strength: 0.3,
    opinion: -0.12,
    zones: { everyMs: MINUTE, within: 600, bank: 80 },
    hazards: { types: ['hive'], everyMs: 90_000, within: 450, below: -0.4 },
  },
};

const affords = (
  verb: string,
  actors: AffordanceDef['actors'],
  effects: AffordanceDef['outcomes'][number]['effects'] = [],
  available?: AffordanceDef['available'],
): AffordanceDef => ({
  verb,
  actors,
  approach: 'touch',
  ...(available !== undefined && { available }),
  outcomes: [{ effects, valence: 0 }],
});

const thing = (
  id: string,
  category: EntityType['category'],
  extra: Partial<EntityType> = {},
): EntityType => ({
  id,
  category,
  state: z.object({}),
  body: { w: 10, h: 10 },
  perception: { salience: 0.5 },
  affordances: [],
  sprite: id,
  ...extra,
});

const registry = createRegistry({
  types: [
    thing('kith', 'kith', {
      meaning: 'friend',
      state: z.object({
        ...mindShape,
        ...languageShape,
        ...socialShape,
        name: z.string().default(''),
        needs: z
          .object(Object.fromEntries(NEEDS.map((n) => [n, z.number()])))
          .default(CONTENT),
      }),
      mind,
      language,
      social,
    }),
    thing('tock', 'robot', {
      meaning: 'robot',
      state: z.object({
        ...plannerShape,
        dock: z.number().default(500),
        name: z.string().default('Tock'),
      }),
      planner,
    }),
    thing('river', 'terrain', {
      meaning: 'water',
      state: z.object({ bridge: z.boolean().default(false) }),
      body: { w: 120, h: 40 },
      zone: {
        kind: 'hazard',
        passableWhen: 'bridge',
        fallIn: { effects: [], valence: 0, ms: 1000 },
      },
    }),
    thing('lever', 'gadget', {
      state: z.object({ river: z.string().default('river') }),
      affordances: [
        affords(
          'use',
          ['robot', 'player'],
          [
            {
              kind: 'setState',
              of: { linked: 'river' },
              field: 'bridge',
              value: {
                test: { not: { is: 'bridge', of: { linked: 'river' } } },
              },
            },
          ],
        ),
      ],
    }),
    thing('machine', 'gadget', {
      state: z.object({ stock: z.int().min(0).default(3) }),
      affordances: [
        affords(
          'use',
          ['robot'],
          [
            { kind: 'incState', field: 'stock', by: -1 },
            { kind: 'spawn', type: 'cake', computed: { born: 'now' } },
          ],
          { gt: [{ state: 'stock' }, 0] },
        ),
      ],
    }),
    thing('cake', 'food', {
      meaning: 'food',
      state: z.object({
        born: z.number().default(0),
        rotten: z.boolean().default(false),
      }),
      body: { w: 18, h: 14, carryable: true, draggable: true },
      affordances: [
        affords(
          'eat',
          ['kith'],
          [
            { kind: 'remove' },
            { kind: 'need', need: 'hunger', delta: -0.45 },
            { kind: 'emit', event: 'ate' },
          ],
          { not: { is: 'rotten' } },
        ),
      ],
    }),
    thing('shelter', 'structure', {
      meaning: 'shelter',
      state: z.object({ damaged: z.boolean().default(false) }),
      affordances: [
        affords(
          'rest-in',
          ['kith'],
          [{ kind: 'need', need: 'cold', delta: -0.4 }],
        ),
      ],
    }),
    thing('hive', 'hazard', {
      meaning: 'bees',
      affordances: [affords('poke', ['kith'])],
    }),
    thing('ball', 'toy', { affordances: [affords('kick', ['kith'])] }),
  ],
  needs: NEEDS,
  meanings: [
    'friend',
    'robot',
    'water',
    'food',
    'shelter',
    'bees',
    'no',
    'you',
    'self',
  ],
  verbs: ['use', 'eat', 'rest-in', 'poke', 'kick'],
});

const away: Presence = { watching: false };

/** The first time, from `from`, at which `holds` is true of the weather for the next hour. */
function weatherFor(holds: (storm: boolean) => boolean, from = 0): number {
  for (let t = from; ; t += 10 * MINUTE) {
    let ok = true;
    for (let s = t; s <= t + HOUR && ok; s += MINUTE) {
      ok = holds(weatherAt(SEED, s).storm);
    }
    if (ok) return t;
  }
}

const STORM = weatherFor((storm) => storm);
const CALM = weatherFor((storm) => !storm);

interface Garden {
  readonly kith?: Readonly<Record<string, Record<string, unknown>>>;
  readonly at?: number;
  readonly coins?: number;
  readonly tock?: number;
  readonly tockState?: Partial<Planner>;
  readonly entities?: readonly EntityInit[];
}

function garden({
  kith = {},
  at = CALM,
  coins = 100,
  tock = 500,
  tockState = {},
  entities = [],
}: Garden): World {
  const world = createWorld(SEED);
  const inits: EntityInit[] = [
    ...Object.entries(kith).map(([id, { x = 600, needs, ...state }]) => ({
      id,
      type: 'kith',
      x: x as number,
      state: {
        stage: 'adult',
        name: id[0]!.toUpperCase() + id.slice(1),
        needs: { ...CONTENT, ...(needs as object | undefined) },
        ...state,
      },
    })),
    { id: 'tock', type: 'tock', x: tock, state: tockState },
    ...entities,
  ];
  return {
    ...world,
    clock: { ...world.clock, simTime: at },
    player: { ...world.player, name: 'Alex', coins },
    entities: Object.fromEntries(
      inits.map((init) => [init.id, createEntity(registry, init)]),
    ),
  };
}

const RIVER: EntityInit = { id: 'river', type: 'river', x: 1240 };
const LEVER: EntityInit = { id: 'lever', type: 'lever', x: 1135 };
const SHELTER: EntityInit = { id: 'shelter', type: 'shelter', x: 300 };
const machine = (stock: number): EntityInit => ({
  id: 'machine',
  type: 'machine',
  x: 900,
  state: { stock },
});

function run(
  world: World,
  until: (events: readonly GameEvent[], world: World) => boolean,
  limitMs: number,
  ctx: Partial<StepContext> = {},
) {
  const events: GameEvent[] = [];
  const context: StepContext = {
    registry,
    presence: away,
    live: false,
    ...ctx,
  };
  for (let t = 0; t < limitMs && !until(events, world); t += 1000) {
    const result = step(world, 1000, [], context);
    world = result.world;
    events.push(...result.events);
  }
  return { world, events };
}

const never = () => false;
const tockOf = (world: World) => world.entities.tock!.state as Planner;
const said = (events: readonly GameEvent[], text: string) =>
  events.filter(
    (e) => e.type === 'said' && e.actor === 'tock' && e.text === text,
  ).length;
const saidIt = (text: string) => (events: readonly GameEvent[]) =>
  said(events, text) > 0;
const bridge = (world: World) =>
  (world.entities.river!.state as { bridge: boolean }).bridge;
const cakes = (world: World) =>
  Object.values(world.entities).filter((e) => e.type === 'cake');
const withNeeds = (world: World, id: string, needs: Record<string, number>) => {
  const entity = world.entities[id]!;
  const state = entity.state as { needs: Record<string, number> };
  return {
    ...world,
    entities: {
      ...world.entities,
      [id]: {
        ...entity,
        state: { ...state, needs: { ...state.needs, ...needs } },
      },
    },
  };
};
const firstTask = (world: World) =>
  tockOf(step(world, 1000, [], { registry, presence: away, live: false }).world)
    .task;

describe('Tock lowers the bridge', () => {
  it('for a Kith stranded across the river in the cold', () => {
    const { world, events } = run(
      garden({
        kith: { pip: { x: 1500, needs: { cold: 0.55 } } },
        entities: [RIVER, LEVER],
      }),
      (_, w) => bridge(w),
      2 * MINUTE,
    );
    expect(bridge(world)).toBe(true);
    expect(said(events, 'bridge!')).toBe(1);
    expect(Math.abs(world.entities.tock!.x - 1115)).toBeLessThan(10);
  });

  it('for a Kith stranded across the river in a storm', () => {
    const { world } = run(
      garden({
        at: STORM,
        kith: { pip: { x: 1500 } },
        entities: [RIVER, LEVER],
      }),
      (_, w) => bridge(w),
      2 * MINUTE,
    );
    expect(bridge(world)).toBe(true);
  });

  it('not for one across the river in calm, mild weather', () => {
    const { world, events } = run(
      garden({ kith: { pip: { x: 1500 } }, entities: [RIVER, LEVER] }),
      never,
      5 * MINUTE,
    );
    expect(bridge(world)).toBe(false);
    expect(said(events, 'bridge!')).toBe(0);
  });
});

describe('Tock feeds a hungry Kith', () => {
  const hungry = { pip: { x: 600, needs: { hunger: 0.85 } } };
  const CAKE: EntityInit = { id: 'cake-1', type: 'cake', x: 1000 };

  it('leads it to food it can reach, at most once a while', () => {
    const led = run(
      garden({ kith: hungry, entities: [CAKE, machine(3)] }),
      saidIt('food!'),
      MINUTE,
    );
    const pip = mindOf(led.world, 'pip');
    expect(pip.biases).toContainEqual(
      expect.objectContaining({ verb: 'eat', strength: 1.6, from: 'urge' }),
    );
    expect(pip.biases.find((b) => b.verb === 'eat')).not.toHaveProperty(
      'target',
    );
    expect(pip.asleep).toBe(false);
    expect(lexiconOf(led.world, registry, 'pip').food?.meaning).toBe('food');
    expect(tockOf(led.world).led.pip).toBe(led.world.clock.simTime);

    const ate = run(
      led.world,
      (e) => e.some((x) => x.type === 'ate'),
      2 * MINUTE,
    );
    expect(ate.world.entities['cake-1']).toBeUndefined();
    expect(said(ate.events, 'machine.')).toBe(0);
    expect(ate.events.filter((e) => e.type === 'tockBought')).toEqual([]);

    const later = run(ate.world, never, 5 * MINUTE).world;
    const again = withNeeds(later, 'pip', { hunger: 0.85 });
    const second = run(
      {
        ...again,
        entities: {
          ...again.entities,
          'cake-2': createEntity(registry, { ...CAKE, id: 'cake-2', x: 1400 }),
        },
      },
      saidIt('machine.'),
      MINUTE,
    );
    expect(said(second.events, 'machine.')).toBe(1);
    expect(tockOf(second.world).led.pip).toBe(tockOf(led.world).led.pip);
  });

  it('fetches a cake from the machine when there is no food about', () => {
    const { world, events } = run(
      garden({ kith: hungry, entities: [machine(3)] }),
      saidIt('food!'),
      2 * MINUTE,
    );
    expect(said(events, 'machine.')).toBe(1);
    expect((world.entities.machine!.state as { stock: number }).stock).toBe(2);
    const [cake] = cakes(world);
    expect(cake?.carriedBy).toBeUndefined();
    expect(
      Math.abs(cake!.x - (world.entities.pip!.x + 18)),
    ).toBeLessThanOrEqual(1);
    expect(bondOf(world, registry, 'pip', 'tock').trust).toBeCloseTo(0.18);
    expect(bondOf(world, registry, 'pip', 'tock').affection).toBeCloseTo(0.07);
    expect(events.some((e) => e.type === 'tockBought')).toBe(false);
  });

  it('lets go of a cake the player takes from it', () => {
    const carrying = run(
      garden({ kith: hungry, entities: [machine(3)] }),
      (_, w) => cakes(w).some((c) => c.carriedBy === 'tock'),
      2 * MINUTE,
    ).world;
    const [cake] = cakes(carrying);
    const ctx = { registry, presence: away, live: false };
    const taken = step(
      carrying,
      16,
      [{ type: 'drag', entity: cake!.id, x: 200 }],
      ctx,
    ).world;
    const holding = run(taken, never, 3000).world;
    expect(holding.entities[cake!.id]).toMatchObject({ heldByPlayer: true });
    const put = step(
      taken,
      16,
      [{ type: 'place', entity: cake!.id, x: 100 }],
      ctx,
    ).world;
    const { world } = run(put, never, 3000);
    expect(tockOf(world).task).not.toMatchObject({ kind: 'feed' });
    expect(world.entities[cake!.id]).toMatchObject({ x: 100 });
    expect(world.entities[cake!.id]).not.toHaveProperty('carriedBy');
  });

  it('buys a cake at its dock when the machine is empty', () => {
    const { world, events } = run(
      garden({ kith: hungry, coins: 15, tock: 800, entities: [machine(0)] }),
      saidIt('food!'),
      2 * MINUTE,
    );
    expect(world.player.coins).toBe(5);
    expect(events.filter((e) => e.type === 'tockBought')).toEqual([
      { type: 'tockBought', actor: 'tock', sku: 'cake' },
    ]);
    const [cake] = cakes(world);
    expect(
      Math.abs(cake!.x - (world.entities.pip!.x + 18)),
    ).toBeLessThanOrEqual(1);
  });

  it('says it has no coins, now and then, when it cannot buy', () => {
    const start = garden({ kith: hungry, coins: 9, entities: [machine(0)] });
    const { world, events } = run(start, never, HOUR);
    expect(world.player.coins).toBe(9);
    expect(events.some((e) => e.type === 'tockBought')).toBe(false);
    expect(said(events, 'no coins…')).toBe(1);
    const later = run(world, never, HOUR + MINUTE);
    expect(said(later.events, 'no coins…')).toBe(1);
  });

  it('never spends coins the wallet does not hold', () => {
    const start = garden({
      kith: hungry,
      coins: 10,
      tock: 800,
      entities: [machine(0)],
    });
    const chose = step(start, 1000, [], {
      registry,
      presence: away,
      live: false,
    });
    expect(tockOf(chose.world).task).toEqual({ kind: 'buy', kith: 'pip' });
    const short = {
      ...chose.world,
      player: { ...chose.world.player, coins: 5 },
    };
    const { world, events } = run(
      short,
      (_, w) => tockOf(w).task === null,
      MINUTE,
    );
    expect(tockOf(world).task).toBeNull();
    expect(world.player.coins).toBe(5);
    expect(events.some((e) => e.type === 'tockBought')).toBe(false);
    expect(cakes(world)).toEqual([]);
  });
});

describe('Tock sees a cold Kith to shelter', () => {
  it('leads it to the shelter and walks beside it until it is there', () => {
    const start = garden({
      kith: { pip: { x: 600, needs: { cold: 0.7 } } },
      entities: [SHELTER],
    });
    const guided = run(start, saidIt('home!'), MINUTE);
    const pip = mindOf(guided.world, 'pip');
    expect(pip.biases).toContainEqual(
      expect.objectContaining({
        verb: 'rest-in',
        target: 'shelter',
        strength: 2,
        from: 'urge',
      }),
    );
    expect(lexiconOf(guided.world, registry, 'pip').home?.meaning).toBe(
      'shelter',
    );
    expect(bondOf(guided.world, registry, 'pip', 'tock').trust).toBeCloseTo(
      0.17,
    );
    expect(tockOf(guided.world).task).toMatchObject({
      kind: 'escort',
      kith: 'pip',
    });

    const escorted = run(
      guided.world,
      (_, w) => tockOf(w).task === null,
      5 * MINUTE,
    );
    expect(tockOf(escorted.world).task).toBeNull();
    expect(Math.abs(escorted.world.entities.pip!.x - 300)).toBeLessThan(55);
    // Beside it, a step behind.
    expect(
      Math.abs(
        escorted.world.entities.tock!.x - escorted.world.entities.pip!.x,
      ),
    ).toBeLessThanOrEqual(34 + 60);
  });
  it('stands on its side of a Kith at the river’s bank, leaving the bridge up', () => {
    const start = garden({
      kith: { pip: { x: 1170, needs: { cold: 0.7 } } },
      entities: [RIVER, LEVER, SHELTER],
    });
    expect(firstTask(start)).toEqual({
      kind: 'guide',
      kith: 'pip',
      shelter: 'shelter',
    });
    const { world, events } = run(start, saidIt('home!'), MINUTE);
    expect(said(events, 'home!')).toBe(1);
    expect(said(events, 'bridge!')).toBe(0);
    expect(bridge(world)).toBe(false);
  });
});

describe("Tock's rules apply in priority order", () => {
  it('lowers the bridge before feeding or sheltering a stranded Kith', () => {
    const start = garden({
      kith: { pip: { x: 1500, needs: { hunger: 0.85, cold: 0.7 } } },
      entities: [RIVER, LEVER, SHELTER, machine(3)],
    });
    expect(firstTask(start)).toEqual({ kind: 'lever', lever: 'lever' });
  });

  it('feeds a hungry, freezing Kith before sheltering it', () => {
    const start = garden({
      kith: { pip: { x: 600, needs: { hunger: 0.85, cold: 0.7 } } },
      entities: [SHELTER, machine(3)],
    });
    expect(firstTask(start)).toEqual({
      kind: 'vend',
      kith: 'pip',
      machine: 'machine',
    });
  });

  it('lowers the bridge for one Kith before feeding another', () => {
    const start = garden({
      kith: {
        ann: { x: 600, needs: { hunger: 0.85 } },
        pip: { x: 1500, needs: { cold: 0.55 } },
      },
      entities: [RIVER, LEVER, machine(3)],
    });
    expect(Object.keys(start.entities).indexOf('ann')).toBeLessThan(
      Object.keys(start.entities).indexOf('pip'),
    );
    expect(firstTask(start)).toEqual({ kind: 'lever', lever: 'lever' });
  });

  it('lowers the bridge first to feed a Kith it cannot reach', () => {
    const { world, events } = run(
      garden({
        kith: { pip: { x: 1500, needs: { hunger: 0.85 } } },
        entities: [RIVER, LEVER, machine(3)],
      }),
      saidIt('food!'),
      3 * MINUTE,
    );
    expect(said(events, 'bridge!')).toBe(1);
    expect(bridge(world)).toBe(true);
    const [cake] = cakes(world);
    expect(
      Math.abs(cake!.x - (world.entities.pip!.x + 18)),
    ).toBeLessThanOrEqual(1);
  });
});

describe('Tock idles', () => {
  it('potters about its dock while no Kith needs it', () => {
    let world = garden({
      kith: { pip: { x: 600 } },
      entities: [RIVER, LEVER, SHELTER],
    });
    const xs: number[] = [];
    const ctx: StepContext = { registry, presence: away, live: false };
    for (let t = 0; t < HOUR; t += 1000) {
      world = step(world, 1000, [], ctx).world;
      xs.push(world.entities.tock!.x);
    }
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(350);
    expect(Math.max(...xs)).toBeLessThanOrEqual(650);
    expect(new Set(xs).size).toBeGreaterThan(1);
  });

  it('names what a Kith nearby is going for', () => {
    const start = garden({
      kith: {
        pip: {
          x: 600,
          biases: [{ verb: 'poke', until: CALM + HOUR, strength: 2 }],
        },
      },
      // Once the Kith is on its way.
      tockState: { nextName: CALM + 5_000 },
      entities: [{ id: 'hive', type: 'hive', x: 1500 }],
    });
    const { world } = run(start, saidIt('bees.'), MINUTE, { live: true });
    expect(lexiconOf(world, registry, 'pip').bees?.meaning).toBe('bees');
  });

  it('names the Kith, or the player while they watch, and teaches the names', () => {
    const start = garden({ kith: { pip: { x: 600 } } });
    const alone = run(start, saidIt('Pip.'), MINUTE, { live: true });
    expect(said(alone.events, 'Pip.')).toBe(1);
    expect(lexiconOf(alone.world, registry, 'pip').pip?.meaning).toBe('self');

    const watching: Presence = { watching: true, cameraX: 0, handX: null };
    const watched = run(start, saidIt('Alex!'), 30 * MINUTE, {
      live: true,
      presence: watching,
    });
    expect(said(watched.events, 'Alex!')).toBe(1);
    expect(lexiconOf(watched.world, registry, 'pip').alex?.meaning).toBe('you');
  });

  it('names nothing while catching up', () => {
    const { events } = run(
      garden({ kith: { pip: { x: 600 } } }),
      never,
      10 * MINUTE,
    );
    expect(events.filter((e) => e.type === 'said')).toEqual([]);
  });
});

describe('Tock warns Kith off hazards', () => {
  it('off the river they are about to cross', () => {
    const start = garden({
      kith: {
        pip: {
          x: 1110,
          biases: [{ verb: 'kick', until: CALM + HOUR, strength: 2 }],
        },
      },
      tock: 1000,
      entities: [RIVER, { id: 'ball', type: 'ball', x: 1500 }],
    });
    const { world, events } = run(start, saidIt('water, no!'), 10_000);
    expect(events).toContainEqual({
      type: 'warned',
      actor: 'tock',
      target: 'pip',
    });
    expect(mindOf(world, 'pip').opinions.river).toBeCloseTo(-0.12);
    expect(lexiconOf(world, registry, 'pip').water?.meaning).toBe('water');
  });

  it('not off a river it has just lowered the bridge over', () => {
    const start = garden({
      kith: {
        ann: { x: 1500 },
        pip: {
          x: 1110,
          biases: [{ verb: 'kick', until: CALM + HOUR, strength: 2 }],
        },
      },
      tock: 1115,
      tockState: { idleUntil: CALM + HOUR, nextWarn: CALM + HOUR },
      entities: [RIVER, LEVER, { id: 'ball', type: 'ball', x: 1700 }],
    });
    // Once Pip is on its way, Tock finds the Kith it escorts is across the river.
    const going = run(start, never, 1_000).world;
    expect(mindOf(going, 'pip').act?.verb).toBe('kick');
    const tock = going.entities.tock!;
    const escorting = {
      ...going,
      entities: {
        ...going.entities,
        tock: {
          ...tock,
          state: {
            ...tockOf(going),
            nextWarn: 0,
            task: { kind: 'escort', kith: 'ann', until: CALM + HOUR },
          },
        },
      },
    };
    const { world, events } = run(escorting, saidIt('bridge!'), 10_000);
    expect(bridge(world)).toBe(true);
    expect(events.filter((e) => e.type === 'warned')).toEqual([]);
  });

  it('off a hazard they go for, and not again for a while', () => {
    const start = garden({
      kith: {
        pip: {
          x: 600,
          biases: [{ verb: 'poke', until: CALM + HOUR, strength: 2 }],
        },
      },
      entities: [{ id: 'hive', type: 'hive', x: 1000 }],
    });
    const { world, events } = run(start, never, MINUTE);
    expect(said(events, 'bees, no!')).toBe(1);
    expect(mindOf(world, 'pip').opinions.hive).toBeCloseTo(-0.12);
    const lexicon = lexiconOf(world, registry, 'pip');
    expect(lexicon.bees?.meaning).toBe('bees');
    expect(lexicon.no?.meaning).toBe('no');
  });
});

it('steps deterministically and round-trips', () => {
  const start = garden({
    kith: {
      ann: { x: 1500, needs: { hunger: 0.85 } },
      pip: { x: 600, needs: { cold: 0.7 } },
    },
    coins: 25,
    entities: [RIVER, LEVER, SHELTER, machine(1)],
  });
  const a = run(start, never, 20 * MINUTE).world;
  const b = run(start, never, 20 * MINUTE).world;
  const saved = serialiseWorld(a);
  expect(serialiseWorld(b)).toBe(saved);
  expect(serialiseWorld(deserialiseWorld(saved, registry))).toBe(saved);
});
