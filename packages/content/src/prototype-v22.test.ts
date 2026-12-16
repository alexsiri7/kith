import {
  catchUp,
  deserialiseWorld,
  GAME_DAY_MS,
  GARDEN_TIME_SCALE,
  gameTimeParts,
  serialiseWorld,
  type Language,
  type Mind,
  type Social,
  type World,
} from '@kith/engine';
import { describe, expect, it } from 'vitest';
import { MIGRATIONS } from './migrations.js';
import { prototypeWorld } from './prototype-v22.js';
import fixture from './prototype-v22.fixture.json' with { type: 'json' };
import { registry } from './registry.js';

const load = (save: unknown): World =>
  deserialiseWorld(JSON.stringify(save), registry, MIGRATIONS);

const typeOf = (world: World, id: string) => world.entities[id]?.type;

describe('prototype v2.2 import', () => {
  const world = load(fixture);

  it('migrates to the current schema', () => {
    expect(world.schemaVersion).toBe(1);
    expect(world.seed).toBe(fixture.seed);
  });

  it('keeps the Kith and the selection', () => {
    const kith = Object.values(world.entities).filter((e) => e.type === 'kith');
    expect(kith.map((k) => k.id)).toEqual(fixture.kith.map((k) => k.id));
    expect(kith.map((k) => (k.state as { name: string }).name)).toEqual([
      'Pip',
      'Moss',
    ]);
    expect(world.selectedKith).toBe(fixture.sel);
  });

  it('falls back to a living Kith when sel is missing', () => {
    expect(load({ ...fixture, sel: null }).selectedKith).toBe(
      fixture.kith[0]!.id,
    );
  });

  it('keeps a dream whose Kith was renamed, without an author', () => {
    // The prototype's Rename button changes a Kith's name but not the names
    // its dreams were recorded under.
    const renamed = {
      ...fixture,
      kith: fixture.kith.map((k) => ({ ...k, name: `${k.name}!` })),
    };
    expect(load(renamed).dreams).toEqual([
      { simTime: world.clock.simTime, kith: null, text: 'ball fly sky' },
    ]);
  });

  it('keeps the player and their history', () => {
    expect(world.player.name).toBe('Alex');
    expect(world.player.coins).toBe(fixture.coins);
    expect(world.log).toHaveLength(fixture.log.length);
    expect(world.moments).toHaveLength(fixture.moments.length);
    expect(world.pendingNights).toHaveLength(fixture.pending.length);
    const pip = fixture.kith.find((k) => k.name === 'Pip')!;
    expect(world.dreams).toEqual([
      { simTime: world.clock.simTime, kith: pip.id, text: 'ball fly sky' },
    ]);
  });

  it('imports items, Tock and the river', () => {
    const mapped: Record<string, string> = {
      ball: 'ball',
      shroomB: 'mushroom-brown',
      shroomR: 'mushroom-red',
    };
    for (const item of fixture.items) {
      expect(typeOf(world, item.id)).toBe(mapped[item.type]);
    }
    const ball = fixture.items.find((item) => item.type === 'ball')!;
    const mushroom = fixture.items.find((item) => item.type === 'shroomB')!;
    expect(world.entities[ball.id]?.state).toEqual({
      vx: 0,
      h: 0,
      vh: 0,
      catchUntil: 0,
    });
    expect(world.entities[mushroom.id]?.state).toEqual({
      born: expect.any(Number),
      rotten: false,
      byHandUntil: 0,
    });
    expect(typeOf(world, 'tock')).toBe('tock');
    expect(world.entities.river?.state).toEqual({ bridge: fixture.bridge });
  });

  it('maps every time onto the game clock', () => {
    const times = [
      world.clock.simTime,
      ...world.log.map((e) => e.simTime),
      ...world.moments.map((m) => m.simTime),
      ...world.dreams.map((d) => d.simTime),
      ...world.pendingNights.flatMap((n) => [n.since, n.until]),
      ...Object.values(world.entities).flatMap((e) =>
        Object.values(e.state as object).filter((v) => typeof v === 'number'),
      ),
    ];
    for (const t of times) expect(t).toBeGreaterThanOrEqual(0);
    expect(gameTimeParts(world.clock.simTime).hour).toBe(
      Math.floor(((fixture.simTime * fixture.scale) % GAME_DAY_MS) / 3_600_000),
    );
  });

  it('keeps what each Kith knows, believes, thinks and feels', () => {
    const [pip] = fixture.kith;
    const belief = { about: 'river', feel: -0.8, text: 'water bites', s: 0.5 };
    const believing = load({
      ...fixture,
      kith: fixture.kith.map((k) => ({ ...k, beliefs: [belief] })),
    });
    const kith = believing.entities[pip!.id]!.state as Mind & Language & Social;
    expect(kith.lexicon).toEqual({
      bees: { meaning: 'bees', strength: pip!.lex.bees.s },
      no: { meaning: 'no', strength: pip!.lex.no.s },
    });
    expect(kith.syllables).toEqual(pip!.genome.syll);
    expect(kith.beliefs).toEqual([
      { about: 'river', feel: -0.8, text: 'water bites', strength: 0.5 },
    ]);
    expect(kith.opinions).toEqual({
      beehive: pip!.objVal.hive,
      cactus: 0,
      squirrel: pip!.objVal.squirrel,
      butterfly: pip!.objVal.butterfly,
      'mushroom-red': 0,
      'mushroom-brown': 0,
      river: -pip!.riverFear,
    });
    expect(kith.player).toEqual(pip!.rel);
    expect(kith.bonds).toEqual({ ...pip!.kin, tock: pip!.robotRel });
    expect(kith.needs).toEqual(pip!.d);
    expect(kith.genome).toMatchObject({ curiosity: pip!.genome.curiosity });
  });

  it('imports the shelters, plants, gadgets and critters', () => {
    const states = (type: string) =>
      Object.values(world.entities)
        .filter((e) => e.type === type)
        .map((e) => ({ x: e.x, ...(e.state as object) }));
    expect(states('shelter')).toEqual([
      { x: 95, integrity: 1, damaged: false },
    ]);
    expect(states('carrot')).toEqual(
      fixture.patch.map((growth, i) => ({ x: fixture.patchX[i], growth })),
    );
    expect(states('berry-bush')).toEqual([{ x: 1520, berries: 4 }]);
    expect(states('beehive')).toEqual([
      { x: 1060, honey: 1, anger: 0, swarm: null },
    ]);
    expect(states('food-machine')).toEqual([{ x: 1760, stock: 3 }]);
    expect(states('squirrel')).toMatchObject([{ x: 380, hidden: true }]);
    expect(states('butterfly')).toHaveLength(2);
    for (const type of [
      'word-board',
      'music-box',
      'lever',
      'cactus',
      'tree',
      'shade',
      'flowers',
    ]) {
      expect(states(type), type).toHaveLength(1);
    }
  });

  it('lays out the new garden, and default minds, for a save without them', () => {
    const minimal = {
      ...fixture,
      kith: fixture.kith.map((k) => ({
        id: k.id,
        name: k.name,
        stage: k.stage,
        hatchAt: k.hatchAt,
        born: k.born,
        dies: k.dies,
        alive: k.alive,
        health: k.health,
        x: k.x,
      })),
    };
    for (const key of [
      'shelters',
      'patch',
      'patchX',
      'bushes',
      'fauna',
      'pos',
      'vendor',
      'musicUntil',
    ] as const) {
      delete (minimal as Partial<typeof fixture>)[key];
    }
    const older = load(minimal);
    const types = (w: World) =>
      Object.values(w.entities)
        .map((e) => e.type)
        .sort();
    expect(types(older)).toEqual(types(world));
    const shelter = Object.values(older.entities).find(
      (e) => e.type === 'shelter',
    );
    expect(shelter).toMatchObject({ x: 95, state: { integrity: 1 } });
    const pip = older.entities[fixture.kith[0]!.id]!.state as Mind & Social;
    expect(pip.opinions).toEqual({});
    expect(pip.bonds).toEqual({});
  });

  it('round-trips like any other world', () => {
    expect(load(JSON.parse(serialiseWorld(world)))).toEqual(world);
  });

  it('lives through three days away, keeping its Kith, their ties and its garden', () => {
    const days = 3 * GARDEN_TIME_SCALE * GAME_DAY_MS;
    const later = catchUp(world, registry, world.clock.simTime + days).world;
    expect(later.player.coins).toBeGreaterThanOrEqual(0);
    type Named = Mind & Social & { readonly name: string };
    for (const k of fixture.kith) {
      const before = world.entities[k.id]!.state as Named;
      const kith = later.entities[k.id]!.state as Named;
      expect(kith.name).toBe(k.name);
      expect(Object.keys(kith.bonds)).toEqual(
        expect.arrayContaining(Object.keys(before.bonds)),
      );
      expect(Object.keys(kith.opinions)).toEqual(
        expect.arrayContaining(Object.keys(before.opinions)),
      );
    }
    const kept = Object.keys(world.entities).filter(
      (id) => !['mushroom-brown', 'mushroom-red'].includes(typeOf(world, id)!),
    );
    for (const id of kept) expect(later.entities[id], id).toBeDefined();
    expect(load(JSON.parse(serialiseWorld(later)))).toEqual(later);
  });

  it('refuses items it cannot map', () => {
    const kite = {
      ...fixture,
      items: [...fixture.items, { id: 'k', type: 'kite', x: 0, born: 0 }],
    };
    expect(() => load(kite)).toThrow('Unknown prototype item type "kite"');
  });

  it.each([
    [
      'a bond out of range',
      { rel: { familiarity: 1.2, affection: 0, trust: 0 } },
    ],
    ['a need out of range', { d: { ...fixture.kith[0]!.d, hunger: 1.5 } }],
    ['an opinion out of range', { objVal: { hive: -2 } }],
    [
      'a trait out of range',
      { genome: { ...fixture.kith[0]!.genome, curiosity: 3 } },
    ],
    [
      'a belief out of range',
      { beliefs: [{ about: 'tock', feel: 2, text: '', s: 1 }] },
    ],
    ['no syllables', { genome: { ...fixture.kith[0]!.genome, syll: [] } }],
    [
      'a blank syllable',
      { genome: { ...fixture.kith[0]!.genome, syll: [''] } },
    ],
    ['a name longer than any the game gives', { name: 'x'.repeat(201) }],
    [
      'too many beliefs',
      {
        beliefs: Array.from({ length: 21 }, () => ({
          about: 'river',
          feel: 0,
          text: '',
          s: 0.5,
        })),
      },
    ],
  ])('refuses a Kith with %s as a save', (_, field) => {
    const odd = { ...fixture, kith: [{ ...fixture.kith[0]!, ...field }] };
    expect(() => load(odd)).toThrow('Not a prototype v2.2 save');
  });

  it.each([
    ['negative coins', { coins: -1 }],
    ['more coins than any garden earns', { coins: 1_000_000_001 }],
    ['a player name longer than any', { playerName: 'x'.repeat(201) }],
    [
      'a log line longer than any',
      { log: [{ ...fixture.log[0]!, text: 'x'.repeat(2001) }] },
    ],
    [
      'a longer log than the game keeps',
      { log: Array.from({ length: 1001 }, () => fixture.log[0]!) },
    ],
    [
      'a field no model names holding a long string',
      { junk: 'x'.repeat(2001) },
    ],
    [
      'a Kith field no model names holding a long string',
      { kith: [{ ...fixture.kith[0]!, say: 'x'.repeat(2001) }] },
    ],
    ['a control character in the player name', { playerName: 'Al\u0000ex' }],
    ['a field no model names nested five deep', { junk: [[[[[1]]]]] }],
  ])('refuses a save with %s', (_, field) => {
    expect(() => load({ ...fixture, ...field })).toThrow(
      'Not a prototype v2.2 save',
    );
  });

  it('loads a save at the furthest the game itself goes', () => {
    const [pip] = fixture.kith;
    const word = 'a'.repeat(120);
    const kith = Array.from({ length: 8 }, (_, i) => ({
      ...pip!,
      id: `kith${i}`,
      name: `Kith${i}`.padEnd(16, 'x'),
      alive: i >= 2,
      stage: i >= 2 ? pip!.stage : 'dead',
      kin: {},
      lex: { ...pip!.lex, [word]: { m: word, s: 0.5 } },
      beliefs: Array.from({ length: 8 }, () => ({
        about: 'river',
        feel: 0,
        text: 'x'.repeat(60),
        s: 0.5,
      })),
    }));
    const furthest = {
      ...fixture,
      sel: 'kith2',
      kith,
      log: Array.from({ length: 800 }, () => fixture.log[0]!),
      dreams: Array.from({ length: 40 }, () => ({
        t: fixture.dreams[0]!.t,
        who: kith[2]!.name,
        text: 'x'.repeat(280),
      })),
    };
    const world = load(furthest);
    expect(world.log).toHaveLength(800);
    expect(world.dreams).toHaveLength(40);
    expect(
      Object.values(world.entities).filter((e) => e.type === 'kith'),
    ).toHaveLength(8);
  });

  it('keeps a save as it is, and an older one without its garden', () => {
    expect(prototypeWorld.parse(fixture)).toEqual(fixture);
    const older: Partial<typeof fixture> = { ...fixture };
    delete older.shelters;
    delete older.fauna;
    expect(prototypeWorld.parse(older)).toEqual(older);
  });

  it('refuses anything that is not a prototype save', () => {
    expect(() => load({})).toThrow('Not a prototype v2.2 save');
  });
});
