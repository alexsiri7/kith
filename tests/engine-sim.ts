import {
  DOCK_X,
  KITH_LANGUAGE,
  KITH_MIND,
  MIGRATIONS,
  registry,
  SEED_CAKE_PRICE,
} from '../packages/content/src/index.js';
import {
  catchUp,
  deserialiseWorld,
  fears,
  GAME_DAY_MS,
  GARDEN_TIME_SCALE,
  knows,
  nextFloat,
  seedStream,
  step,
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
/** legacy-sim's start, so both gardens see the same weather. */
const START = Date.UTC(2026, 9, 14, 9);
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

/**
 * legacy-sim's new world, imported as the prototype would have saved it:
 * its garden, with every Kith an egg that hatches at the start.
 */
function garden({ seed, kith, coins }: WorldSpec): World {
  let genetics = seedStream(seed, 'genetics');
  const rand = () => {
    const draw = nextFloat(genetics);
    genetics = draw.state;
    return draw.value;
  };
  const names = ['Pip', 'Moss'];
  const eggs = Array.from({ length: kith }, (_, i) => ({
    id: `kith-${i + 1}`,
    name: names[i] ?? `K${i}`,
    stage: 'egg',
    hatchAt: START,
    born: null,
    dies: null,
    alive: true,
    health: 1,
    x: i === 0 ? 280 : i === 1 ? 380 : 300 + i * 40,
    // legacy-sim's newGenome.
    genome: {
      curiosity: rand(),
      agreeable: rand(),
      sociability: rand(),
      hardiness: rand(),
      learnRate: 0.7 + rand() * 0.7,
      syll: ['ba', 'mi', 'nu'],
    },
  }));
  const save = {
    v: 1,
    seed,
    scale: REAL,
    simTime: START,
    coins,
    presenceMs: 0,
    presenceCoins: 0,
    playerName: 'A',
    sel: eggs[0]?.id ?? null,
    kith: eggs,
    robot: { name: 'Tock', x: DOCK_X },
    items: [{ id: 'ball', type: 'ball', x: 330, born: START }],
    log: [],
    moments: [],
    dreams: [],
    pending: [],
    bridge: false,
  };
  return deserialiseWorld(JSON.stringify(save), registry, MIGRATIONS);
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
