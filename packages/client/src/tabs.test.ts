import { registry } from '@kith/content';
import { GAME_DAY_MS, mindOf, step, type World } from '@kith/engine';
import { describe, expect, it } from 'vitest';
import { toHtml, type Block } from './blocks.js';
import { deepFreeze, fixture, withState } from './fixture-worlds.js';
import { garden } from './gallery.js';
import {
  brain,
  care,
  memories,
  mind,
  shop,
  time,
  weather,
  words,
  type PanelContext,
} from './tabs.js';

const CTX: PanelContext = { asked: new Map(), speed: 1 };

/** Each panel is drawn from a frozen world and leaves it as it was. */
function drawn(world: World, panel: (world: World) => Block[]) {
  const before = JSON.stringify(world);
  const blocks = panel(world);
  expect(JSON.stringify(world)).toBe(before);
  return { blocks, html: toHtml(blocks) };
}

const of = <K extends Block['kind']>(blocks: readonly Block[], kind: K) =>
  blocks.filter((b): b is Extract<Block, { kind: K }> => b.kind === kind);

const bars = (blocks: readonly Block[]) =>
  Object.fromEntries(of(blocks, 'bar').map((b) => [b.label, b.value]));

const live = {
  registry,
  presence: { watching: true, cameraX: 0, handX: null },
  live: true,
} as const;

describe('Care', () => {
  it('shows needs, health and the bond, with Tickle, Scold and Rename', () => {
    const world = fixture((w) =>
      withState(w, 'Pip', {
        needs: { hunger: 0.8, cold: 0, tired: 0, bored: 0, lonely: 0, fear: 0 },
      }),
    );
    const { blocks, html } = drawn(world, (w) => care(w, registry, 'Pip'));
    expect(bars(blocks)).toMatchObject({ Hunger: 0.8, Scared: 0, Health: 1 });
    expect(of(blocks, 'bar').find((b) => b.label === 'Hunger')?.tone).toBe(
      'warn',
    );
    expect(Object.keys(bars(blocks))).toContain('Knows you');
    expect(of(blocks, 'buttons')[0]!.buttons.map((b) => b.action.kind)).toEqual(
      ['tickle', 'scold', 'rename'],
    );
    expect(html).toContain('Tickling rewards whatever Pip just did.');
  });

  it('asks only for company for an egg, which can still be named', () => {
    const world = fixture((w) =>
      withState(w, 'Pip', { stage: 'egg', hatchAt: w.clock.simTime + 1000 }),
    );
    const { blocks } = drawn(world, (w) => care(w, registry, 'Pip'));
    expect(of(blocks, 'bar')).toEqual([]);
    expect(of(blocks, 'buttons')[0]!.buttons.map((b) => b.label)).toEqual([
      'Rename',
    ]);
  });
});

describe('Shop', () => {
  it('lists the catalogue from definitions, and greys out what is too dear', () => {
    const world = fixture((w) => ({
      ...w,
      player: { ...w.player, coins: 20 },
    }));
    const { blocks, html } = drawn(world, (w) => shop(w, registry, 'Pip'));
    const [list] = of(blocks, 'items');
    const egg = list!.items.find((i) => i.title === 'Adopt an egg')!;
    const cake = list!.items.find((i) => i.title === 'Seed cake')!;
    expect(egg.button).toMatchObject({ disabled: true, label: '200' });
    expect(cake.button).toMatchObject({ disabled: false });
    expect(html).toContain('Tock looks after everyone');
  });
});

describe('Weather', () => {
  it('forecasts three days and tells of the bridge, the machine and shelters', () => {
    const world = fixture(
      (w) => withState(w, 'river', { bridge: true }),
      (w) => withState(w, 'food-machine', { stock: 2 }),
      (w) => withState(w, 'shelter', { integrity: 0.3 }),
    );
    const { blocks, html } = drawn(world, (w) => weather(w, registry, 'Pip'));
    const [days] = of(blocks, 'items');
    expect(days!.items.map((d) => d.title)).toEqual([
      'Today',
      'Tomorrow',
      'Day after',
    ]);
    expect(days!.items[0]!.lines![0]).toBe('now');
    expect(days!.items[1]!.lines![0]).toMatch(/^in \d/);
    expect(of(blocks, 'bar')).toEqual([
      { kind: 'bar', label: 'Shelter', value: 0.3, tone: 'warn' },
    ]);
    expect(html).toContain('The bridge over the river is down');
    expect(html).toContain('Food machine: 2 left today.');
  });
});

