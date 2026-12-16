import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { prototypeWorld } from '../packages/content/src/index.js';
import * as Port from '../packages/legacy-sim/src/index.js';

const PROTOTYPE = new URL('../prototype/sim.js', import.meta.url).pathname;
const require = createRequire(import.meta.url);
const NOW = Date.UTC(2026, 0, 1);
const HOUR = 3600e3;

afterEach(() => {
  vi.restoreAllMocks();
});

/** A month-old garden, saved the way the game's `save()` sends it. */
function savedGarden(seed: number): unknown {
  const stream = { rng: Port.rngSeed(seed) };
  vi.spyOn(Math, 'random').mockImplementation(() => Port.random(stream));
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
  delete require.cache[PROTOTYPE];
  const S = require(PROTOTYPE) as typeof Port;
  const w = S.newWorld(seed, NOW, 'Alex', 'Pip', 'Moss');
  for (const c of w.kith) c.hatchAt = NOW;
  w.sitterUntil = NOW + 2000 * HOUR;
  w.offset = 30 * 24 * HOUR;
  S.catchUp(w, NOW);
  return JSON.parse(
    JSON.stringify(w, (key, value: unknown) =>
      key === 'creature' ? undefined : value,
    ),
  );
}

describe('a prototype save', () => {
  it.each([101, 102, 103])(
    'is stored as the game wrote it (seed %i)',
    (seed) => {
      const save = savedGarden(seed);
      const parsed = prototypeWorld.safeParse(save);
      expect(parsed.error).toBeUndefined();
      expect(parsed.data).toEqual(save);
    },
  );
});
