import type { Weather } from '@kith/engine';
import { describe, expect, it } from 'vitest';
import { mix } from './paint.js';
import { darkness, skyColour, skyOrb } from './sky.js';

const at = (hour: number, rest: Partial<Weather> = {}): Weather => ({
  temp: 15,
  storm: false,
  rain: false,
  snow: false,
  night: hour < 6.5 || hour >= 21.5,
  hour,
  day: 0,
  ...rest,
});

describe('the sky', () => {
  it('darkens through dusk and lightens through dawn', () => {
    expect(darkness(at(12))).toBe(0);
    expect(darkness(at(20))).toBe(0);
    expect(darkness(at(20.75))).toBeCloseTo(0.5);
    expect(darkness(at(21))).toBeCloseTo(2 / 3);
    expect(darkness(at(23))).toBe(1);
    expect(darkness(at(3))).toBe(1);
    expect(darkness(at(7))).toBeCloseTo(0.5);
    expect(darkness(at(7.5))).toBe(0);
  });

  it('blends its colour between the hours', () => {
    expect(skyColour(at(8))).toBe(mix('#e8b08a', '#a9cfe0', 0.5));
    expect(skyColour(at(12))).toBe(mix('#a9cfe0', '#b4d6e2', 3 / 8));
    expect(skyColour(at(23))).toBe(mix('#2a2f55', '#141b33', 0.6));
    expect(skyColour(at(8, { rain: true }))).toBe(
      mix(mix('#e8b08a', '#a9cfe0', 0.5), '#8a95a0', 0.4),
    );
    const stormy = mix(mix('#e8b08a', '#a9cfe0', 0.5), '#4a525e', 0.65);
    expect(skyColour(at(8, { storm: true }))).toBe(stormy);
    expect(skyColour(at(8, { storm: true, rain: true }))).toBe(stormy);
  });

  it('arcs the sun by day and the moon by night, and hides them in the rain', () => {
    expect(skyOrb(at(14))).toEqual({ body: 'sun', x: 400, y: 40, r: 26 });
    expect(skyOrb(at(2))).toEqual({ body: 'moon', x: 400, y: 40, r: 26 });
    expect(skyOrb(at(6.5))).toMatchObject({ body: 'sun', x: 60, y: 170 });
    expect(skyOrb(at(14, { rain: true }))).toBeNull();
  });
});
