import { describe, expect, it } from 'vitest';
import {
  BALANCE,
  breaches,
} from '../packages/legacy-sim/src/scenarios/balance.js';
import { runScenario } from '../packages/legacy-sim/src/scenarios/harness.js';
import { engineSim } from './engine-sim.js';

// Scenarios with a time budget run alone, in engine-scenarios.budget.test.ts.
describe('the balance scenarios on the engine', () => {
  for (const { name, scenario, limits } of BALANCE) {
    if (limits.maxTimesLegacy !== undefined) continue;
    it(name, { timeout: 120_000 }, () => {
      const s = runScenario(engineSim, scenario);
      expect(breaches(s, limits), JSON.stringify(s)).toEqual([]);
    });
  }
});
