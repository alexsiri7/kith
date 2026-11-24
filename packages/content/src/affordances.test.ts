import {
  aurasReaching,
  createEntity,
  createWorld,
  engage,
  GARDEN_TIME_SCALE,
  interact,
  lexiconOf,
  serialiseWorld,
  step,
  think,
  weatherAt,
  wish,
  type Actor,
  type Bond,
  type Command,
  type EntityInit,
  type Interaction,
  type Presence,
  type StepContext,
  type World,
} from '@kith/engine';
import { describe, expect, it } from 'vitest';
import { registry } from './registry.js';

const NOW = 50_000;
const pip: Actor = { kind: 'entity', id: 'pip' };
const player: Actor = { kind: 'player' };

function garden(seed: number, ...inits: EntityInit[]): World {
  const world = createWorld(seed);
  const entities = [
    { id: 'pip', type: 'kith', x: 0, state: { stage: 'adult' } },
    ...inits,
  ].map((init) => createEntity(registry, init));
  return {
    ...world,
    clock: { ...world.clock, simTime: NOW },
    entities: Object.fromEntries(entities.map((e) => [e.id, e])),
  };
}

function resolved(world: World, interaction: Interaction) {
  const result = interact(world, registry, interaction);
  if (!result.ok) throw new Error(result.reason);
  return result;
}

const stateOf = (world: World, id: string) =>
  world.entities[id]?.state as Record<string, unknown>;
const needsOf = (world: World) =>
  stateOf(world, 'pip').needs as Record<string, number>;

/** How often outcome `i` fires across seeds 0 to `runs - 1`. */
function rate(
  runs: number,
  i: number,
  world: (seed: number) => World,
  interaction: Interaction,
): number {
  let fired = 0;
  for (let seed = 0; seed < runs; seed++) {
    if (resolved(world(seed), interaction).outcomes[i]!.fired) fired++;
  }
  return fired / runs;
}

/** The first seed whose outcome `i` fires (or not), and its result. */
function firstWhere(
  fired: boolean,
  i: number,
  world: (seed: number) => World,
  interaction: Interaction,
) {
  for (let seed = 0; ; seed++) {
    const result = resolved(world(seed), interaction);
    if (result.outcomes[i]!.fired === fired) return result;
  }
}

describe('beehive poke', () => {
  const hive =
    (honey: number, anger = 0) =>
    (seed: number) =>
      garden(seed, {
        id: 'hive',
        type: 'beehive',
        x: 20,
        state: { honey, anger },
      });
  const poke: Interaction = { actor: pip, target: 'hive', verb: 'poke' };

  it('gives honey while there is any, and angers the bees', () => {
    const { world, events, outcomes } = firstWhere(false, 2, hive(2), poke);
    expect(stateOf(world, 'hive')).toMatchObject({ honey: 1, anger: 0.45 });
    expect(needsOf(world)).toMatchObject({ hunger: 0, bored: 0 });
    expect(events).toEqual([
      { type: 'gotHoney', actor: 'pip', target: 'hive' },
    ]);
    expect(outcomes[0]).toEqual({ chance: 1, fired: true, valence: 0.3 });

    const empty = firstWhere(false, 2, hive(0), poke);
    expect(stateOf(empty.world, 'hive')).toMatchObject({ honey: 0 });
    expect(needsOf(empty.world).hunger).toBe(0.3);
    expect(empty.outcomes[0]?.fired).toBe(false);
  });

  it('stings with a seeded chance that rises with anger', () => {
    const chance = (world: (seed: number) => World) =>
      resolved(world(0), poke).outcomes[2]?.chance;
    expect(chance(hive(2))).toBe(0.3);
    expect(chance(hive(0))).toBe(0.55);
    expect(chance(hive(2, 0.6))).toBeCloseTo(0.6);
    expect(chance(hive(0, 1))).toBe(1);
    expect(rate(2000, 2, hive(2), poke)).toBeCloseTo(0.3, 1);
    expect(rate(2000, 2, hive(0), poke)).toBeCloseTo(0.55, 1);
  });

  it('a sting hurts, scares, swarms and sends the Kith fleeing', () => {
    const { world, events, valence } = firstWhere(true, 2, hive(0), poke);
    const until = (ms: number) => NOW + ms;
    expect(stateOf(world, 'pip')).toMatchObject({
      health: 0.95,
      fleeing: { from: 'hive', until: until(8_000 * GARDEN_TIME_SCALE) },
    });
    expect(needsOf(world).fear).toBe(0.5);
    expect(stateOf(world, 'hive').swarm).toEqual({
      victim: 'pip',
      until: until(6_000 * GARDEN_TIME_SCALE),
    });
    expect(events).toEqual([{ type: 'stung', actor: 'pip', target: 'hive' }]);
    expect(valence).toBe(-0.7);
  });

  it('can be dry-run without changing the world', () => {
    const world = hive(2)(7);
    const before = serialiseWorld(world);
    const preview = resolved(world, poke);
    expect(serialiseWorld(world)).toBe(before);
    expect(preview.outcomes.map((o) => o.chance)).toEqual([1, 1, 0.3]);
    expect(resolved(world, poke)).toEqual(preview);
  });
});

