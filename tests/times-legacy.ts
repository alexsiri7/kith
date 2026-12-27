import {
  runScenario,
  type Scenario,
} from '../packages/legacy-sim/src/scenarios/harness.js';
import { legacySim } from '../packages/legacy-sim/src/scenarios/legacy.js';

const WARM_UPS = 2;
const ROUNDS = 3;

/**
 * How many times as long `run` takes as legacy-sim takes over `scenario`. A
 * slow host slows both, so the answer is about the code, where a time in
 * milliseconds is also about the host. The two run by turns, so that load
 * coming and going falls on both, and each counts its best round, the one
 * least disturbed. The first rounds only warm the code, as the server catches
 * up in a process that has been running.
 */
export function timesLegacy(scenario: Scenario, run: () => unknown): number {
  let legacy = Infinity;
  let own = Infinity;
  for (let round = 0; round < WARM_UPS + ROUNDS; round++) {
    const legacyMs = time(() => runScenario(legacySim, scenario));
    if (round === 0) continue; // legacy-sim takes longer to warm
    const ownMs = time(run);
    if (round < WARM_UPS) continue;
    legacy = Math.min(legacy, legacyMs);
    own = Math.min(own, ownMs);
  }
  return own / legacy;
}

function time(run: () => unknown): number {
  const start = performance.now();
  run();
  return performance.now() - start;
}
