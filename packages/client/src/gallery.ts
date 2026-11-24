import { DOCK_X, registry, TREE_X } from '@kith/content';
import {
  createEntity,
  createWorld,
  GAME_DAY_MS,
  withEntity,
  type Act,
  type EntityId,
  type EntityInit,
  type World,
} from '@kith/engine';
import { camera, centredOn } from './camera.js';
import type { Paint } from './paint.js';
import { sceneOf, visible } from './renderer.js';

const HOUR_MS = 3_600_000;

/** Noon on the third day of a garden whose seed keeps it dry then. */
export const NOON = 2 * GAME_DAY_MS + 12 * HOUR_MS;
const MIDNIGHT = 3 * GAME_DAY_MS;
const SEED = 7;

const adult = { stage: 'adult', hatchAt: null, born: 0 } as const;

/** An act under way towards `tx`, not yet engaged. */
const going = (verb: string, tx: number, target: EntityId | null): Act => ({
  verb,
  target: target === null ? null : { kind: 'entity', id: target },
  type: null,
  category: 'self',
  need: 'bored',
  before: {},
  until: NOON + HOUR_MS,
  tx,
  engagedUntil: null,
  done: false,
});

function worldWith(simTime: number, inits: readonly EntityInit[]): World {
  let world: World = {
    ...createWorld(SEED),
    clock: { ...createWorld(SEED).clock, simTime },
  };
  for (const init of inits)
    world = withEntity(world, createEntity(registry, init));
  return world;
}

/** One entity of a type drawn in one of its states. */
export interface GalleryCase {
  readonly type: string;
  readonly label: string;
  readonly world: World;
  readonly entity: EntityId;
  /** Whether the player is pointing at the sky. */
  readonly skyPointed: boolean;
}

interface CaseSpec {
  readonly label: string;
  readonly init: Omit<EntityInit, 'id' | 'type' | 'x'> & {
    readonly x?: number;
  };
  /** Others it needs beside it, such as the river a lever works. */
  readonly with?: readonly EntityInit[];
  readonly at?: number;
  readonly skyPointed?: boolean;
}

const X = 400;
const kithAt = (id: string, x: number, state: object = {}): EntityInit => ({
  id,
  type: 'kith',
  x,
  state: { ...adult, name: id, ...state },
});

