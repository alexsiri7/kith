import { describe, expect, it } from 'vitest';
import { catchUp, DAY, newWorld } from './index.js';
import { BALANCE, breaches } from './scenarios/balance.js';
import { runScenario } from './scenarios/harness.js';
import { legacySim } from './scenarios/legacy.js';

const NOW = Date.UTC(2026, 9, 14, 9);

describe('the balance scenarios on legacy-sim', () => {
  for (const { name, scenario, limits: l } of BALANCE) {
    // A time budget is a multiple of legacy-sim's own time.
    if (l.maxTimesLegacy !== undefined) continue;
    it(name, { timeout: 60_000 }, () => {
      const s = runScenario(legacySim, scenario);
      expect(breaches(s, l), JSON.stringify(s)).toEqual([]);
    });
  }

  it('counts the events the log no longer holds', () => {
    const { events } = legacySim.run({
      seed: 600,
      kith: 4,
      coins: 100,
      days: 3,
      present: false,
    });
    const counted = Object.values(events).reduce((a, b) => a + b, 0);
    expect(counted).toBeGreaterThan(800);
  });

  it('tallies only the Kith a garden started with, not their young', () => {
    const { kith, events } = legacySim.run({
      seed: 600,
      kith: 2,
      coins: 100,
      days: 7,
      present: false,
    });
    expect(events.hatch).toBeGreaterThan(2);
    expect(kith).toHaveLength(2);
  });

  it('turns out the same world from the same seed', () => {
    const run = () => {
      const w = newWorld(7, NOW, 'A', 'Pip', 'Moss');
      w.offset = DAY;
      catchUp(w, NOW);
      return w;
    };
    expect(run()).toEqual(run());
  });
});
