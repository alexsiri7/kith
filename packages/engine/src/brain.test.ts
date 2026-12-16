import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { AffordanceDef } from './affordance.js';
import { aurasReaching } from './aura.js';
import {
  aims,
  attend,
  biasApplies,
  decide,
  feedback,
  intend,
  mindOf,
  steeringBias,
  think,
  wish,
} from './brain.js';
import type { Command } from './command.js';
import { createEntity, type EntityInit, type EntityType } from './entity.js';
import type { GameEvent } from './event.js';
import {
  mindShape,
  type Act,
  type Bias,
  type Mind,
  type MindDef,
} from './mind.js';
import { createRegistry } from './registry.js';
import { step, type Presence, type StepContext } from './step.js';
import type { Target } from './target.js';
import { weatherAt, type Weather } from './weather.js';
import { createWorld, type World } from './world.js';

const HOUR = 3_600_000;
const NOW = 100_000;

const mind: MindDef = {
  needs: {
    hunger: {
      awake: 0.1,
      asleep: 0.05,
      genome: { trait: 'hardiness', base: 1.2, per: -0.4 },
      stage: { baby: 2 },
    },
    bored: { awake: 0.1, asleep: 0 },
    lonely: {
      awake: 0.1,
      asleep: 0.1,
      watched: { far: 0.02, nearHand: -0.4, within: 100 },
    },
    fear: { awake: -0.5, asleep: -0.5 },
    tired: { awake: 0.05, asleep: -0.2 },
  },
  health: {
    harm: [{ need: 'hunger', above: 0.85, perHour: 0.5 }],
    heal: { perHour: 0.1, below: { hunger: 0.6 } },
  },
  movement: {
    speed: { baby: 5 },
    defaultSpeed: 10,
    slow: [{ need: 'fear', above: 0.9, factor: 0.5 }],
    sickFactor: 0.5,
    arriveWithin: 14,
    bounds: [0, 2000],
    fleeDistance: 200,
    bank: { stop: 8, climbOut: 14 },
  },
  sleep: {
    fallAsleepAbove: { tired: 0.92 },
    wake: { below: { tired: 0.06 }, above: { fear: 0.6 } },
  },
  attention: {
    range: 500,
    attend: 3,
    curiosity: 0.3,
    distance: 1 / 2500,
    avoidBelow: -0.35,
  },
  decision: { noise: {}, defaultNoise: 0, pursueMs: 60_000 },
  activities: {
    idle: { base: 0.05, ms: [10_000, 10_000] },
    wander: { base: 0.08, curiosity: 0.1, range: 400, ms: [20_000, 20_000] },
    sleep: { whenAbove: { tired: 0.45 } },
    approach: { ms: 30_000, relief: { lonely: -0.3 } },
  },
  instincts: {
    hunger: { eat: { food: 0.4 } },
    bored: { poke: { plant: 0.3 } },
    lonely: { approach: { player: 0.45 } },
  },
  learning: {
    rate: 0.3,
    minNeed: 0.2,
    gain: 4,
    range: [-0.3, 1],
    values: [-0.5, 1.2],
    skill: { learned: 0.5, unlearned: 0.15 },
  },
  zoneFear: { base: 0.35, curiosity: 0.3 },
  feedback: {
    windowMs: 60_000,
    rate: 0.3,
    tickle: {
      reward: 0.6,
      needs: { bored: -0.1 },
      comfort: { when: { fear: 0.4 }, needs: { fear: -0.3 } },
    },
    scold: {
      reward: -0.7,
      needs: { fear: 0.15 },
      opinion: -0.25,
      zone: { within: 90, opinion: -0.15 },
    },
  },
  biases: {
    wish: { ms: HOUR, strength: 0.5 },
    cortex: { ms: 60_000, strength: 1.5 },
  },
};

const eat: AffordanceDef = {
  verb: 'eat',
  actors: ['kith'],
  approach: 'touch',
  outcomes: [
    {
      effects: [
        { kind: 'remove' },
        { kind: 'need', need: 'hunger', delta: -0.5 },
      ],
      valence: 0.5,
    },
  ],
};

const poke: AffordanceDef = {
  verb: 'poke',
  actors: ['kith'],
  approach: 'touch',
  outcomes: [
    {
      effects: [{ kind: 'need', need: 'fear', delta: 0.3 }],
      valence: -0.6,
    },
  ],
};

const kith: EntityType = {
  id: 'kith',
  category: 'kith',
  state: z.object({
    ...mindShape,
    needs: z
      .object({
        hunger: z.number(),
        bored: z.number(),
        lonely: z.number(),
        fear: z.number(),
        tired: z.number(),
      })
      .default({ hunger: 0.3, bored: 0.3, lonely: 0.3, fear: 0, tired: 0.2 }),
  }),
  body: { w: 24, h: 28 },
  perception: { salience: 1, moving: true },
  affordances: [],
  mind,
  sprite: 'kith',
};

const thing = (
  id: string,
  category: EntityType['category'],
  affordances: AffordanceDef[],
): EntityType => ({
  id,
  category,
  state: z.object({}),
  body: { w: 10, h: 10 },
  perception: { salience: 0.5 },
  affordances,
  sprite: id,
});

