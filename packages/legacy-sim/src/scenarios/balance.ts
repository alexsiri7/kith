import type { Scenario, Stats } from './harness.js';

/**
 * The garden's balance, as thresholds every simulation must meet, legacy-sim
 * and the engine alike. Deaths are counted over all seeds, everything else is
 * a mean.
 */
export interface Limits {
  maxDeaths?: number;
  minTockSpent?: number;
  maxTockSpent?: number;
  /** Share of the Kith that have learned to keep away from the river. */
  minRiverAvoiders?: number;
  /** Share of the player's time. */
  maxResting?: number;
  /** Share of the player's time spent playing or following its wishes. */
  minPlayingOrWishing?: number;
  minMeals?: number;
  /**
   * Time budget for running the scenario, as a multiple of legacy-sim's time
   * for it on the same host.
   */
  maxTimesLegacy?: number;
}

const HAND_NEAR = { x: 400, y: 300 };

export const BALANCE: readonly {
  name: string;
  scenario: Scenario;
  limits: Limits;
}[] = [
  {
    name: '1 Kith left alone for 24h with no coins survives cheaply',
    scenario: { kith: 1, days: 1, coins: 0 },
    limits: { maxDeaths: 0, maxTockSpent: 30 },
  },
  {
    name: '1 Kith left alone for 3 days with no coins',
    scenario: { kith: 1, days: 3, coins: 0 },
    limits: { maxDeaths: 1 },
  },
  {
    name: '2 Kith left alone for 3 days with 100 coins',
    scenario: { kith: 2, days: 3, coins: 100 },
    limits: { maxDeaths: 2 },
  },
  {
    name: '4 Kith left alone for 3 days with 100 coins cost Tock a lot',
    scenario: { kith: 4, days: 3, coins: 100 },
    limits: { minTockSpent: 500 },
  },
  {
    name: 'a Kith left alone for 2 days learns to avoid the river',
    scenario: { kith: 1, days: 2, coins: 0 },
    limits: { minRiverAvoiders: 0.7 },
  },
  {
    name: 'a Kith with the player for 40 minutes is lively',
    scenario: {
      kith: 1,
      coins: 0,
      present: { minutes: 40, hand: HAND_NEAR },
    },
    /**
     * Intended difference: the engine has no rule-made wishes, which legacy-sim
     * makes as the app did without Claude; the engine leaves wishes to the
     * cortex. Its Kith wish for nothing here, so a chase counts as play
     * instead: the prototype's Kith chased critters only when they wished to.
     */
    limits: { maxResting: 0.6, minMeals: 1, minPlayingOrWishing: 0.25 },
  },
  {
    name: 'catching up 7 days with 4 Kith is quick',
    scenario: { seeds: [600], kith: 4, days: 7, coins: 100 },
    // A healthy engine takes 4 to 6 times as long; the rest is room for noise.
    limits: { maxTimesLegacy: 8 },
  },
];

type Measured = Omit<Limits, 'maxTimesLegacy'>;

/** What each limit measures, and whether a value is within it. */
const CHECKS: Record<
  keyof Measured,
  readonly [(s: Stats) => number, (value: number, limit: number) => boolean]
> = {
  maxDeaths: [(s) => s.deaths, (v, l) => v <= l],
  minTockSpent: [(s) => s.tockSpent, (v, l) => v > l],
  maxTockSpent: [(s) => s.tockSpent, (v, l) => v < l],
  minRiverAvoiders: [(s) => s.riverAvoiders, (v, l) => v >= l],
  maxResting: [(s) => s.activity.resting, (v, l) => v < l],
  minPlayingOrWishing: [
    (s) => s.activity.playing + s.activity.wishing,
    (v, l) => v > l,
  ],
  minMeals: [(s) => s.meals, (v, l) => v >= l],
};

/**
 * Each limit `stats` is outside of, with its value. `maxTimesLegacy` is not in
 * the stats: the test that times the scenario checks it.
 */
export function breaches(stats: Stats, limits: Limits): string[] {
  return (Object.keys(CHECKS) as (keyof Measured)[]).flatMap((name) => {
    const limit = limits[name];
    const [measure, within] = CHECKS[name];
    const value = measure(stats);
    return limit === undefined || within(value, limit)
      ? []
      : [`${name} ${limit}: ${value}`];
  });
}
