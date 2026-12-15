import { describe, expect, it } from 'vitest';
import { minimapWorldX } from './minimap.js';
import { WORLD_W } from './view.js';

describe('minimapWorldX', () => {
  it('maps the left edge of the strip to world x 0', () => {
    expect(minimapWorldX(10, 10)).toBe(0);
  });

  it('maps the right edge of the strip to the world width', () => {
    expect(minimapWorldX(190, 10)).toBe(WORLD_W);
  });

  it('maps the middle of the strip to the middle of the world', () => {
    expect(minimapWorldX(100, 10)).toBe(WORLD_W / 2);
  });

  it('clamps a tap inside the right margin to the world width', () => {
    expect(minimapWorldX(195.9, 10)).toBe(WORLD_W);
  });

  it('is null just past the right margin', () => {
    expect(minimapWorldX(196, 10)).toBeNull();
  });

  it('is null just past the bottom margin', () => {
    expect(minimapWorldX(100, 27.9)).not.toBeNull();
    expect(minimapWorldX(100, 28)).toBeNull();
  });

  it('treats a tap in the top-left margin as the left end', () => {
    expect(minimapWorldX(0, 0)).toBe(0);
  });
});