const pond: EntityType = {
  id: 'pond',
  category: 'terrain',
  state: z.object({ bridge: z.boolean().default(false) }),
  body: { w: 100, h: 20 },
  perception: { salience: 0.5 },
  affordances: [],
  zone: {
    kind: 'hazard',
    passableWhen: 'bridge',
    fallIn: {
      effects: [
        { kind: 'need', need: 'fear', delta: 0.6 },
        { kind: 'emit', event: 'fellIn' },
      ],
      valence: -0.4,
      ms: 5_000,
      continuous: [{ kind: 'need', need: 'hunger', delta: 0.01 }],
    },
  },
  sprite: 'pond',
};

const registry = createRegistry({
  types: [
    kith,
    thing('apple', 'food', [eat]),
    thing('nettle', 'plant', [poke]),
    pond,
  ],
  needs: ['hunger', 'bored', 'lonely', 'fear', 'tired'],
  meanings: [],
  verbs: ['eat', 'poke'],
});

const away: Presence = { watching: false };

function garden(
  pip: Partial<Mind> & { readonly x?: number } = {},
  ...inits: EntityInit[]
): World {
  const { x = 1000, ...state } = pip;
  const world = createWorld(7);
  const entities = [{ id: 'pip', type: 'kith', x, state }, ...inits].map(
    (init) => createEntity(registry, init),
  );
  return {
    ...world,
    clock: { ...world.clock, simTime: NOW },
    entities: Object.fromEntries(entities.map((e) => [e.id, e])),
    selectedKith: 'pip',
  };
}

const needs = (levels: Partial<Record<string, number>>) => ({
  hunger: 0,
  bored: 0,
  lonely: 0,
  fear: 0,
  tired: 0,
  ...levels,
});

function run(
  world: World,
  ms: number,
  dtMs = 1000,
  presence: Presence = away,
  commands: readonly Command[] = [],
) {
  const ctx: StepContext = { registry, presence, live: true };
  const events: GameEvent[] = [];
  for (let t = 0; t < ms; t += dtMs) {
    const result = step(world, dtMs, t === 0 ? commands : [], ctx);
    world = result.world;
    events.push(...result.events);
  }
  return { world, events };
}

const at = (world: World, id = 'pip') => world.entities[id]!.x;

describe('a mind', () => {
  it('must name known needs and verbs and have the state it thinks with', () => {
    const create = () =>
      createRegistry({
        types: [
          {
            ...kith,
            state: z.object({ needs: z.object({}).default({}) }),
            mind: {
              ...mind,
              instincts: {
                thirst: { drink: { food: 1 } },
                hunger: { eat: { fruit: 1 } as Record<string, number> },
              },
            },
          },
        ],
        needs: ['hunger', 'bored', 'lonely', 'fear', 'tired'],
        meanings: [],
        verbs: ['eat'],
      });
    for (const problem of [
      'type "kith" mind uses unknown need "thirst"',
      'type "kith" mind has an instinct for unknown verb "drink"',
      'type "kith" mind has an instinct for unknown category "fruit"',
      'type "kith" mind drifts need "hunger", which its state lacks',
    ]) {
      expect(create).toThrow(problem);
    }
  });
});

describe('needs', () => {
  it('drift by the hour, scaled by genome and stage', () => {
    const genome = {
      curiosity: 0.5,
      hardiness: 1,
      sociability: 0.5,
      learnRate: 1,
      agreeable: 0.5,
    };
    const world = garden({
      stage: 'baby',
      genome,
      needs: needs({ hunger: 0.1 }),
    });
    const later = think(world, registry, away, 'pip', HOUR).world;
    // 0.1 an hour × (1.2 − 0.4 × hardiness) × 2 for a baby.
    expect(mindOf(later, 'pip').needs.hunger).toBeCloseTo(0.1 + 0.16);
    expect(mindOf(later, 'pip').needs.bored).toBeCloseTo(0.1);
  });

  it('use the watched rates near the player’s hand', () => {
    const world = garden({
      asleep: true,
      needs: needs({ lonely: 0.5, tired: 0.5 }),
    });
    const near = { watching: true, cameraX: 0, handX: 1050 } as const;
    const far = { ...near, handX: 1500 };
    const lonely = (presence: Presence) =>
      mindOf(think(world, registry, presence, 'pip', HOUR / 10).world, 'pip')
        .needs.lonely;
    expect(lonely(near)).toBeCloseTo(0.5 - 0.04);
    expect(lonely(far)).toBeCloseTo(0.5 + 0.002);
    expect(lonely(away)).toBeCloseTo(0.5 + 0.01);
  });

  it('wear health down while starving until the Kith dies of it', () => {
    const world = garden({ health: 0.2, needs: needs({ hunger: 0.9 }) });
    const { world: dead, events } = run(world, HOUR, 60_000);
    expect(mindOf(dead, 'pip').alive).toBe(false);
    expect(events).toContainEqual({
      type: 'died',
      actor: 'pip',
      cause: 'hunger',
    });
    const healed = think(
      garden({ health: 0.5, needs: needs({ hunger: 0.3 }) }),
      registry,
      away,
      'pip',
      HOUR,
    ).world;
    expect(mindOf(healed, 'pip').health).toBeCloseTo(0.6);
  });
});

