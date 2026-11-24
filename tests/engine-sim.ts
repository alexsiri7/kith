import {
  DOCK_X,
  KITH_LANGUAGE,
  KITH_MIND,
  registry,
  SEED_CAKE_PRICE,
  TREE_X,
} from '../packages/content/src/index.js';
import {
  catchUp,
  createEntity,
  createWorld,
  fears,
  GAME_DAY_MS,
  GARDEN_TIME_SCALE,
  gameTimeParts,
  knows,
  nextFloat,
  step,
  type EntityInit,
  type GameEvent,
  type Language,
  type Mind,
  type Presence,
  type World,
} from '../packages/engine/src/index.js';
import type {
  Activity,
  KithTally,
  LiveSession,
  ScenarioSim,
  WorldSpec,
} from '../packages/legacy-sim/src/scenarios/harness.js';

// The scenarios count real time, as the prototype did; the engine counts
// game time, GARDEN_TIME_SCALE times faster.
const REAL = GARDEN_TIME_SCALE;
/** legacy-sim's start, on the game clock, so both gardens see the same weather. */
const START = Date.UTC(2026, 9, 14, 9) * REAL;
/** The app steps a live garden at most 200 real ms at a time. */
const LIVE_STEP_REAL = 200;
const LIVE_STEP = LIVE_STEP_REAL * REAL;

type Kith = Mind & Language;

/**
 * The engine and content as a `ScenarioSim`. Nothing gives a Kith wishes
 * while the player is there: legacy-sim's rule-made wishes are the app's, and
 * the engine leaves wishes to the cortex, so no time counts as wishing.
 */
export const engineSim: ScenarioSim = {
  run(spec) {
    let world = garden(spec);
    const kith = Object.keys(world.entities).filter(
      (id) => world.entities[id]!.type === 'kith',
    );
    const events: Record<string, number> = {};
    const deaths = new Map<string, string>();
    const count = (happened: readonly GameEvent[]) => {
      for (const e of happened) {
        events[e.type] = (events[e.type] ?? 0) + 1;
        if (e.type === 'died') deaths.set(e.actor, e.cause);
      }
    };
    const activity: Record<Activity, number> = {
      resting: 0,
      playing: 0,
      wishing: 0,
      other: 0,
    };
    const away = catchUp(
      world,
      registry,
      world.clock.simTime + spec.days * REAL * GAME_DAY_MS,
    );
    world = away.world;
    count(away.events);
    if (spec.present) {
      world = visit(world, spec.present, (now, happened) => {
        count(happened);
        for (const id of kith) {
          const mind = kithOf(now, id);
          if (mind.alive) activity[activityOf(mind)] += LIVE_STEP_REAL;
        }
      });
    }
    return {
      kith: kith.map((id) => tally(kithOf(world, id), deaths.get(id))),
      tockSpent: (events.tockBought ?? 0) * SEED_CAKE_PRICE,
      meals: events.ate ?? 0,
      events,
      activity,
    };
  },
};

/** legacy-sim's new world: the same garden, Kith hatching at the start. */
function garden({ seed, kith, coins }: WorldSpec): World {
  let world = createWorld(seed);
  const { day } = gameTimeParts(START);
  const names = [
    'Pip',
    'Moss',
    ...Array.from({ length: kith }, (_, i) => `K${i}`),
  ];
  const inits: EntityInit[] = [];
  for (let i = 0; i < kith; i++) {
    let genome: Mind['genome'];
    [genome, world] = newGenome(world);
    inits.push({
      id: `kith-${i + 1}`,
      type: 'kith',
      x: i === 0 ? 280 : i === 1 ? 380 : 300 + i * 40,
      state: { name: names[i], stage: 'egg', hatchAt: START, genome },
    });
  }
  inits.push(
    { id: 'tock', type: 'tock', x: DOCK_X },
    { id: 'ball', type: 'ball', x: 330 },
    { id: 'shelter', type: 'shelter', x: 95 },
    ...[470, 515, 560].map((x, i) => ({
      id: `carrot-${i + 1}`,
      type: 'carrot',
      x,
      state: { growth: [1, 0.55, 0.2][i] },
    })),
    { id: 'berry-bush', type: 'berry-bush', x: 1520, state: { berries: 2 } },
    { id: 'beehive', type: 'beehive', x: 1060 },
    { id: 'tree', type: 'tree', x: TREE_X },
    { id: 'shade', type: 'shade', x: TREE_X },
    { id: 'squirrel', type: 'squirrel', x: TREE_X },
    { id: 'butterfly-1', type: 'butterfly', x: 700 },
    { id: 'butterfly-2', type: 'butterfly', x: 2150 },
    { id: 'lever', type: 'lever', x: 1135 },
    { id: 'word-board', type: 'word-board', x: 830 },
    { id: 'music-box', type: 'music-box', x: 970 },
    { id: 'food-machine', type: 'food-machine', x: 1760 },
    { id: 'cactus', type: 'cactus', x: 2090 },
    { id: 'flowers', type: 'flowers', x: 2250 },
    { id: 'river', type: 'river', x: 1240 },
  );
  return {
    ...world,
    clock: { ...world.clock, simTime: START },
    entities: Object.fromEntries(
      inits.map((init) => [init.id, createEntity(registry, init)]),
    ),
    // Today's allowance and presence count as already paid, as in legacy-sim.
    player: {
      ...world.player,
      coins,
      allowanceDay: day,
      presence: { day, ms: 0, coins: 0 },
    },
  };
}

/** legacy-sim's newGenome, from the world's genetics stream. */
function newGenome(world: World): [Mind['genome'], World] {
  let { genetics } = world.rng;
  const rand = () => {
    const draw = nextFloat(genetics);
    genetics = draw.state;
    return draw.value;
  };
  const genome = {
    curiosity: rand(),
    agreeable: rand(),
    sociability: rand(),
    hardiness: rand(),
    learnRate: 0.7 + rand() * 0.7,
  };
  return [genome, { ...world, rng: { ...world.rng, genetics } }];
}

function visit(
  world: World,
  session: LiveSession,
  eachStep: (world: World, events: readonly GameEvent[]) => void,
): World {
  const presence: Presence = {
    watching: true,
    cameraX: session.hand.x,
    handX: session.hand.x,
  };
  for (let t = 0; t < session.minutes * 60e3 * REAL; t += LIVE_STEP) {
    const result = step(world, LIVE_STEP, [], {
      registry,
      presence,
      live: true,
    });
    world = result.world;
    eachStep(world, result.events);
  }
  return world;
}

function kithOf(world: World, id: string): Kith {
  return world.entities[id]!.state as Kith;
}

/** Chasing critters is play here: the prototype's Kith chased them only when they wished to. */
function activityOf(mind: Mind): Activity {
  const verb = mind.asleep ? 'sleep' : mind.act?.verb;
  if (verb === 'sleep' || verb === 'rest-in') return 'resting';
  if (verb === 'play' || verb === 'spin' || verb === 'chase') return 'playing';
  return 'other';
}

function tally(mind: Kith, cause: string | undefined): KithTally {
  return {
    cause: cause ?? null,
    avoidsRiver: fears(mind, KITH_MIND, 'river'),
    words: Object.keys(mind.lexicon).filter((word) =>
      knows(mind.lexicon, word, KITH_LANGUAGE),
    ).length,
    opinions: { ...mind.opinions },
  };
}
