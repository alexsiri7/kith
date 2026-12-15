import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { AffordanceDef } from './affordance.js';
import type { EntityType } from './entity.js';
import { plannerShape, type PlannerDef } from './planner.js';
import { createRegistry } from './registry.js';

const kick: AffordanceDef = {
  verb: 'kick',
  actors: ['kith'],
  approach: 'touch',
  outcomes: [],
};

const ball: EntityType = {
  id: 'ball',
  category: 'toy',
  meaning: 'ball',
  state: z.object({}),
  body: { w: 16, h: 16, carryable: true },
  perception: { salience: 0.7 },
  affordances: [kick],
  sprite: 'ball',
};

const river: EntityType = {
  id: 'river',
  category: 'terrain',
  state: z.object({ bridge: z.boolean().default(false) }),
  body: { w: 120, h: 40 },
  perception: { salience: 0.8 },
  affordances: [],
  zone: {
    kind: 'hazard',
    passableWhen: 'bridge',
    fallIn: { effects: [], valence: -0.4, ms: 1000 },
  },
  sprite: 'river',
};

describe('createRegistry', () => {
  it('indexes valid definitions', () => {
    const registry = createRegistry({
      types: [ball, river],
      needs: [],
      meanings: ['ball', 'water'],
      verbs: ['kick'],
    });
    expect([...registry.types.keys()]).toEqual(['ball', 'river']);
    expect(registry.types.get('river')).toBe(river);
    expect(registry.meanings.has('water')).toBe(true);
    expect(registry.verbs.has('kick')).toBe(true);
  });

  it('reports every problem in one error', () => {
    const create = () =>
      createRegistry({
        types: [
          ball,
          { ...ball, meaning: 'kite', affordances: [{ ...kick, verb: 'fly' }] },
          {
            ...river,
            id: 'pond',
            state: z.object({ depth: z.number(), bridge: z.string() }),
          },
          {
            ...river,
            id: 'lake',
            state: z.object({ bridge: z.number().default(1) }),
          },
        ],
        needs: [],
        meanings: ['ball'],
        verbs: ['kick'],
      });
    expect(create).toThrow(/^Invalid content:\n/);
    for (const problem of [
      'duplicate type id "ball"',
      'type "ball" has unknown meaning "kite"',
      'type "ball" affords unknown verb "fly"',
      'type "pond" state needs defaults: depth',
      'type "lake" zone is passable when "bridge", which is not a boolean state field',
    ]) {
      expect(create).toThrow(problem);
    }
  });

  it('reports affordance problems', () => {
    const hive: EntityType = {
      ...ball,
      id: 'hive',
      state: z.object({
        honey: z.number().default(2),
        open: z.boolean().default(false),
      }),
      affordances: [
        { ...kick, actors: [], duration: [5, 1], cooldownMs: -1 },
        { ...kick, outcomes: [] },
        {
          ...kick,
          verb: 'poke',
          available: { is: 'honey' },
          outcomes: [
            {
              chance: 1.5,
              valence: 0,
              effects: [
                { kind: 'incState', field: 'bees', by: 1 },
                { kind: 'setState', field: 'open', value: 1 },
                { kind: 'spawn', type: 'wasp' },
                {
                  kind: 'teach',
                  word: 'buzz',
                  meaning: 'bees',
                  strength: 0.2,
                },
                { kind: 'custom', fn: 'explode' },
                { kind: 'sick', ms: -5 },
                { kind: 'swarm', ms: 1000 },
                { kind: 'need', need: 'thirst', delta: 0.1 },
                {
                  kind: 'lesson',
                  words: [{ meaning: 'hum', word: 'hum' }],
                  strength: {},
                  within: 100,
                  ms: 1000,
                },
              ],
            },
          ],
        },
        {
          ...kick,
          verb: 'use',
          outcomes: [
            {
              valence: 0,
              effects: [
                { kind: 'bias', verb: 'fly', ms: 1, strength: 1 },
                { kind: 'bias', verb: 'sleep', ms: 1, strength: 1 },
                { kind: 'lesson', words: [], strength: {}, within: 1, ms: -1 },
                { kind: 'kick', power: [5, 1] },
              ],
              otherwise: { valence: 0, effects: [] },
            },
          ],
        },
      ],
    };
    const create = () =>
      createRegistry({
        types: [hive],
        needs: ['hunger'],
        meanings: [],
        verbs: ['kick', 'poke'],
      });
    for (const problem of [
      'type "hive" kick has no actors',
      'type "hive" kick has invalid duration [5, 1]',
      'type "hive" kick has a negative cooldown',
      'type "hive" affords "kick" twice',
      'type "hive" affords unknown verb "use"',
      'type "hive" poke has chance 1.5 outside [0, 1]',
      'type "hive" poke uses state field "honey" as a boolean, but it is a number',
      'type "hive" poke reads unknown state field "bees"',
      'type "hive" poke uses state field "open" as a number, but it is a boolean',
      'type "hive" poke spawns unknown type "wasp"',
      'type "hive" poke teaches unknown meaning "bees"',
      'type "hive" poke calls unregistered custom effect "explode"',
      'type "hive" poke sick lasts a negative or invalid -5 ms',
      'type "hive" poke reads unknown state field "swarm"',
      'type "hive" poke changes unknown need "thirst"',
      'type "hive" use biases unknown verb "fly"',
      'type "hive" poke teaches unknown meaning "hum"',
      'type "hive" poke reads unknown state field "shown"',
      'type "hive" use lesson has no words',
      'type "hive" use lesson lasts a negative or invalid -1 ms',
      'type "hive" use kick has invalid power [5, 1]',
      'type "hive" use reads unknown state field "vx"',
    ]) {
      expect(create).toThrow(problem);
    }
    // A bias may name one of a mind's activities as well as a verb.
    expect(create).not.toThrow('biases unknown verb "sleep"');
  });

  it('reports zone fall-in problems', () => {
    const create = () =>
      createRegistry({
        types: [
          {
            ...river,
            zone: {
              kind: 'hazard',
              fallIn: {
                effects: [{ kind: 'need', need: 'thirst', delta: 0.1 }],
                valence: 0,
                ms: -1,
                continuous: [{ kind: 'incState', field: 'depth', by: 1 }],
              },
            },
          },
        ],
        needs: [],
        meanings: [],
        verbs: [],
      });
    for (const problem of [
      'type "river" zone holds for invalid -1 ms',
      'type "river" zone fall-in changes unknown need "thirst"',
      'type "river" zone fall-in reads unknown state field "depth"',
    ]) {
      expect(create).toThrow(problem);
    }
  });

  it('reports a hand placement marked in a field that is not a number', () => {
    const marking = (field: string, ms: number) => () =>
      createRegistry({
        types: [
          {
            ...river,
            body: { ...river.body, byHand: { field, ms } },
          },
        ],
        needs: [],
        meanings: [],
        verbs: [],
      });
    expect(marking('bridge', 10)).toThrow(
      'type "river" body marks a hand placement in "bridge", which is not a number state field',
    );
    expect(marking('given', 10)).toThrow(
      'type "river" body marks a hand placement in "given", which is not a number state field',
    );
    expect(marking('bridge', -1)).toThrow(
      'type "river" body marks a hand placement for invalid -1 ms',
    );
  });

  it('reports lifecycle and zone current problems', () => {
    const create = () =>
      createRegistry({
        types: [
          {
            ...river,
            zone: { ...river.zone!, current: { speed: -1, bank: 4 } },
            lifecycle: [
              { everyMs: 0, perHour: true, effects: [] },
              {
                when: { is: 'flooded' },
                chance: 2,
                effects: [{ kind: 'spawn', type: 'fish', offsets: [] }],
              },
              {
                chance: { count: ['frog'] },
                effects: [{ kind: 'spawn', type: 'river', spread: -1 }],
              },
            ],
          },
        ],
        needs: [],
        meanings: [],
        verbs: [],
      });
    for (const problem of [
      'type "river" zone current has a negative or invalid speed or bank',
      'type "river" lifecycle rule 1 applies every invalid 0 ms',
      'type "river" lifecycle rule 1 is both periodic and per hour',
      'type "river" lifecycle rule 2 has chance 2 outside [0, 1]',
      'type "river" lifecycle rule 2 reads unknown state field "flooded"',
      'type "river" lifecycle rule 2 spawns unknown type "fish"',
      'type "river" lifecycle rule 2 spawns fish at an empty list of offsets',
      'type "river" lifecycle rule 3 counts unknown type "frog"',
      'type "river" lifecycle rule 3 spawns river with a negative spread',
    ]) {
      expect(create).toThrow(problem);
    }
  });

  it('reports planner problems', () => {
    const levels = { hunger: 0.5 };
    const planner: PlannerDef = {
      looksAfter: 'kith',
      movement: {
        busy: 1,
        idle: 1,
        arriveWithin: 1,
        bounds: [0, 1],
        beside: 1,
      },
      words: { food: 'food', no: 'no', fish: 'fish' },
      say: { bridge: '', food: '', machine: '', home: '', broke: '' },
      bridge: {
        lever: 'switch',
        verb: 'kick',
        link: 'river',
        offset: 0,
        cold: { chill: 0.5 },
      },
      feed: {
        hungry: { above: levels, weak: { above: levels, health: 0 } },
        verb: 'munch',
        meaning: 'food',
        teach: 0,
        nearby: { within: 0, fresh: { is: 'fresh' } },
        lead: { everyMs: 0, ms: 0, strength: 0 },
        machine: { type: 'ball', verb: 'kick', offset: 0 },
        buy: { price: 0, spawn: { kind: 'spawn', type: 'ball' } },
        drop: 0,
        brokeEveryMs: 0,
        bond: {},
      },
      shelter: {
        types: ['river'],
        sound: { is: 'bridge' },
        within: 0,
        when: {
          above: levels,
          storm: levels,
          weak: { above: levels, health: 0 },
        },
        bias: { verb: 'kick', ms: 0, strength: 0 },
        meaning: 'shelter',
        teach: 0,
        escortMs: 0,
        bond: {},
      },
      idle: { range: 0, ms: [0, 0] },
      naming: { within: 0, every: [0, 0], strength: 0, names: 0, player: 0 },
      warning: {
        refuse: 'no',
        strength: 0,
        opinion: 0,
        zones: { everyMs: 0, within: 0, bank: 0 },
        hazards: { types: [], everyMs: 0, within: 0, below: 0 },
      },
    };
    const create = () =>
      createRegistry({
        types: [
          ball,
          river,
          {
            ...ball,
            id: 'tock',
            category: 'robot',
            state: z.object({ ...plannerShape, dock: z.string().default('') }),
            planner,
          },
        ],
        needs: ['hunger'],
        meanings: ['ball', 'food', 'no', 'shelter'],
        verbs: ['kick'],
      });
    for (const problem of [
      'type "tock" planner needs state field dock',
      'type "tock" planner uses unknown type "switch"',
      'type "tock" planner uses unknown need "chill"',
      'type "tock" planner has a word for unknown meaning "fish"',
      'type "tock" planner has no word for meaning "shelter"',
      'type "tock" planner uses unknown verb "munch"',
    ]) {
      expect(create).toThrow(problem);
    }
  });

  it('rejects duplicate meanings and verbs', () => {
    expect(() =>
      createRegistry({
        types: [],
        needs: ['n', 'n'],
        meanings: ['a', 'a'],
        verbs: ['v', 'v'],
      }),
    ).toThrow(
      /duplicate need "n"[\s\S]*duplicate meaning "a"[\s\S]*duplicate verb "v"/,
    );
  });

  it('rejects player affordances that name the actor as a subject', () => {
    const lever: EntityType = {
      ...river,
      id: 'lever',
      affordances: [
        {
          ...kick,
          actors: ['kith', 'player'],
          available: { is: 'bridge', of: 'actor' },
          outcomes: [
            {
              valence: 0,
              effects: [
                { kind: 'spawn', type: 'lever', near: 'actor' },
                { kind: 'flee', from: 'actor', ms: 1 },
              ],
            },
          ],
        },
      ],
    };
    const create = (actors: AffordanceDef['actors']) => () =>
      createRegistry({
        types: [
          { ...lever, affordances: [{ ...lever.affordances[0]!, actors }] },
        ],
        needs: [],
        meanings: [],
        verbs: ['kick'],
      });
    expect(create(['kith', 'player'])).toThrow(
      'type "lever" kick lets the player act but names the actor, who has no entity then',
    );
    expect(create(['kith'])).not.toThrow();
  });

  it('reports aura problems', () => {
    const create = () =>
      createRegistry({
        types: [
          {
            ...ball,
            state: z.object({ on: z.number().default(0) }),
            aura: {
              within: -1,
              when: { is: 'on' },
              drift: { hunger: -1 },
              exposure: { chill: -0.5 },
              relief: { thirst: 1 },
            },
          },
        ],
        needs: ['hunger'],
        meanings: [],
        verbs: ['kick'],
      });
    for (const problem of [
      'type "ball" aura reaches a negative distance',
      'type "ball" aura changes unknown need "chill"',
      'type "ball" aura changes unknown need "thirst"',
      'type "ball" aura scales a drift by a negative factor',
      'type "ball" aura scales an exposure by a negative factor',
      'type "ball" aura uses state field "on" as a boolean, but it is a number',
    ]) {
      expect(create).toThrow(problem);
    }
    expect(create).not.toThrow('unknown need "hunger"');
  });

  it('reports what an affordance brings', () => {
    const create = () =>
      createRegistry({
        types: [
          {
            ...ball,
            affordances: [{ ...kick, brings: { types: ['kite'], within: -1 } }],
          },
        ],
        needs: [],
        meanings: [],
        verbs: ['kick'],
      });
    for (const problem of [
      'type "ball" kick brings unknown type "kite"',
      'type "ball" kick brings from a negative distance',
    ]) {
      expect(create).toThrow(problem);
    }
  });

  it('reports a payout that is negative or not a number', () => {
    const create = () =>
      createRegistry({
        types: [
          {
            ...ball,
            affordances: [
              {
                ...kick,
                outcomes: [
                  {
                    valence: 0,
                    effects: [{ kind: 'coins', coins: -1 }],
                  },
                ],
              },
              {
                ...kick,
                verb: 'poke',
                outcomes: [
                  {
                    valence: 0,
                    effects: [{ kind: 'coins', coins: Number.NaN }],
                  },
                ],
              },
            ],
          },
        ],
        needs: [],
        meanings: [],
        verbs: ['kick', 'poke'],
      });
    for (const problem of [
      'kick pays a negative or invalid -1 coins',
      'poke pays a negative or invalid NaN coins',
    ]) {
      expect(create).toThrow(problem);
    }
  });

  it('checks linked subjects, string fields and counted types', () => {
    const create = () =>
      createRegistry({
        types: [
          {
            ...ball,
            state: z.object({
              river: z.number().default(0),
              mood: z.number().default(0),
            }),
            affordances: [
              {
                ...kick,
                available: {
                  all: [
                    { state: 'mood', oneOf: ['calm'] },
                    { gt: [{ count: ['frog'] }, 0] },
                  ],
                },
                outcomes: [
                  {
                    valence: 0,
                    effects: [
                      {
                        kind: 'setState',
                        field: 'bridge',
                        of: { linked: 'river' },
                        value: { test: { gt: [{ count: ['toad'] }, 1] } },
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
        needs: [],
        meanings: [],
        verbs: ['kick'],
      });
    for (const problem of [
      'kick uses state field "river" as a string, but it is a number',
      'kick uses state field "mood" as a string, but it is a number',
      'kick counts unknown type "frog"',
      'kick counts unknown type "toad',
    ]) {
      expect(create).toThrow(problem);
    }
    expect(create).not.toThrow('unknown state field "bridge"');
  });
});