describe('attention', () => {
  it('scores need relevance, opinion, novelty and distance', () => {
    const world = garden(
      { needs: needs({ hunger: 0.8 }), opinions: { nettle: 0.2 } },
      { id: 'apple', type: 'apple', x: 1100 },
      { id: 'nettle', type: 'nettle', x: 1100 },
    );
    const [apple, nettle] = attend(world, registry, 'pip');
    // 0.8 × 0.4 + no opinion + novelty 0.3 × 0.5 − 100 / 2500
    expect(apple).toMatchObject({ id: 'apple', verbs: ['eat'] });
    expect(apple!.score).toBeCloseTo(0.32 + 0.15 - 0.04);
    // No boredom to relieve, an opinion of 0.2 and no novelty.
    expect(nettle!.score).toBeCloseTo(0.2 - 0.04);
  });

  it('ignores what it thinks badly of and what lies past a feared zone', () => {
    const world = garden(
      { opinions: { nettle: -0.5 } },
      { id: 'nettle', type: 'nettle', x: 1100 },
      { id: 'apple', type: 'apple', x: 1300 },
      { id: 'pond', type: 'pond', x: 1150 },
    );
    expect(attend(world, registry, 'pip').map((a) => a.id)).toEqual(['apple']);
    const afraid = garden(
      { opinions: { pond: -0.6 } },
      { id: 'apple', type: 'apple', x: 1300 },
      { id: 'pond', type: 'pond', x: 1150 },
    );
    expect(attend(afraid, registry, 'pip')).toEqual([]);
  });

  it('remembers where it last saw things out of range', () => {
    const world = garden(
      { memory: { apple: 1400 } },
      { id: 'apple', type: 'apple', x: 1900 },
    );
    expect(attend(world, registry, 'pip')).toMatchObject([
      { id: 'apple', x: 1400 },
    ]);
  });
});

describe('decision', () => {
  it('sums need × value, opinion and biases, and keeps the best four', () => {
    const world = garden(
      {
        needs: needs({ hunger: 0.5, bored: 0.5, lonely: 0.5 }),
        opinions: { nettle: 0.1 },
        biases: [{ verb: 'poke', until: NOW + 1, strength: 0.4 }],
      },
      { id: 'apple', type: 'apple', x: 1100 },
      { id: 'nettle', type: 'nettle', x: 1100 },
    );
    const presence = { watching: true, cameraX: 0, handX: 900 } as const;
    const { options } = decide(world, registry, 'pip', presence);
    const score = (verb: string) =>
      options.find((option) => option.verb === verb)!.score;
    expect(score('poke')).toBeCloseTo(0.5 * 0.3 + 0.1 + 0.4);
    expect(score('eat')).toBeCloseTo(0.5 * 0.4);
    expect(score('approach')).toBeCloseTo(0.5 * 0.45);
    expect(score('wander')).toBeCloseTo(0.08 + 0.1 * 0.5);
    expect(options.map((o) => o.verb)).toEqual([
      'poke',
      'approach',
      'eat',
      'wander',
      'idle',
    ]);
    const chosen = mindOf(run(world, 1000, 1000, presence).world, 'pip');
    expect(chosen.act).toMatchObject({ verb: 'poke', need: 'hunger' });
    expect(chosen.lastScores.map((s) => [s.verb, s.target])).toEqual([
      ['poke', 'nettle'],
      ['approach', 'player'],
      ['eat', 'apple'],
      ['wander', null],
    ]);
  });

  it('offers the hand only when no feared zone lies on the way', () => {
    const lonely = (opinion: number) =>
      garden(
        { needs: needs({ lonely: 0.8 }), opinions: { pond: opinion } },
        { id: 'pond', type: 'pond', x: 1100 },
      );
    const presence = { watching: true, cameraX: 0, handX: 1300 } as const;
    const verbs = (world: World) =>
      decide(world, registry, 'pip', presence).options.map((o) => o.verb);
    expect(verbs(lonely(0))).toContain('approach');
    expect(verbs(lonely(-0.6))).not.toContain('approach');
  });

  it('adds noise from the behaviour stream that grows with youth', () => {
    const noisy: MindDef = {
      ...mind,
      decision: { ...mind.decision, noise: { baby: 0.35 } },
    };
    const noisyRegistry = createRegistry({
      types: [{ ...kith, mind: noisy }],
      needs: ['hunger', 'bored', 'lonely', 'fear', 'tired'],
      meanings: [],
      verbs: ['eat', 'poke'],
    });
    const scores = (stage: string, seed: number) => {
      const world = { ...garden({ stage }), rng: createWorld(seed).rng };
      return decide(world, noisyRegistry, 'pip', away).options.map(
        (o) => o.score,
      );
    };
    expect(scores('adult', 1)).toEqual(scores('adult', 2));
    expect(scores('baby', 1)).not.toEqual(scores('baby', 2));
    expect(scores('baby', 1)).toEqual(scores('baby', 1));
  });
});