const SPECS: Readonly<Record<string, readonly CaseSpec[]>> = {
  kith: [
    {
      label: 'egg',
      init: { state: { stage: 'egg', hatchAt: NOON + GAME_DAY_MS } },
    },
    {
      label: 'egg about to hatch',
      init: { state: { stage: 'egg', hatchAt: NOON + 1_000 } },
    },
    ...(['baby', 'child', 'adult', 'elder'] as const).map((stage) => ({
      label: stage,
      init: { state: { ...adult, name: 'Pip', stage } },
    })),
    {
      label: 'asleep',
      init: { state: { ...adult, name: 'Pip', asleep: true } },
    },
    {
      label: 'cold and shivering',
      init: {
        state: {
          ...adult,
          name: 'Pip',
          needs: {
            hunger: 0.2,
            cold: 0.9,
            tired: 0,
            bored: 0,
            lonely: 0,
            fear: 0,
          },
        },
      },
    },
    {
      label: 'scared',
      init: {
        state: {
          ...adult,
          name: 'Pip',
          needs: {
            hunger: 0.2,
            cold: 0,
            tired: 0,
            bored: 0,
            lonely: 0,
            fear: 0.8,
          },
        },
      },
    },
    {
      label: 'walking to the ball, eyes on it',
      init: {
        state: { ...adult, name: 'Pip', act: going('play', X + 200, 'ball') },
      },
      with: [{ id: 'ball', type: 'ball', x: X + 200 }],
    },
    {
      label: 'looking where the player pointed',
      init: {
        state: {
          ...adult,
          name: 'Pip',
          look: { x: X - 150, until: NOON + 10_000 },
        },
      },
    },
    {
      label: 'gazing up at the sky',
      init: {
        state: { ...adult, name: 'Pip', look: { x: X, until: NOON + 10_000 } },
      },
      skyPointed: true,
    },
    {
      label: 'dancing to the music box',
      init: { state: { ...adult, name: 'Pip' } },
      with: [
        {
          id: 'music-box',
          type: 'music-box',
          x: X + 100,
          state: { playingUntil: NOON + HOUR_MS },
        },
      ],
    },
    {
      label: 'in the river',
      init: {
        state: {
          ...adult,
          name: 'Pip',
          inZone: { zone: 'river', from: -1, until: NOON + 10_000 },
        },
      },
      with: [{ id: 'river', type: 'river', x: X }],
    },
    {
      label: 'selected, with its ring and name',
      init: { state: { ...adult, name: 'Pip' } },
      with: [kithAt('Moss', X + 300)],
    },
    { label: 'dead', init: { state: { ...adult, name: 'Pip', alive: false } } },
  ],
  tock: [
    { label: 'pottering', init: {} },
    {
      label: 'on a task',
      init: { state: { task: { kind: 'buy', kith: 'Pip' } } },
      with: [kithAt('Pip', X - 200)],
    },
    {
      label: 'carrying a cake',
      init: { state: { task: { kind: 'feed', kith: 'Pip', item: 'cake' } } },
      with: [
        kithAt('Pip', X - 200),
        { id: 'cake', type: 'cake', x: X, carriedBy: 'tock' },
      ],
    },
  ],
  ball: [
    { label: 'at rest', init: {} },
    { label: 'in the air', init: { state: { h: 40, vh: 10, vx: 30 } } },
    { label: 'carried', init: { carriedBy: 'Pip' }, with: [kithAt('Pip', X)] },
  ],
  doll: [
    { label: 'on the ground', init: {} },
    { label: 'held by the player', init: { heldByPlayer: true, y: 300 } },
  ],
  top: [
    { label: 'still', init: {} },
    { label: 'spinning', init: { state: { spinUntil: NOON + 10_000 } } },
  ],
  cake: [
    { label: 'fresh', init: { state: { born: NOON } } },
    { label: 'rotten', init: { state: { born: 0, rotten: true } } },
  ],
  berry: [
    { label: 'fresh', init: { state: { born: NOON } } },
    { label: 'rotten', init: { state: { born: 0, rotten: true } } },
  ],
  honey: [
    { label: 'on the ground', init: {} },
    { label: 'carried', init: { carriedBy: 'Pip' }, with: [kithAt('Pip', X)] },
  ],
  'mushroom-brown': [
    { label: 'on the ground', init: {} },
    { label: 'carried', init: { carriedBy: 'Pip' }, with: [kithAt('Pip', X)] },
  ],
  'mushroom-red': [
    { label: 'on the ground', init: {} },
    { label: 'carried', init: { carriedBy: 'Pip' }, with: [kithAt('Pip', X)] },
  ],
  river: [
    { label: 'bridge raised', init: { state: { bridge: false } } },
    { label: 'bridge lowered', init: { state: { bridge: true } } },
    { label: 'at night', init: {}, at: MIDNIGHT },
  ],
  beehive: [
    { label: 'calm, with honey', init: { state: { honey: 2, anger: 0 } } },
    { label: 'angry, no honey', init: { state: { honey: 0, anger: 1 } } },
    {
      label: 'swarming a Kith',
      init: {
        state: { anger: 0.8, swarm: { victim: 'Pip', until: NOON + 10_000 } },
      },
      with: [kithAt('Pip', X + 60)],
    },
  ],
  cactus: [
    { label: 'by day', init: {} },
    { label: 'at night', init: {}, at: MIDNIGHT },
  ],
  lever: [
    {
      label: 'bridge raised',
      init: {},
      with: [{ id: 'river', type: 'river', x: X + 100 }],
    },
    {
      label: 'bridge lowered',
      init: {},
      with: [
        { id: 'river', type: 'river', x: X + 100, state: { bridge: true } },
      ],
    },
  ],
  'word-board': [
    { label: 'idle', init: {} },
    {
      label: 'showing “ball”',
      init: { state: { shown: 0, shownUntil: NOON + 10_000 } },
    },
    {
      label: 'showing “music”',
      init: { state: { shown: 14, shownUntil: NOON + 10_000 } },
    },
  ],
  'food-machine': [
    { label: 'full', init: { state: { stock: 3 } } },
    { label: 'one left', init: { state: { stock: 1 } } },
    { label: 'empty', init: { state: { stock: 0 } } },
  ],
  'music-box': [
    { label: 'quiet', init: {} },
    { label: 'playing', init: { state: { playingUntil: NOON + 10_000 } } },
  ],
  carrot: [
    { label: 'sprouting', init: { state: { growth: 0.2 } } },
    { label: 'growing', init: { state: { growth: 0.6 } } },
    { label: 'ripe', init: { state: { growth: 1 } } },
  ],
  'berry-bush': [
    { label: 'bare', init: { state: { berries: 0 } } },
    { label: 'two berries', init: { state: { berries: 2 } } },
    { label: 'full', init: { state: { berries: 4 } } },
  ],
  shelter: [
    { label: 'sound', init: { state: { integrity: 1 } } },
    { label: 'worn', init: { state: { integrity: 0.5 } } },
    { label: 'damaged', init: { state: { integrity: 0.2, damaged: true } } },
  ],
  tree: [
    { label: 'by day', init: {} },
    { label: 'at night', init: {}, at: MIDNIGHT },
  ],
  flowers: [
    { label: 'on the hill by day', init: {} },
    { label: 'on the hill at night', init: {}, at: MIDNIGHT },
  ],
  squirrel: [
    { label: 'pottering right', init: { state: { tx: X + 100 } } },
    {
      label: 'fleeing left',
      init: { state: { fleeing: { tx: X - 120, until: NOON + 10_000 } } },
    },
    {
      label: 'up the tree',
      init: { state: { hidden: true } },
      with: [{ id: 'tree', type: 'tree', x: X }],
    },
  ],
  butterfly: [
    { label: 'flying', init: {} },
    { label: 'hidden (draws nothing)', init: { state: { hidden: true } } },
  ],
  shade: [
    { label: 'by day (an unseen resting spot)', init: {} },
    { label: 'at night (an unseen resting spot)', init: {}, at: MIDNIGHT },
  ],
};

