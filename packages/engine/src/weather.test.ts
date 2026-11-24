import { describe, expect, it } from 'vitest';
import { GAME_DAY_MS } from './clock.js';
import { forecast, skyBodies, weatherAt, weatherBetween } from './weather.js';

const HOUR_MS = 3_600_000;
const SEEDS = [0, 1, 600, 619, 0xffffffff];

describe('weatherAt', () => {
  it('is determined by the seed and game time', () => {
    const t = 3 * GAME_DAY_MS + 7 * HOUR_MS;
    expect(weatherAt(42, t)).toEqual(weatherAt(42, t));
    const days = Array.from({ length: 30 }, (_, d) => d * GAME_DAY_MS);
    expect(days.map((d) => weatherAt(1, d))).not.toEqual(
      days.map((d) => weatherAt(2, d)),
    );
  });

  it('is night before 6:30 and from 21:30', () => {
    for (let minutes = 0; minutes < 24 * 60; minutes += 15) {
      const { night, hour } = weatherAt(7, 5 * GAME_DAY_MS + minutes * 60_000);
      expect(night).toBe(hour < 6.5 || hour >= 21.5);
    }
  });

  it('snows only when it rains below 1 °C, and storms always rain', () => {
    for (const seed of SEEDS) {
      for (let t = 0; t < 60 * GAME_DAY_MS; t += HOUR_MS / 2) {
        const w = weatherAt(seed, t);
        expect(w.snow).toBe(w.rain && w.temp < 1);
        if (w.storm) expect(w.rain).toBe(true);
      }
    }
  });
});

describe('forecast', () => {
  it('foretells the next three days as the weather turns out', () => {
    for (const seed of SEEDS) {
      for (let d = 0; d < 100; d += 3) {
        const days = forecast(seed, d * GAME_DAY_MS + 9 * HOUR_MS);
        expect(days.map((f) => f.day)).toEqual([d, d + 1, d + 2]);
        for (const f of days) {
          expect(f.start).toBe(f.day * GAME_DAY_MS);
          let storm = false;
          let rain = false;
          let lo = Infinity;
          let hi = -Infinity;
          for (let t = f.start; t < f.start + GAME_DAY_MS; t += 360_000) {
            const w = weatherAt(seed, t);
            storm ||= w.storm;
            rain ||= w.rain;
            lo = Math.min(lo, w.temp);
            hi = Math.max(hi, w.temp);
          }
          expect({ storm: f.storm, rain: f.rain }).toEqual({ storm, rain });
          expect(lo).toBeGreaterThanOrEqual(f.lo - 2);
          expect(hi).toBeLessThanOrEqual(f.hi + 2);
          expect(f.snow).toBe(f.rain && f.lo < 1);
        }
      }
    }
  });
});

describe('weatherBetween', () => {
  it('counts each storm once, from the hour it begins', () => {
    for (const seed of SEEDS) {
      const to = 20 * GAME_DAY_MS;
      let onsets = 0;
      for (let t = HOUR_MS; t <= to; t += HOUR_MS) {
        if (weatherAt(seed, t).storm && !weatherAt(seed, t - 1).storm) onsets++;
      }
      expect(weatherBetween(seed, 0, to).storms).toBe(onsets);
      const halves =
        weatherBetween(seed, 0, to / 2).storms +
        weatherBetween(seed, to / 2, to).storms;
      expect(halves).toBe(onsets);
    }
  });

  it('reports frost as the prototype logs it, carrying a freeze into the window', () => {
    for (const seed of SEEDS) {
      const days = 30;
      const frostAt: number[] = [];
      let freeze = false;
      for (let t = 0; t <= days * GAME_DAY_MS; t += 360_000) {
        const { temp } = weatherAt(seed, t);
        if (temp < 1 && !freeze) {
          freeze = true;
          frostAt.push(t);
        }
        if (temp > 3) freeze = false;
      }
      for (let h = 0; h < (days - 1) * 24; h += 5) {
        const from = h * 3_600_000;
        const to = from + GAME_DAY_MS;
        expect(weatherBetween(seed, from, to).frost).toBe(
          frostAt.some((t) => t > from && t <= to),
        );
      }
    }
  });

  it('does not report frost again before a carried-in freeze has thawed', () => {
    const from = 2_721_600_000;
    const temp = weatherAt(0, from).temp;
    expect(temp).toBeGreaterThanOrEqual(1);
    expect(temp).toBeLessThanOrEqual(3);
    expect(weatherBetween(0, from, from + GAME_DAY_MS).frost).toBe(false);
  });

  it('agrees with a from-0 reference trace even when from is off the sample grid', () => {
    // Real disconnect timestamps are not multiples of SAMPLE_MS (360_000 ms),
    // so the hysteresis read at `from` must come off a grid fixed at the
    // world's epoch, not one re-anchored to `from` itself.
    for (const seed of SEEDS) {
      const days = 59;
      const frostAt: number[] = [];
      let freeze = false;
      for (let t = 0; t <= days * GAME_DAY_MS; t += 360_000) {
        const { temp } = weatherAt(seed, t);
        if (temp < 1 && !freeze) {
          freeze = true;
          frostAt.push(t);
        }
        if (temp > 3) freeze = false;
      }
      for (let h = 0; h < (days - 1) * 24; h += 7) {
        const from = h * HOUR_MS + 60_000; // one minute off the sample grid
        const to = from + GAME_DAY_MS;
        expect(weatherBetween(seed, from, to).frost).toBe(
          frostAt.some((t) => t > from && t <= to),
        );
      }
    }
  });

  it('carries a freeze beginning exactly at from as already live, not newly occurring', () => {
    const from = 156_600_000;
    expect(from % 360_000).toBe(0);
    expect(weatherBetween(0, from, from + GAME_DAY_MS).frost).toBe(false);
  });
});

describe('skyBodies', () => {
  it('shows rain while raining, else the sun by day and the moon by night', () => {
    const base = weatherAt(1, 0);
    expect(skyBodies({ ...base, rain: true })).toEqual(['rain']);
    expect(skyBodies({ ...base, rain: false, night: true })).toEqual([
      'moon',
      'cloud',
      'star',
    ]);
    expect(skyBodies({ ...base, rain: false, night: false })).toEqual([
      'sun',
      'cloud',
      'sky',
    ]);
  });
});