describe('learning', () => {
  it('values a verb on a category by how much it relieved each need', () => {
    const world = garden(
      { needs: needs({ hunger: 0.8 }) },
      { id: 'apple', type: 'apple', x: 1050 },
    );
    const { world: fed, events } = run(world, 20_000);
    const pip = mindOf(fed, 'pip');
    expect(fed.entities.apple).toBeUndefined();
    expect(pip.opinions.apple).toBeCloseTo(0.5);
    // Relief 0.5 × gain 4 is clamped to 1: 0.4 + 0.3 × 1 × 0.8.
    expect(pip.values.hunger?.eat?.food).toBeCloseTo(0.64);
    expect(pip.skills).toEqual(['hunger:eat:food']);
    expect(events).toContainEqual({
      type: 'learnedSkill',
      actor: 'pip',
      skill: 'hunger:eat:food',
    });
    expect(pip.last).toMatchObject({
      verb: 'eat',
      type: 'apple',
      category: 'food',
    });
  });

  it('turns an outcome’s valence into an opinion of the type', () => {
    const world = garden(
      {
        needs: needs({ bored: 0.9 }),
        genome: {
          curiosity: 0.5,
          hardiness: 0.5,
          sociability: 0.5,
          agreeable: 0.5,
          learnRate: 0.5,
        },
      },
      { id: 'nettle', type: 'nettle', x: 1020 },
    );
    const { world: stung } = run(world, 5_000);
    expect(mindOf(stung, 'pip').opinions.nettle).toBeCloseTo(-0.6 * 0.5);
  });

  it('takes a tickle or scold as feedback on the current or just-ended act', () => {
    const act = {
      verb: 'poke',
      target: { kind: 'entity', id: 'nettle' },
      type: 'nettle',
      category: 'plant',
      need: 'bored',
      before: needs({ bored: 0.5 }),
      until: NOW + 10_000,
      tx: 1100,
      engagedUntil: null,
      done: false,
    } as const;
    const world = garden(
      { act, needs: needs({ bored: 0.5 }) },
      { id: 'nettle', type: 'nettle', x: 1100 },
    );
    const tickled = mindOf(
      feedback(world, registry, 'pip', 'tickle').world,
      'pip',
    );
    expect(tickled.values.bored?.poke?.plant).toBeCloseTo(0.3 + 0.6 * 0.3);
    expect(tickled.needs.bored).toBeCloseTo(0.4);
    const scolded = mindOf(
      feedback(world, registry, 'pip', 'scold').world,
      'pip',
    );
    expect(scolded.values.bored?.poke?.plant).toBeCloseTo(0.3 - 0.7 * 0.3);
    expect(scolded.opinions.nettle).toBeCloseTo(-0.25);
    expect(scolded.act?.done).toBe(true);
    expect(scolded.needs.fear).toBeCloseTo(0.15);
    const ended = garden({
      last: {
        verb: 'idle',
        type: null,
        category: 'self',
        need: 'bored',
        end: NOW - 70_000,
      },
    });
    expect(
      mindOf(feedback(ended, registry, 'pip', 'tickle').world, 'pip').values,
    ).toEqual({});
  });

  it('forgets a skill whose value falls below the threshold', () => {
    const world = garden({
      values: { bored: { idle: { self: 0.2 } } },
      skills: ['bored:idle:self'],
      last: {
        verb: 'idle',
        type: null,
        category: 'self',
        need: 'bored',
        end: NOW,
      },
    });
    const { world: scolded, events } = feedback(
      world,
      registry,
      'pip',
      'scold',
    );
    expect(mindOf(scolded, 'pip').skills).toEqual([]);
    expect(events).toEqual([
      { type: 'unlearnedSkill', actor: 'pip', skill: 'bored:idle:self' },
    ]);
  });

  it('thinks worse of a zone it is scolded near', () => {
    const world = garden({ x: 1050 }, { id: 'pond', type: 'pond', x: 1150 });
    const scolded = feedback(world, registry, 'pip', 'scold').world;
    expect(mindOf(scolded, 'pip').opinions.pond).toBeCloseTo(-0.15);
  });
});

