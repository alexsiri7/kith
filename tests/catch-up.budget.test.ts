import { expect, it } from 'vitest';
import {
  ENTITY_TYPES,
  NEEDS,
  TREE_X,
} from '../packages/content/src/entity-types.js';
import { MEANINGS } from '../packages/content/src/meanings.js';
import { KITH_MIND } from '../packages/content/src/tunables.js';
import { VERBS } from '../packages/content/src/verbs.js';
import {
  catchUp,
  createEntity,
  createRegistry,
  createWorld,
  deserialiseWorld,
  GAME_DAY_MS,
  serialiseWorld,
  type EntityType,
} from '../packages/engine/src/index.js';
import { BALANCE } from '../packages/legacy-sim/src/scenarios/balance.js';
import { timesLegacy } from './times-legacy.js';

// Dead Kith cost nothing, so the budget is measured on Kith that never go
// hungry. Nor does the garden have a food machine: Kith that are never hungry
// leave its cakes to pile up.
const fed: EntityType['mind'] = {
  ...KITH_MIND,
  needs: { ...KITH_MIND.needs, hunger: { awake: 0, asleep: 0 } },
};
const registry = createRegistry({
  types: ENTITY_TYPES.map((t) => (t.id === 'kith' ? { ...t, mind: fed } : t)),
  needs: NEEDS,
  meanings: MEANINGS,
  verbs: VERBS,
});

function garden() {
  const inits = [
    ...['Pip', 'Mo', 'Bo', 'Lu'].map((name, i) => ({
      id: `kith-${i + 1}`,
      type: 'kith',
      x: 300 + i * 40,
      state: { name, stage: 'adult', born: 0 },
    })),
    { id: 'river', type: 'river', x: 1240, state: { bridge: true } },
    { id: 'lever', type: 'lever', x: 1100 },
    { id: 'beehive', type: 'beehive', x: 1060 },
    { id: 'cactus', type: 'cactus', x: 2090 },
    { id: 'top', type: 'top', x: 500 },
    { id: 'ball', type: 'ball', x: 700 },
    { id: 'cake', type: 'cake', x: 600 },
    { id: 'carrot', type: 'carrot', x: 160 },
    { id: 'berry-bush', type: 'berry-bush', x: 1600 },
    { id: 'shelter', type: 'shelter', x: 900 },
    { id: 'shade', type: 'shade', x: TREE_X },
  ];
  const entities = inits.map((init) => createEntity(registry, init));
  return {
    ...createWorld(600),
    entities: Object.fromEntries(entities.map((e) => [e.id, e])),
  };
}

const timed = BALANCE.find((b) => b.limits.maxTimesLegacy !== undefined)!;

// The budget of the timed balance scenario, also a week away with 4 Kith. The
// timeout only stops a hang: the budget is the ratio.
it(
  'catching up 7 days (42 game days) with 4 Kith is quick',
  { timeout: 120_000 },
  () => {
    let world = garden();
    const times = timesLegacy(timed.scenario, () => {
      world = catchUp(garden(), registry, 42 * GAME_DAY_MS).world;
    });
    const alive = Object.values(world.entities).filter(
      (e) => e.type === 'kith' && (e.state as { alive: boolean }).alive,
    );
    expect(alive).toHaveLength(6);
    const saved = serialiseWorld(world);
    expect(serialiseWorld(deserialiseWorld(saved, registry))).toBe(saved);
    expect(times).toBeLessThan(timed.limits.maxTimesLegacy!);
  },
);