describe('Words', () => {
  it('lists the lexicon by strength, faint below speakable', () => {
    const world = fixture((w) =>
      withState(w, 'Pip', {
        lexicon: {
          ball: { meaning: 'ball', strength: 0.9 },
          moss: { meaning: 'kin:Moss', strength: 0.1 },
        },
      }),
    );
    const { blocks, html } = drawn(world, (w) => words(w, registry, 'Pip'));
    const [lexicon] = of(blocks, 'items');
    expect(lexicon!.items).toEqual([
      { title: 'ball', lines: ['ball'], meter: 0.9 },
      { title: 'moss', lines: ['Moss'], meter: 0.1, tone: 'faint' },
    ]);
    expect(html).toContain('Three ways to teach words');
  });

  it('shows only how to teach while it knows no words', () => {
    const { html } = drawn(fixture(), (w) => words(w, registry, 'Pip'));
    expect(html).toContain('Three ways to teach words');
    expect(html).not.toContain('Faded words');
  });
});

describe('Mind', () => {
  it('gives each want a reason from what it believes, and every dream its dreamer', () => {
    const world = fixture(
      (w) =>
        withState(w, 'Pip', {
          biases: [
            {
              verb: 'play',
              target: 'ball',
              until: w.clock.simTime + 60_000,
              strength: 1.5,
              wish: true,
            },
          ],
          beliefs: [
            { about: 'ball', feel: 0.6, text: 'balls are fun', strength: 0.5 },
          ],
        }),
      (w) => ({
        ...w,
        dreams: [
          { simTime: 0, kith: 'Moss', text: 'a sea of carrots' },
          { simTime: 1, kith: null, text: 'a quiet night' },
        ],
      }),
    );
    const { blocks } = drawn(world, (w) => mind(w, registry, 'Pip'));
    const [wants, beliefs, dreams] = of(blocks, 'items');
    expect(wants!.items).toEqual([
      { title: 'Play with the ball', lines: ['“balls are fun”'], icon: '⚽' },
    ]);
    expect(beliefs!.items[0]).toMatchObject({
      title: '“balls are fun”',
      meter: 0.3,
    });
    expect(dreams!.items.map((d) => d.lines![0])).toEqual([
      'Day 1, 00:00',
      'Moss, Day 1, 00:00',
    ]);
  });

  it('falls back to its opinion when it holds no belief about the want', () => {
    const world = fixture((w) =>
      withState(w, 'Pip', {
        biases: [
          {
            verb: 'play',
            target: 'ball',
            until: w.clock.simTime + 60_000,
            strength: 1.5,
            wish: true,
          },
        ],
        opinions: { ball: 0.5 },
      }),
    );
    const { blocks } = drawn(world, (w) => mind(w, registry, 'Pip'));
    expect(of(blocks, 'items')[0]!.items[0]!.lines).toEqual(['“loves it”']);
  });
});