describe('biases', () => {
  it('lets a cortex intent tip a choice for a while, never past safety', () => {
    const world = garden(
      { needs: needs({ hunger: 0.6 }) },
      { id: 'apple', type: 'apple', x: 1100 },
      { id: 'nettle', type: 'nettle', x: 1100 },
    );
    const intent: Command = {
      type: 'cortexIntent',
      kith: 'pip',
      verb: 'poke',
      target: { kind: 'entity', id: 'nettle' },
    };
    const choice = (w: World, commands: readonly Command[] = []) =>
      mindOf(run(w, 1000, 1000, away, commands).world, 'pip').act?.verb;
    expect(choice(world)).toBe('eat');
    expect(choice(world, [intent])).toBe('poke');
    const dozing = garden({ asleep: true, needs: needs({ tired: 0.5 }) });
    expect(
      mindOf(run(dozing, 1000, 1000, away, [intent]).world, 'pip'),
    ).toMatchObject({
      asleep: true,
      act: null,
    });
  });

  it('scopes a cortex intent to the entity or zone it names', () => {
    const world = garden({}, { id: 'pond', type: 'pond', x: 1100 });
    const targets = (target: Target) =>
      mindOf(intend(world, registry, 'pip', 'poke', target), 'pip').biases.map(
        (bias) => bias.target,
      );
    expect(targets({ kind: 'zone', id: 'pond' })).toEqual(['pond']);
    expect(targets({ kind: 'entity', id: 'pond' })).toEqual(['pond']);
    expect(targets({ kind: 'player' })).toEqual([undefined]);
    const pond = intend(world, registry, 'pip', 'poke', {
      kind: 'zone',
      id: 'pond',
    });
    expect(mindOf(pond, 'pip').biases).toMatchObject([{ from: 'cortex' }]);
  });

  it('spends a wish once the Kith has done it', () => {
    const world = garden(
      { needs: needs({ bored: 0.1 }) },
      { id: 'nettle', type: 'nettle', x: 1100 },
    );
    const wants: Command = {
      type: 'setWants',
      kith: 'pip',
      wants: [{ verb: 'poke', target: 'nettle' }],
    };
    const first = run(world, 1000, 1000, away, [wants]).world;
    expect(mindOf(first, 'pip').biases).toMatchObject([
      { verb: 'poke', target: 'nettle', wish: true, from: 'wish' },
    ]);
    expect(mindOf(first, 'pip').act?.verb).toBe('poke');
    const done = run(first, 10_000).world;
    expect(mindOf(done, 'pip').biases).toEqual([]);
  });

  it('spends a wish that wore off while the Kith was doing it', () => {
    const world = garden(
      { needs: needs({ bored: 0.1 }) },
      { id: 'nettle', type: 'nettle', x: 1100 },
    );
    const wants: Command = {
      type: 'setWants',
      kith: 'pip',
      wants: [{ verb: 'poke', target: 'nettle' }],
    };
    const first = run(world, 1000, 1000, away, [wants]).world;
    const pip = mindOf(first, 'pip');
    const biases = pip.biases.map((bias) => ({ ...bias, until: NOW }));
    const wornOff = {
      ...first,
      entities: {
        ...first.entities,
        pip: { ...first.entities['pip']!, state: { ...pip, biases } },
      },
    };
    expect(mindOf(wornOff, 'pip').act?.verb).toBe('poke');
    const done = run(wornOff, 10_000).world;
    expect(mindOf(done, 'pip').biases).toEqual([]);
  });
});

describe('which bias applies', () => {
  const NOW = 1_000;
  const live: Bias = { verb: 'play', until: NOW + 1, strength: 1 };

  it('applies a live bias on the verb, on any target or the one aimed at', () => {
    expect(biasApplies(live, NOW, 'play', 'ball')).toBe(true);
    expect(biasApplies(live, NOW, 'play', undefined)).toBe(true);
    const aimed = { ...live, target: 'ball' };
    expect(biasApplies(aimed, NOW, 'play', 'ball')).toBe(true);
    expect(biasApplies(aimed, NOW, 'play', 'doll')).toBe(false);
    expect(biasApplies(live, NOW, 'eat', 'ball')).toBe(false);
    expect(biasApplies({ ...live, until: NOW }, NOW, 'play', 'ball')).toBe(
      false,
    );
  });

  it('still aims once it has worn off', () => {
    expect(aims({ ...live, until: NOW - 1 }, 'play', 'ball')).toBe(true);
    expect(aims({ ...live, target: 'doll' }, 'play', 'ball')).toBe(false);
  });

  it('finds the first live bias steering the act, of a source when asked', () => {
    const act: Act = {
      verb: 'play',
      target: { kind: 'entity', id: 'ball' },
      type: 'ball',
      category: 'toy',
      need: 'bored',
      before: {},
      until: NOW + 1,
      tx: 0,
      engagedUntil: null,
      done: false,
    };
    const urged: Bias = { ...live, from: 'urge' };
    const command: Bias = { ...live, from: 'command' };
    const elsewhere: Bias = { ...live, target: 'doll', from: 'command' };
    const biases = [elsewhere, urged, command];
    expect(steeringBias({ act, biases }, NOW)).toBe(urged);
    expect(steeringBias({ act, biases }, NOW, 'command')).toBe(command);
    expect(steeringBias({ act, biases }, NOW, 'wish')).toBeUndefined();
    expect(steeringBias({ act: null, biases }, NOW)).toBeUndefined();
  });
});

