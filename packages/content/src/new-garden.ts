import {
  createEntity,
  createWorld,
  GARDEN_TIME_SCALE,
  withEntity,
  type EntityInit,
  type World,
} from '@kith/engine';
import {
  CACTUS_X,
  DOCK_X,
  HILL_X,
  LEVER_X,
  RIVER_X,
  TREE_X,
} from './entity-types.js';
import { registry } from './registry.js';

/** A new garden opens at 08:00 on its first day. */
const START = 8 * 3_600_000;
/** The prototype's eggs hatched this many real ms after the garden began. */
const HATCH_REAL_MS = [40_000, 55_000] as const;

/**
 * The prototype's new game: two named eggs left by the shelter, Tock at the
 * dock, a ball, and the garden's plants, gadgets and critters where the
 * prototype laid them out.
 */
export function newGarden(
  seed: number,
  playerName: string,
  eggNames: readonly [string, string],
): World {
  const start = createWorld(seed);
  const eggs = eggNames.map((name, i): EntityInit => ({
    id: `kith-${i + 1}`,
    type: 'kith',
    x: [280, 380][i]!,
    state: {
      name,
      stage: 'egg',
      hatchAt: START + HATCH_REAL_MS[i]! * GARDEN_TIME_SCALE,
    },
  }));
  const inits: EntityInit[] = [
    ...eggs,
    { id: 'tock', type: 'tock', x: DOCK_X },
    { id: 'ball', type: 'ball', x: 330 },
    { id: 'river', type: 'river', x: RIVER_X },
    { id: 'shelter-1', type: 'shelter', x: 95 },
    ...[1, 0.55, 0.2].map((growth, i) => ({
      id: `carrot-${i + 1}`,
      type: 'carrot',
      x: 470 + 45 * i,
      state: { growth },
    })),
    {
      id: 'berry-bush-1',
      type: 'berry-bush',
      x: 1520,
      state: { berries: 2 },
    },
    { id: 'beehive', type: 'beehive', x: 1060 },
    { id: 'squirrel', type: 'squirrel', x: TREE_X },
    { id: 'butterfly-1', type: 'butterfly', x: 700 },
    { id: 'butterfly-2', type: 'butterfly', x: 2150 },
    { id: 'word-board', type: 'word-board', x: 830 },
    { id: 'music-box', type: 'music-box', x: 970 },
    { id: 'food-machine', type: 'food-machine', x: 1760 },
    { id: 'lever', type: 'lever', x: LEVER_X },
    { id: 'cactus', type: 'cactus', x: CACTUS_X },
    { id: 'tree', type: 'tree', x: TREE_X },
    { id: 'shade', type: 'shade', x: TREE_X },
    { id: 'flowers', type: 'flowers', x: HILL_X },
  ];
  const world = inits.reduce(
    (next, init) => withEntity(next, createEntity(registry, init)),
    {
      ...start,
      clock: { ...start.clock, simTime: START },
      player: { ...start.player, name: playerName },
    },
  );
  return { ...world, selectedKith: 'kith-1' };
}