/** Every entity type the content registers, each in several states. */
export const GALLERY: readonly GalleryCase[] = Object.entries(SPECS).flatMap(
  ([type, specs]) =>
    specs.map((spec) => {
      const id = type === 'kith' ? 'Pip' : type;
      const { x = X, ...init } = spec.init;
      const world = worldWith(spec.at ?? NOON, [
        ...(spec.with ?? []),
        { id, type, x, ...init },
      ]);
      return {
        type,
        label: spec.label,
        world: type === 'kith' ? { ...world, selectedKith: id } : world,
        entity: id,
        skyPointed: spec.skyPointed ?? false,
      };
    }),
);

/** The prototype's garden at noon, with two young Kith, for the client to show. */
export function garden(): World {
  const world = worldWith(NOON, [
    kithAt('Pip', 300, { stage: 'child' }),
    kithAt('Moss', 620),
    { id: 'tock', type: 'tock', x: DOCK_X },
    { id: 'shelter', type: 'shelter', x: 95 },
    { id: 'tree', type: 'tree', x: TREE_X },
    { id: 'shade', type: 'shade', x: TREE_X },
    { id: 'squirrel', type: 'squirrel', x: 450 },
    ...[470, 515, 560].map((x, i) => ({
      id: `carrot-${i + 1}`,
      type: 'carrot',
      x,
      state: { growth: i === 1 ? 1 : 0.5 },
    })),
    { id: 'ball', type: 'ball', x: 640 },
    { id: 'doll', type: 'doll', x: 200 },
    { id: 'word-board', type: 'word-board', x: 830 },
    { id: 'top', type: 'top', x: 900 },
    { id: 'music-box', type: 'music-box', x: 970 },
    { id: 'beehive', type: 'beehive', x: 1060 },
    { id: 'lever', type: 'lever', x: 1135 },
    { id: 'river', type: 'river', x: 1240 },
    { id: 'berry-bush', type: 'berry-bush', x: 1520, state: { berries: 3 } },
    { id: 'butterfly-1', type: 'butterfly', x: 600 },
    { id: 'butterfly-2', type: 'butterfly', x: 1600 },
    { id: 'food-machine', type: 'food-machine', x: 1760 },
    { id: 'cactus', type: 'cactus', x: 2090 },
    { id: 'flowers', type: 'flowers', x: 2250 },
  ]);
  return { ...world, selectedKith: 'Pip' };
}

/** Draws a case's entity and what it carries, as the renderer would, at real time `t`. */
export function drawCase(g: Paint, shown: GalleryCase, t: number): void {
  const { world } = shown;
  const scene = sceneOf(world, registry, t, shown.skyPointed);
  const { x } = world.entities[shown.entity]!;
  for (const { entity, sprite, at } of visible(
    world,
    registry,
    camera(centredOn(x)),
  )) {
    if (entity.id !== shown.entity && entity.carriedBy !== shown.entity) {
      continue;
    }
    sprite.draw(g, entity, scene, at);
    sprite.front?.(g, entity, scene);
  }
}