describe('cactus poke', () => {
  const cactus = (seed: number) =>
    garden(seed, { id: 'cactus', type: 'cactus', x: 20 });
  const poke: Interaction = { actor: pip, target: 'cactus', verb: 'poke' };

  it('pricks 85% of the time', () => {
    expect(rate(2000, 0, cactus, poke)).toBeCloseTo(0.85, 1);
  });

  it('a prick hurts and scares', () => {
    const { world, events, valence } = firstWhere(true, 0, cactus, poke);
    expect(stateOf(world, 'pip').health).toBe(0.98);
    expect(needsOf(world).fear).toBe(0.3);
    expect(events).toEqual([
      { type: 'pricked', actor: 'pip', target: 'cactus' },
    ]);
    expect(valence).toBe(-0.55);
  });

  it('otherwise is mildly interesting', () => {
    const { world, events, valence } = firstWhere(false, 0, cactus, poke);
    expect(stateOf(world, 'pip').health).toBe(1);
    expect(needsOf(world).bored).toBe(0);
    expect(events).toEqual([]);
    expect(valence).toBe(0.05);
  });
});

describe('red mushroom eat', () => {
  it('is eaten and makes the Kith sick', () => {
    const world = garden(1, { id: 'm', type: 'mushroom-red', x: 5 });
    const result = resolved(world, { actor: pip, target: 'm', verb: 'eat' });
    expect(result.world.entities.m).toBeUndefined();
    expect(stateOf(result.world, 'pip')).toMatchObject({
      health: 0.92,
      sickUntil: NOW + 2 * 3_600_000,
    });
    expect(needsOf(result.world)).toMatchObject({ hunger: 0.35, fear: 0.3 });
    expect(result.events).toEqual([
      { type: 'ate', actor: 'pip', target: 'm' },
      { type: 'sick', actor: 'pip', target: 'm' },
    ]);
    expect(result.valence).toBe(-0.6);
  });
});

describe('top spin', () => {
  it('spins for eight seconds, for the player or a Kith', () => {
    const world = garden(1, { id: 'top', type: 'top', x: 5 });
    for (const actor of [player, pip]) {
      const spun = resolved(world, { actor, target: 'top', verb: 'spin' });
      expect(stateOf(spun.world, 'top').spinUntil).toBe(
        NOW + 8_000 * GARDEN_TIME_SCALE,
      );
      expect(spun.valence).toBe(0);
    }
  });
});