describe('movement and zones', () => {
  const across = (opinion: number) =>
    garden(
      { needs: needs({ hunger: 0.8 }), opinions: { pond: opinion } },
      { id: 'pond', type: 'pond', x: 1100 },
      { id: 'apple', type: 'apple', x: 1200 },
    );

  it('falls into a zone it does not fear, and climbs out where it came in', () => {
    const { world, events } = run(across(0), 8_000);
    expect(events).toContainEqual({
      type: 'fellIn',
      actor: 'pip',
      target: 'pond',
    });
    const wet = mindOf(world, 'pip');
    expect(wet.inZone).toMatchObject({ zone: 'pond', from: -1 });
    expect(at(world)).toBe(1100);
    expect(wet.opinions.pond).toBeCloseTo(-0.4);
    const out = run(world, 10_000).world;
    expect(mindOf(out, 'pip').inZone).toBeNull();
    expect(at(out)).toBeLessThan(1050);
  });

  it('is held in the zone under its continuous effects, per second', () => {
    const wet = run(across(0), 8_000).world;
    const before = mindOf(wet, 'pip').needs.hunger!;
    const held = mindOf(run(wet, 1_000).world, 'pip');
    expect(held.inZone).not.toBeNull();
    expect(held.needs.hunger! - before).toBeCloseTo(0.01 + 0.1 / 3600, 5);
  });

  it('stops at the bank of a zone it fears', () => {
    const wandering = garden(
      {
        opinions: { pond: -0.6 },
        act: {
          verb: 'wander',
          target: null,
          type: null,
          category: 'self',
          need: 'bored',
          before: needs({}),
          until: NOW + 60_000,
          tx: 1300,
          engagedUntil: null,
          done: false,
        },
      },
      { id: 'pond', type: 'pond', x: 1100 },
    );
    const { world, events } = run(wandering, 6_000);
    expect(events).toContainEqual({
      type: 'avoided',
      actor: 'pip',
      target: 'pond',
    });
    expect(events.some((e) => e.type === 'fellIn')).toBe(false);
    expect(at(world)).toBeLessThan(1050);
  });

  it('crosses freely while the zone is passable', () => {
    const world = garden(
      {
        needs: needs({ hunger: 0.8 }),
      },
      { id: 'pond', type: 'pond', x: 1100, state: { bridge: true } },
      { id: 'apple', type: 'apple', x: 1200 },
    );
    const { events } = run(world, 25_000);
    expect(events.some((e) => e.type === 'fellIn')).toBe(false);
    expect(run(world, 25_000).world.entities.apple).toBeUndefined();
  });
});

describe('fleeing', () => {
  const fleeing = (x: number) =>
    garden(
      { x, fleeing: { from: 'nettle', until: NOW + 10_000 } },
      { id: 'nettle', type: 'nettle', x: x + 50 },
    );

  it('runs away from what it flees until the time is up', () => {
    const fled = run(fleeing(1000), 9_000).world;
    expect(at(fled)).toBe(1000 - 9 * 10);
    expect(mindOf(fled, 'pip').act).toBeNull();
  });

  it('stays within the bounds it can move in', () => {
    expect(at(run(fleeing(30), 9_000).world)).toBe(0);
  });
});

describe('sleep', () => {
  it('falls asleep when exhausted and wakes once rested', () => {
    const world = garden({ needs: needs({ tired: 0.95 }) });
    const asleep = run(world, 1000).world;
    expect(mindOf(asleep, 'pip').asleep).toBe(true);
    const rested = run(asleep, 5 * HOUR, 60_000).world;
    expect(mindOf(rested, 'pip').asleep).toBe(false);
  });
});

describe('auras', () => {
  const doll: EntityType = {
    ...thing('doll', 'toy', []),
    aura: { within: 60, drift: { lonely: 0.5 } },
  };
  const box: EntityType = {
    ...thing('box', 'gadget', []),
    state: z.object({ playingUntil: z.number().default(0) }),
    aura: {
      within: 300,
      when: { gt: [{ state: 'playingUntil' }, 'now'] },
      relief: { bored: -0.6 },
    },
  };
  const auraRegistry = createRegistry({
    types: [kith, doll, box],
    needs: ['hunger', 'bored', 'lonely', 'fear', 'tired'],
    meanings: [],
    verbs: ['eat', 'poke'],
  });
  function near(pip: Partial<Mind>, ...inits: EntityInit[]): World {
    const entities = [
      { id: 'pip', type: 'kith', x: 1000, state: pip },
      ...inits,
    ];
    return {
      ...createWorld(7),
      clock: { ...createWorld(7).clock, simTime: NOW },
      entities: Object.fromEntries(
        entities.map((init) => [init.id, createEntity(auraRegistry, init)]),
      ),
    };
  }
  const after = (world: World, presence: Presence = away) =>
    mindOf(think(world, auraRegistry, presence, 'pip', HOUR / 10).world, 'pip')
      .needs;
  const asleep = { asleep: true, needs: needs({ lonely: 0.5, tired: 0.5 }) };

  it('scale the drift of minds within reach while the player is away', () => {
    expect(after(near(asleep)).lonely).toBeCloseTo(0.51);
    const beside = near(asleep, { id: 'doll', type: 'doll', x: 1050 });
    expect(after(beside).lonely).toBeCloseTo(0.505);
    const far = near(asleep, { id: 'doll', type: 'doll', x: 1070 });
    expect(after(far).lonely).toBeCloseTo(0.51);
    const watching = { watching: true, cameraX: 0, handX: 1500 } as const;
    expect(after(beside, watching).lonely).toBeCloseTo(0.502);
  });

  it('count once however many entities of a type reach a mind', () => {
    const two = near(
      asleep,
      { id: 'doll', type: 'doll', x: 1010 },
      { id: 'doll-2', type: 'doll', x: 990 },
    );
    expect(after(two).lonely).toBeCloseTo(0.505);
    expect(aurasReaching(two, auraRegistry, 'pip')).toEqual([
      { id: 'doll', type: 'doll', aura: doll.aura },
    ]);
  });

  it('reach from where a carrier stands, but not from the player’s hand', () => {
    const carried = near(
      asleep,
      { id: 'tom', type: 'kith', x: 1040 },
      { id: 'doll', type: 'doll', x: 1500, carriedBy: 'tom' },
    );
    expect(aurasReaching(carried, auraRegistry, 'pip')).toHaveLength(1);
    const held = near(asleep, {
      id: 'doll',
      type: 'doll',
      x: 1000,
      heldByPlayer: true,
    });
    expect(aurasReaching(held, auraRegistry, 'pip')).toEqual([]);
  });

  it('relieve awake minds while their condition holds', () => {
    const playing = { id: 'box', type: 'box', x: 1200 };
    const awake = { needs: needs({ bored: 0.5 }) };
    const on = near(awake, { ...playing, state: { playingUntil: NOW + HOUR } });
    // 0.1 an hour of boredom, less 0.6 an hour while the box plays.
    expect(after(on).bored).toBeCloseTo(0.5 - 0.05);
    expect(after(near(awake, playing)).bored).toBeCloseTo(0.51);
    const sleeping = near(
      { asleep: true, needs: needs({ bored: 0.5 }) },
      { ...playing, state: { playingUntil: NOW + HOUR } },
    );
    expect(after(sleeping).bored).toBeCloseTo(0.5);
  });

  it('must name known needs, scale by sound factors and read known fields', () => {
    const create = () =>
      createRegistry({
        types: [
          kith,
          {
            ...box,
            aura: {
              within: -1,
              when: { is: 'open' },
              drift: { thirst: 2, lonely: -1 },
            },
          },
        ],
        needs: ['hunger', 'bored', 'lonely', 'fear', 'tired'],
        meanings: [],
        verbs: ['eat', 'poke'],
      });
    for (const problem of [
      'type "box" aura reaches a negative distance',
      'type "box" aura changes unknown need "thirst"',
      'type "box" aura scales a drift by a negative factor',
      'type "box" aura reads unknown state field "open"',
    ]) {
      expect(create).toThrow(problem);
    }
  });
});

