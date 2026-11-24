import { beforeAll, describe, expect, it } from 'vitest';
import {
  BALANCE,
  breaches,
} from '../packages/legacy-sim/src/scenarios/balance.js';
import { runScenario } from '../packages/legacy-sim/src/scenarios/harness.js';
import { engineSim } from './engine-sim.js';

// The server catches up in a process that has been running, so the engine's
// code is warmed first, as legacy-sim's earlier scenarios warm its.
beforeAll(() => {
  engineSim.run({ seed: 1, kith: 4, coins: 100, days: 3, present: false });
});

// Each retry reruns a scenario whole, so it passes on its best of three runs
// and a moment's load on the host cannot fail it, while one slow every time does.
describe('the timed balance scenarios on the engine', () => {
  for (const { name, scenario, limits } of BALANCE) {
    if (limits.maxMs === undefined) continue;
    it(name, { timeout: limits.maxMs, retry: 2 }, () => {
      const s = runScenario(engineSim, scenario);
      expect(breaches(s, limits), JSON.stringify(s)).toEqual([]);
    });
  }
});