describe('lever use', () => {
  const world = garden(
    1,
    { id: 'river', type: 'river', x: 1240 },
    { id: 'lever', type: 'lever', x: 1135 },
  );
  const use = { type: 'use', entity: 'lever', verb: 'use' } as const;
  const ctx = { registry, presence: { watching: false }, live: true } as const;
  const bridge = (w: World) => stateOf(w, 'river').bridge;

  it('toggles the bridge zone when the player pulls it', () => {
    const down = step(world, 0, [use], ctx).world;
    expect(bridge(down)).toBe(true);
    expect(bridge(step(down, 0, [use], ctx).world)).toBe(false);
  });

  it('is not for Kith', () => {
    expect(
      interact(world, registry, { actor: pip, target: 'lever', verb: 'use' }),
    ).toEqual({ ok: false, reason: 'kith cannot use lever' });
  });
});

describe('food machine use', () => {
  it('drops a cake while it has stock', () => {
    let world = garden(1, { id: 'machine', type: 'food-machine', x: 1760 });
    const use: Interaction = { actor: player, target: 'machine', verb: 'use' };
    for (let i = 1; i <= 3; i++) {
      const used = resolved(world, i === 2 ? { ...use, actor: pip } : use);
      expect(used.valence).toBe(0);
      world = used.world;
      expect(world.entities[`cake-${i}`]).toMatchObject({
        type: 'cake',
        x: 1760,
      });
    }
    expect(stateOf(world, 'machine').stock).toBe(0);
    expect(interact(world, registry, use)).toEqual({
      ok: false,
      reason: 'food-machine cannot be used for use now',
    });
  });
});

const REAL = GARDEN_TIME_SCALE;
const HOUR = 3_600_000;
const away: Presence = { watching: false };
const live: StepContext = { registry, presence: away, live: true };

/** Steps the garden in one-second steps for `ms`, applying `commands` first. */
function run(world: World, ms: number, commands: Command[] = []): World {
  for (let t = 0; t < ms; t += 1000) {
    world = step(world, 1000, t === 0 ? commands : [], live).world;
  }
  return world;
}

/** Pip's needs after `ms` of drift, at whatever it chose to do meanwhile. */
function drifted(world: World, ms: number, presence: Presence = away) {
  return needsOf(think(world, registry, presence, 'pip', ms).world);
}

const withPip = (world: World, state: Record<string, unknown>): World => {
  const pip = world.entities.pip!;
  return {
    ...world,
    entities: {
      ...world.entities,
      pip: { ...pip, state: { ...(pip.state as object), ...state } },
    },
  };
};

describe('eating', () => {
  const eat = (target: string): Interaction => ({
    actor: pip,
    target,
    verb: 'eat',
  });

  it('uses up seed cake, a berry, honey or a brown mushroom, and relieves hunger', () => {
    for (const [type, hunger] of [
      ['cake', 0.45],
      ['berry', 0.25],
      ['honey', 0.3],
      ['mushroom-brown', 0.2],
    ] as const) {
      const world = withPip(
        garden(1, { id: 'food', type, x: 5, state: { born: NOW } }),
        { needs: { ...needsOf(garden(1)), hunger: 0.8 } },
      );
      const { world: fed, events, valence } = resolved(world, eat('food'));
      expect(fed.entities.food).toBeUndefined();
      expect(needsOf(fed).hunger).toBeCloseTo(0.8 - hunger);
      expect(events).toEqual([{ type: 'ate', actor: 'pip', target: 'food' }]);
      expect(valence).toBe(type === 'mushroom-brown' ? 0.15 : 0);
      const rotten = garden(1, {
        id: 'food',
        type,
        x: 5,
        state: { rotten: true },
      });
      expect(interact(rotten, registry, eat('food')).ok).toBe(false);
    }
  });

  it('takes a carrot once it is grown, and the slot grows another', () => {
    const slot = (growth: number) =>
      garden(1, { id: 'carrot', type: 'carrot', x: 5, state: { growth } });
    expect(interact(slot(0.9), registry, eat('carrot')).ok).toBe(false);
    const { world } = resolved(slot(1), eat('carrot'));
    expect(stateOf(world, 'carrot').growth).toBe(0);
    expect(needsOf(world).hunger).toBe(0);
  });

  it('takes a berry from a bush while it has any', () => {
    const bush = (berries: number) =>
      garden(1, {
        id: 'bush',
        type: 'berry-bush',
        x: 5,
        state: { berries },
      });
    const { world } = resolved(bush(2), eat('bush'));
    expect(stateOf(world, 'bush').berries).toBe(1);
    expect(needsOf(world).hunger).toBeCloseTo(0.05);
    expect(interact(bush(0), registry, eat('bush')).ok).toBe(false);
  });
});

