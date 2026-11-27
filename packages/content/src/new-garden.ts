import {
  createEntity,
  createWorld,
  GARDEN_TIME_SCALE,
  withEntity,
  type EntityInit,
  type World,
} from '@kith/engine';
import {
  BOARD_X,
  BUSH_BERRIES,
  BUSH_X,
  BUTTERFLY_XS,
  CACTUS_X,
  CARROT_GROWTH,
  CARROT_XS,
  DOCK_X,
  FOOD_MACHINE_X,
  HILL_X,
  HIVE_X,
  LEVER_X,
  MUSIC_X,
  RIVER_X,
  SHELTER_X,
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
    { id: 'shelter-1', type: 'shelter', x: SHELTER_X },
    ...CARROT_GROWTH.map((growth, i) => ({
      id: `carrot-${i + 1}`,
      type: 'carrot',
      x: CARROT_XS[i]!,
      state: { growth },
    })),
    {
      id: 'berry-bush-1',
      type: 'berry-bush',
      x: BUSH_X,
      state: { berries: BUSH_BERRIES },
    },
    { id: 'beehive', type: 'beehive', x: HIVE_X },
    { id: 'squirrel', type: 'squirrel', x: TREE_X },
    ...BUTTERFLY_XS.map((x, i) => ({
      id: `butterfly-${i + 1}`,
      type: 'butterfly',
      x,
    })),
    { id: 'word-board', type: 'word-board', x: BOARD_X },
    { id: 'music-box', type: 'music-box', x: MUSIC_X },
    { id: 'food-machine', type: 'food-machine', x: FOOD_MACHINE_X },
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
