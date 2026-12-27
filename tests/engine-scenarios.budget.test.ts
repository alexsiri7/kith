import { describe, expect, it } from 'vitest';
import {
  BALANCE,
  breaches,
} from '../packages/legacy-sim/src/scenarios/balance.js';
import {
  runScenario,
  type Stats,
} from '../packages/legacy-sim/src/scenarios/harness.js';
import { engineSim } from './engine-sim.js';
import { timesLegacy } from './times-legacy.js';

describe('the timed balance scenarios on the engine', () => {
  for (const { name, scenario, limits } of BALANCE) {
    const { maxTimesLegacy } = limits;
    if (maxTimesLegacy === undefined) continue;
    // The timeout only stops a hang: the budget is the ratio.
    it(name, { timeout: 120_000 }, () => {
      let s!: Stats;
      const times = timesLegacy(scenario, () => {
        s = runScenario(engineSim, scenario);
      });
      expect(breaches(s, limits), JSON.stringify(s)).toEqual([]);
      expect(times).toBeLessThan(maxTimesLegacy);
    });
  }
});