describe('weather', () => {
  const chilly: EntityType = {
    ...kith,
    state: z.object({
      ...mindShape,
      needs: mindShape.needs.default({ ...needs({}), cold: 0 }),
    }),
    mind: {
      ...mind,
      needs: {
        ...mind.needs,
        cold: {
          awake: 0,
          asleep: 0,
          genome: { trait: 'hardiness', base: 1.5, per: -1 },
          exposure: { below: 10, range: 14, rain: 0.2, storm: 0.2, perHour: 1 },
        },
      },
    },
  };
  const roof: EntityType = {
    ...thing('roof', 'structure', []),
    aura: { within: 50, drift: { cold: 4 }, exposure: { cold: 0 } },
  };
  const weatherRegistry = createRegistry({
    types: [chilly, roof],
    needs: ['hunger', 'bored', 'lonely', 'fear', 'tired', 'cold'],
    meanings: [],
    verbs: ['eat', 'poke'],
  });
  /** The first hour of seed 7's weather for which `holds` is true. */
  const hourWhen = (holds: (weather: Weather) => boolean) => {
    for (let t = 0; ; t += HOUR) if (holds(weatherAt(7, t))) return t;
  };
  const freezing = hourWhen((w) => w.temp <= -4 && !w.rain && !w.storm);
  const warm = hourWhen((w) => w.temp >= 10 && !w.rain && !w.storm);
  const cold = (simTime: number, ...inits: EntityInit[]) => {
    const entities = [
      {
        id: 'pip',
        type: 'kith',
        x: 1000,
        state: { asleep: true, needs: { ...needs({ tired: 0.5 }), cold: 0.2 } },
      },
      ...inits,
    ].map((init) => createEntity(weatherRegistry, init));
    const world: World = {
      ...createWorld(7),
      clock: { ...createWorld(7).clock, simTime },
      entities: Object.fromEntries(entities.map((e) => [e.id, e])),
    };
    const later = think(world, weatherRegistry, away, 'pip', HOUR / 10).world;
    return mindOf(later, 'pip').needs.cold;
  };

  it('draws an exposed need toward how far below its level the weather is', () => {
    // A tenth of the way an hour from 0.2 toward 1 below -4 °C, and toward 0
    // above 10 °C, for a Kith whose hardiness of 0.5 leaves it as exposed.
    expect(cold(freezing)).toBeCloseTo(0.2 + 0.08);
    expect(cold(warm)).toBeCloseTo(0.2 - 0.02);
  });

  it('is kept off by an aura that shelters from it, at the aura’s pace', () => {
    const under = { id: 'roof', type: 'roof', x: 1040 };
    expect(cold(freezing, under)).toBeCloseTo(0.2 - 0.08);
    expect(cold(freezing, { ...under, x: 1060 })).toBeCloseTo(0.2 + 0.08);
  });

  it('must expose over a positive range, and be sheltered by sound factors', () => {
    const create = (exposure: number, range: number) => () =>
      createRegistry({
        types: [
          {
            ...chilly,
            mind: {
              ...chilly.mind!,
              needs: {
                ...chilly.mind!.needs,
                cold: {
                  ...chilly.mind!.needs.cold!,
                  exposure: { below: 10, range, rain: 0, storm: 0, perHour: 1 },
                },
              },
            },
          },
          { ...roof, aura: { within: 50, exposure: { cold: exposure } } },
        ],
        needs: ['hunger', 'bored', 'lonely', 'fear', 'tired', 'cold'],
        meanings: [],
        verbs: ['eat', 'poke'],
      });
    expect(create(0, 14)).not.toThrow();
    expect(create(0, 0)).toThrow(
      'type "kith" mind exposes need "cold" over a range that is not positive',
    );
    expect(create(-1, 14)).toThrow(
      'type "roof" aura scales an exposure by a negative factor',
    );
  });
});