describe('Brain', () => {
  it('shows the scores the engine used in its last decision, in its order', () => {
    let world = garden();
    while (mindOf(world, 'Pip').lastScores.length === 0) {
      world = step(world, 200 * world.clock.scale, [], live).world;
    }
    const scores = mindOf(world, 'Pip').lastScores;
    const { blocks, html } = drawn(deepFreeze(world), (w) =>
      brain(w, registry, 'Pip', CTX),
    );
    const [table] = of(blocks, 'scores');
    expect(table!.rows.map((r) => r.score)).toEqual(scores.map((s) => s.score));
    expect(table!.rows.map((r) => r.best)).toEqual(
      scores.map((_, i) => i === 0),
    );
    for (const s of scores) expect(html).toContain(s.score.toFixed(2));
  });

  it('names each option it weighed, with a bar to the best', () => {
    const world = fixture((w) =>
      withState(w, 'Pip', {
        lastScores: [
          { verb: 'eat', target: 'carrot-1', score: 0.8 },
          { verb: 'approach', target: 'player', score: 0.4 },
          { verb: 'social', target: 'Moss', score: 0.2 },
          { verb: 'wander', target: null, score: -0.1 },
        ],
      }),
    );
    const { blocks } = drawn(world, (w) => brain(w, registry, 'Pip', CTX));
    const [table] = of(blocks, 'scores');
    expect(table!.rows.map((r) => [r.label, r.width])).toEqual([
      ['Eat a carrot', 100],
      ['Come to you', 50],
      ['Go to Moss', 25],
      ['Wander', 3],
    ]);
  });

  it('shows habits by strength, and when the river stops it at the bank', () => {
    const world = fixture((w) =>
      withState(w, 'Pip', {
        skills: ['hunger:eat:food'],
        values: { hunger: { eat: { food: 0.9 } } },
        opinions: { river: -1, beehive: -0.5 },
      }),
    );
    const { blocks, html } = drawn(world, (w) =>
      brain(w, registry, 'Pip', CTX),
    );
    const items = of(blocks, 'items').flatMap((b) => b.items);
    expect(items).toContainEqual({
      title: 'When hungry → eat food',
      lines: ['(strong)'],
    });
    expect(items).toContainEqual({ title: 'The beehive: avoids it' });
    expect(bars(blocks).River).toBe(1);
    expect(html).toContain('Pip stops at the bank.');
  });

  it('names its family among its relationships', () => {
    const world = fixture((w) =>
      withState(w, 'Pip', {
        parents: ['Moss'],
        bonds: {
          Moss: { familiarity: 1, affection: 0.7, trust: 0.5 },
        },
      }),
    );
    const { blocks } = drawn(world, (w) => brain(w, registry, 'Pip', CTX));
    expect(bars(blocks)['Moss (parent)']).toBe(0.7);
  });

  it('has nothing to show for an egg', () => {
    const world = fixture((w) =>
      withState(w, 'Pip', { stage: 'egg', hatchAt: GAME_DAY_MS * 9 }),
    );
    expect(drawn(world, (w) => brain(w, registry, 'Pip', CTX)).blocks).toEqual([
      { kind: 'text', text: 'Nothing to see yet.', tone: 'muted' },
    ]);
  });
});

describe('Memories', () => {
  it('lists moments newest first, with when each was', () => {
    const world = fixture((w) => ({
      ...w,
      moments: [
        { simTime: 0, kith: 'Pip', text: 'Pip hatched.' },
        {
          simTime: GAME_DAY_MS + 3_600_000,
          kith: 'Pip',
          text: 'Pip said “ball”.',
        },
      ],
    }));
    const { blocks } = drawn(world, memories);
    expect(of(blocks, 'items')[0]!.items).toEqual([
      { title: 'Pip said “ball”.', lines: ['Day 2, 01:00'] },
      { title: 'Pip hatched.', lines: ['Day 1, 00:00'] },
    ]);
  });
});

describe('Time', () => {
  it('skips 1, 6 and 24 hours, and presses the speed it runs at', () => {
    const { blocks } = drawn(fixture(), (w) => time(w, { ...CTX, speed: 60 }));
    const [skips, speeds, reset] = of(blocks, 'buttons');
    expect(skips!.buttons.map((b) => b.action)).toEqual([
      { kind: 'skip', hours: 1 },
      { kind: 'skip', hours: 6 },
      { kind: 'skip', hours: 24 },
    ]);
    expect(speeds!.buttons.map((b) => [b.label, b.pressed])).toEqual([
      ['Real time', false],
      ['60× speed', true],
    ]);
    expect(reset!.buttons[0]!.action).toEqual({ kind: 'startOver' });
  });
});