describe('hand-feeding', () => {
  const hungry = (world: World) =>
    withPip(world, { needs: { ...needsOf(world), hunger: 0.8 } });
  const bondOf = (world: World) => stateOf(world, 'pip').player as Bond;
  const eatCake: Interaction = { actor: pip, target: 'cake', verb: 'eat' };
  const handed = (type = 'cake') =>
    run(hungry(garden(1, { id: 'cake', type, x: 200 })), 1000, [
      { type: 'drag', entity: 'cake', x: 120 },
      { type: 'drag', entity: 'cake', x: 40 },
      { type: 'place', entity: 'cake', x: 40 },
    ]);

  it.each(['cake', 'berry', 'honey', 'mushroom-brown', 'mushroom-red'])(
    'warms a Kith that eats %s the player put down to the player',
    (type) => {
      const world = handed(type);
      expect(world.entities.cake).toMatchObject({ x: 40 });
      const { world: fed } = resolved(world, eatCake);
      expect(bondOf(fed).affection).toBeCloseTo(bondOf(world).affection + 0.03);
      expect(bondOf(fed).trust).toBeCloseTo(bondOf(world).trust + 0.02);
    },
  );

  it('leaves the bond as it is for food not given by hand lately', () => {
    const cake = (byHandUntil: number) =>
      hungry(
        garden(1, { id: 'cake', type: 'cake', x: 5, state: { byHandUntil } }),
      );
    expect(handed().entities.cake?.state).toMatchObject({
      byHandUntil: NOW + 1000 + 120_000 * REAL,
    });
    for (const world of [cake(0), cake(NOW)]) {
      const { world: fed } = resolved(world, eatCake);
      expect(bondOf(fed)).toEqual(bondOf(world));
    }
  });
});

describe('player taps', () => {
  const tap = (target: string): Interaction => ({
    actor: player,
    target,
    verb: 'use',
  });
  const hive = (honey: number) =>
    garden(1, { id: 'hive', type: 'beehive', x: 20, state: { honey } });

  it('angers the hive, and shakes down a drop of honey while it has any', () => {
    const { world } = resolved(hive(2), tap('hive'));
    expect(stateOf(world, 'hive')).toMatchObject({ honey: 1, anger: 0.5 });
    expect(world.entities['honey-1']).toMatchObject({
      type: 'honey',
      x: 60,
      state: { born: NOW },
    });
    const empty = resolved(hive(0), tap('hive')).world;
    expect(stateOf(empty, 'hive')).toMatchObject({ honey: 0, anger: 0.5 });
    expect(empty.entities['honey-1']).toBeUndefined();
  });

  it('sends the squirrel up its tree', () => {
    let day = 0;
    while (weatherAt(1, day).night || weatherAt(1, day + 2000).night) {
      day += HOUR;
    }
    const base = garden(
      1,
      { id: 'tree', type: 'tree', x: 380 },
      { id: 'squirrel', type: 'squirrel', x: 300 },
    );
    const world = { ...base, clock: { ...base.clock, simTime: day } };
    expect(run(world, 1000).entities.squirrel?.state).toMatchObject({
      hidden: false,
    });
    const tapped = run(world, 1000, [
      { type: 'use', entity: 'squirrel', verb: 'use' },
    ]);
    // The step's second passes before its commands apply.
    expect(tapped.entities.squirrel).toMatchObject({
      x: 380,
      state: { hidden: true, hiddenUntil: day + 1000 + 20_000 * REAL },
    });
  });

  it('lets the player touch the cactus, which changes nothing', () => {
    const world = garden(1, { id: 'cactus', type: 'cactus', x: 20 });
    expect(resolved(world, tap('cactus')).world).toEqual(world);
  });

  it('are the player’s alone', () => {
    const world = garden(
      1,
      { id: 'hive', type: 'beehive', x: 20 },
      { id: 'squirrel', type: 'squirrel', x: 300 },
      { id: 'cactus', type: 'cactus', x: 40 },
    );
    for (const target of ['hive', 'squirrel', 'cactus']) {
      expect(
        interact(world, registry, { actor: pip, target, verb: 'use' }).ok,
      ).toBe(false);
    }
  });
});