describe('bringing things along', () => {
  const rest: AffordanceDef = {
    verb: 'rest-in',
    actors: ['kith'],
    approach: 'inside',
    duration: [30_000, 30_000],
    brings: { types: ['doll'], within: 50 },
    outcomes: [{ effects: [], valence: 0 }],
  };
  const bringRegistry = createRegistry({
    types: [kith, thing('bed', 'structure', [rest]), thing('doll', 'toy', [])],
    needs: ['hunger', 'bored', 'lonely', 'fear', 'tired'],
    meanings: [],
    verbs: ['eat', 'poke', 'rest-in'],
  });
  function room(...inits: EntityInit[]): World {
    const entities = [
      { id: 'pip', type: 'kith', x: 1000, state: { needs: needs({}) } },
      { id: 'bed', type: 'bed', x: 1100 },
      ...inits,
    ];
    return {
      ...createWorld(7),
      clock: { ...createWorld(7).clock, simTime: NOW },
      entities: Object.fromEntries(
        entities.map((init) => [init.id, createEntity(bringRegistry, init)]),
      ),
    };
  }
  const ctx: StepContext = {
    registry: bringRegistry,
    presence: away,
    live: true,
  };
  function live(world: World, ms: number): World {
    for (let t = 0; t < ms; t += 1000) world = step(world, 1000, [], ctx).world;
    return world;
  }
  const toBed = (world: World) =>
    wish(world, bringRegistry, 'pip', [{ verb: 'rest-in', target: 'bed' }]);

  it('takes the nearest loose one within reach, and puts it down when done', () => {
    const world = toBed(
      room(
        { id: 'doll', type: 'doll', x: 1040 },
        { id: 'doll-2', type: 'doll', x: 980 },
        { id: 'doll-3', type: 'doll', x: 1200 },
      ),
    );
    const setOut = live(world, 1000);
    expect(mindOf(setOut, 'pip').act?.verb).toBe('rest-in');
    expect(setOut.entities['doll-2']?.carriedBy).toBe('pip');
    expect(setOut.entities.doll?.carriedBy).toBeUndefined();
    expect(setOut.entities['doll-3']?.carriedBy).toBeUndefined();
    // Ten seconds' walk, then thirty resting.
    const rested = live(setOut, 45_000);
    expect(mindOf(rested, 'pip').last?.verb).toBe('rest-in');
    expect(rested.entities['doll-2']).not.toHaveProperty('carriedBy');
    expect(Math.abs(at(rested, 'doll-2') - 1100)).toBeLessThan(14);
  });

  it('leaves what another carries, the player holds, or lies too far', () => {
    const world = toBed(
      room(
        { id: 'tom', type: 'kith', x: 500 },
        { id: 'doll', type: 'doll', x: 1010, carriedBy: 'tom' },
        { id: 'doll-2', type: 'doll', x: 1010, heldByPlayer: true },
        { id: 'doll-3', type: 'doll', x: 940 },
      ),
    );
    const setOut = live(world, 1000);
    expect(setOut.entities.doll?.carriedBy).toBe('tom');
    expect(setOut.entities['doll-2']?.carriedBy).toBeUndefined();
    expect(setOut.entities['doll-3']?.carriedBy).toBeUndefined();
  });

  it('puts it down where the mind dies', () => {
    const world = toBed(room({ id: 'doll', type: 'doll', x: 1010 }));
    const setOut = live(world, 1000);
    expect(setOut.entities.doll?.carriedBy).toBe('pip');
    const pip = setOut.entities.pip!;
    const dying = {
      ...setOut,
      entities: {
        ...setOut.entities,
        pip: {
          ...pip,
          state: {
            ...(pip.state as Mind),
            health: 0.001,
            needs: needs({ hunger: 1 }),
          },
        },
      },
    };
    const dead = live(dying, 60_000);
    expect(mindOf(dead, 'pip').alive).toBe(false);
    expect(dead.entities.doll).not.toHaveProperty('carriedBy');
    expect(at(dead, 'doll')).toBe(at(dead));
  });

  it('must bring known types from a sound distance', () => {
    const create = () =>
      createRegistry({
        types: [
          kith,
          thing('bed', 'structure', [
            { ...rest, brings: { types: ['teddy'], within: -5 } },
          ]),
        ],
        needs: ['hunger', 'bored', 'lonely', 'fear', 'tired'],
        meanings: [],
        verbs: ['rest-in'],
      });
    expect(create).toThrow('type "bed" rest-in brings unknown type "teddy"');
    expect(create).toThrow(
      'type "bed" rest-in brings from a negative distance',
    );
  });
});