describe('ball', () => {
  const motionOf = (world: World) => {
    const { vx, h, vh } = stateOf(world, 'ball');
    return { vx, h, vh } as { vx: number; h: number; vh: number };
  };
  const kick = (power: number): Command => ({
    type: 'kick',
    target: 'ball',
    dir: 1,
    power,
  });

  it('flies when kicked, bounces, and rolls to rest', () => {
    const world = garden(1, { id: 'ball', type: 'ball', x: 300 });
    const flying = run(world, 1000, [kick(30)]);
    expect(motionOf(flying).h).toBeGreaterThan(0);
    const rested = run(flying, 120_000);
    expect(motionOf(rested)).toEqual({ vx: 0, h: 0, vh: 0 });
    expect(rested.entities.ball!.x).toBeGreaterThan(400);
  });

  it('kicked into the river with the bridge up, floats to the bank', () => {
    const world = garden(
      1,
      { id: 'river', type: 'river', x: 1240 },
      { id: 'ball', type: 'ball', x: 1100 },
    );
    const ashore = run(world, 120_000, [kick(20)]);
    expect(motionOf(ashore)).toEqual({ vx: 0, h: 0, vh: 0 });
    // The river spans [1180, 1300]; the ball lands in it and drifts back out.
    expect(ashore.entities.ball!.x).toBeLessThan(1180);
    expect(ashore.entities.ball!.x).toBeGreaterThanOrEqual(1180 - 14);
  });

  it('relieves a Kith’s boredom at play, which ends with a kick', () => {
    const world = garden(1, { id: 'ball', type: 'ball', x: 5 });
    const play: Interaction = { actor: pip, target: 'ball', verb: 'play' };
    const engaged = engage(world, registry, play, HOUR / 10);
    if (!engaged.ok) throw new Error(engaged.reason);
    expect(needsOf(engaged.world).bored).toBeCloseTo(0.3 - 0.12);
    const { vx, h, vh } = motionOf(resolved(world, play).world);
    expect(Math.abs(vx)).toBeGreaterThanOrEqual(60 / REAL);
    expect(Math.abs(vx)).toBeLessThanOrEqual(130 / REAL);
    expect({ h, vh }).toEqual({ h: 0, vh: 0 });
  });
});

describe('a game of catch', () => {
  const play: Interaction = { actor: pip, target: 'ball', verb: 'play' };
  const ball = (catchUntil = 0) =>
    garden(1, { id: 'ball', type: 'ball', x: 5, state: { catchUntil } });
  const paid = (world: World) => {
    const after = resolved(world, play).world;
    return { coins: after.player.coins - world.player.coins, after };
  };

  it('starts with the player’s kick', () => {
    const kicked = run(ball(), 1000, [
      { type: 'kick', target: 'ball', dir: 1, power: 30 },
    ]);
    expect(stateOf(kicked, 'ball').catchUntil).toBe(NOW + 1000 + 75_000 * REAL);
  });

  it('pays 2 once a Kith plays after the player’s kick, once', () => {
    const first = paid(ball(NOW + 1));
    expect(first.coins).toBe(2);
    expect(paid(first.after).coins).toBe(0);
  });

  it('pays nothing without the player’s kick, or once it is long past', () => {
    expect(paid(ball()).coins).toBe(0);
    expect(paid(ball(NOW)).coins).toBe(0);
  });
});

describe('doll', () => {
  const lonely = { needs: { ...needsOf(garden(1)), lonely: 0.5, tired: 0.5 } };

  it('relieves loneliness and fear while hugged', () => {
    const world = withPip(garden(1, { id: 'doll', type: 'doll', x: 5 }), {
      needs: { ...needsOf(garden(1)), lonely: 0.5, fear: 0.5 },
    });
    const engaged = engage(
      world,
      registry,
      { actor: pip, target: 'doll', verb: 'hug' },
      HOUR / 10,
    );
    if (!engaged.ok) throw new Error(engaged.reason);
    expect(needsOf(engaged.world)).toMatchObject({
      lonely: expect.closeTo(0.5 - 0.035),
      fear: expect.closeTo(0.5 - 0.04),
    });
  });

  it('halves loneliness growing beside it while the player is away', () => {
    const asleep = { ...lonely, asleep: true };
    const alone = withPip(garden(1), asleep);
    const hugging = withPip(
      garden(1, { id: 'doll', type: 'doll', x: 40 }),
      asleep,
    );
    const grown = (world: World, presence?: Presence) =>
      drifted(world, HOUR, presence).lonely! - 0.5;
    expect(grown(hugging)).toBeCloseTo(grown(alone) / 2);
    const watched: Presence = { watching: true, cameraX: 0, handX: 2000 };
    expect(grown(hugging, watched)).toBeCloseTo(grown(alone, watched));
  });

  it('is carried to bed by a tired Kith resting in a shelter', () => {
    const tired = withPip(
      garden(
        1,
        { id: 'doll', type: 'doll', x: 20 },
        { id: 'shelter', type: 'shelter', x: 80 },
      ),
      { needs: { ...needsOf(garden(1)), tired: 0.6 } },
    );
    const wished = wish(tired, registry, 'pip', [
      { verb: 'rest-in', target: 'shelter' },
    ]);
    const setOut = run(wished, 1000);
    expect(setOut.entities.doll?.carriedBy).toBe('pip');
    const abed = run(setOut, 200_000);
    expect(stateOf(abed, 'pip').asleep).toBe(true);
    expect(Math.abs(abed.entities.pip!.x - 80)).toBeLessThan(14);
    expect(abed.entities.doll).not.toHaveProperty('carriedBy');
    expect(abed.entities.doll!.x).toBe(abed.entities.pip!.x);
  });
});

describe('top play', () => {
  it('relieves boredom faster while the top spins', () => {
    const world = garden(1, { id: 'top', type: 'top', x: 5 });
    const play: Interaction = { actor: pip, target: 'top', verb: 'play' };
    const engaged = engage(world, registry, play, HOUR / 10);
    if (!engaged.ok) throw new Error(engaged.reason);
    expect(needsOf(engaged.world).bored).toBeCloseTo(0.3 - 0.08);
    // Beside it while it spins, boredom falls a further 1 an hour.
    const spinning = resolved(world, { ...play, verb: 'spin' }).world;
    const extra = (asleep: boolean) =>
      drifted(withPip(spinning, { asleep }), HOUR / 10).bored! -
      drifted(withPip(world, { asleep }), HOUR / 10).bored!;
    expect(extra(false)).toBeCloseTo(-0.1);
    expect(extra(true)).toBeCloseTo(0);
  });
});

describe('shelter', () => {
  const shelter = (state: Record<string, unknown> = {}) =>
    garden(1, { id: 'shelter', type: 'shelter', x: 30, state });
  const rest: Interaction = { actor: pip, target: 'shelter', verb: 'rest-in' };

  it('is no place to rest while storm-damaged', () => {
    expect(interact(shelter({ damaged: true }), registry, rest)).toEqual({
      ok: false,
      reason: 'shelter cannot be used for rest-in now',
    });
    expect(interact(shelter(), registry, rest).ok).toBe(true);
  });

  it('sends a tired Kith that rests there to sleep', () => {
    const world = withPip(shelter(), {
      needs: { ...needsOf(garden(1)), tired: 0.6 },
    });
    const wished = wish(world, registry, 'pip', [
      { verb: 'rest-in', target: 'shelter' },
    ]);
    const rested = run(wished, 200_000);
    expect(stateOf(rested, 'pip').last).toMatchObject({ verb: 'rest-in' });
    expect(stateOf(rested, 'pip').asleep).toBe(true);
  });

  it('eases fear twice as fast within reach while it is sound', () => {
    const afraid = {
      asleep: true,
      needs: { ...needsOf(garden(1)), fear: 0.5 },
    };
    const eased = (world: World) => 0.5 - drifted(world, HOUR / 10).fear!;
    const open = eased(withPip(garden(1), afraid));
    expect(eased(withPip(shelter(), afraid))).toBeCloseTo(2 * open);
    expect(eased(withPip(shelter({ damaged: true }), afraid))).toBeCloseTo(
      open,
    );
  });
});

describe('music box', () => {
  const box = (playingUntil = 0) =>
    garden(1, {
      id: 'box',
      type: 'music-box',
      x: 300,
      state: { playingUntil },
    });
  const use: Interaction = { actor: player, target: 'box', verb: 'use' };

  it('plays for thirty seconds, and cannot be started again meanwhile', () => {
    const { world } = resolved(box(), use);
    expect(stateOf(world, 'box').playingUntil).toBe(NOW + 30_000 * REAL);
    expect(interact(world, registry, use).ok).toBe(false);
    expect(interact(world, registry, { ...use, actor: pip }).ok).toBe(false);
  });

  it('relieves the boredom of awake Kith in earshot, who dance', () => {
    const bored = { needs: { ...needsOf(garden(1)), bored: 0.5 } };
    const playing = withPip(box(NOW + HOUR), bored);
    const quiet = withPip(box(), bored);
    const lift = (world: World) =>
      drifted(world, HOUR / 10).bored! - drifted(quiet, HOUR / 10).bored!;
    expect(lift(playing)).toBeCloseTo(-0.06);
    expect(aurasReaching(playing, registry, 'pip')).toMatchObject([
      { id: 'box' },
    ]);
    const out = {
      ...playing,
      entities: {
        ...playing.entities,
        box: { ...playing.entities.box!, x: 381 },
      },
    };
    expect(aurasReaching(out, registry, 'pip')).toEqual([]);
    expect(lift(out)).toBeCloseTo(0);
    const asleep = { ...bored, asleep: true };
    expect(
      drifted(withPip(box(NOW + HOUR), asleep), HOUR / 10).bored! -
        drifted(withPip(box(), asleep), HOUR / 10).bored!,
    ).toBeCloseTo(0);
  });
});

describe('word board use', () => {
  const board = (seed: number) =>
    ({
      ...garden(seed, { id: 'board', type: 'word-board', x: 200 }),
      selectedKith: 'pip',
    }) satisfies World;
  const use: Interaction = { actor: player, target: 'board', verb: 'use' };
  const learned = (world: World) => lexiconOf(world, registry, 'pip').food;

  it('shows the selected Kith its next unknown word for twelve seconds', () => {
    const { world } = resolved(board(1), use);
    expect(stateOf(world, 'board')).toEqual({
      shown: 1,
      shownUntil: NOW + 12_000 * REAL,
    });
    expect(learned(world)).toMatchObject({ meaning: 'food' });
  });

  it('teaches a Kith that uses it itself more strongly', () => {
    const byKith = resolved(board(1), { ...use, actor: pip }).world;
    const byPlayer = resolved(board(1), use).world;
    expect(learned(byKith)!.strength).toBeGreaterThan(
      learned(byPlayer)!.strength,
    );
  });

  it('leaves the Kith no fonder of the board for using it', () => {
    expect(resolved(board(1), { ...use, actor: pip }).valence).toBe(0);
  });
});
