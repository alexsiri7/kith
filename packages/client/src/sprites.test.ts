import { registry } from '@kith/content';
import { describe, expect, it } from 'vitest';
import { drawCase, GALLERY } from './gallery.js';
import { RecordingPaint } from './recording-paint.js';
import { spriteOf } from './sprites/index.js';

/** Types with no state of their own look the same in every case. */
const STATELESS = new Set(['cactus', 'tree', 'shade']);

const drawn = (shown: (typeof GALLERY)[number]) => {
  const g = new RecordingPaint();
  drawCase(g, shown, 1_000);
  return g.log;
};

describe('the sprite registry', () => {
  it('has a sprite for every registered entity type', () => {
    for (const type of registry.types.values()) {
      expect(() => spriteOf(type.sprite), type.id).not.toThrow();
    }
  });

  it('refuses a sprite key it does not know', () => {
    expect(() => spriteOf('unicorn')).toThrow('No sprite "unicorn"');
  });
});

describe('the gallery', () => {
  it('shows every registered entity type in several states', () => {
    for (const id of registry.types.keys()) {
      const cases = GALLERY.filter((shown) => shown.type === id);
      expect(cases.length, id).toBeGreaterThanOrEqual(2);
    }
  });

  it.each(GALLERY.map((shown) => [`${shown.type}: ${shown.label}`, shown]))(
    'draws %s',
    (_, shown) => {
      const log = drawn(shown);
      expect(log.join('\n')).not.toMatch(/NaN|undefined|Infinity/);
      expect(log).toMatchSnapshot();
    },
  );

  it('draws each state of a type differently', () => {
    const types = new Set(GALLERY.map((shown) => shown.type));
    for (const type of types) {
      if (STATELESS.has(type)) continue;
      const logs = GALLERY.filter((shown) => shown.type === type).map((shown) =>
        drawn(shown).join('\n'),
      );
      expect(new Set(logs).size, type).toBe(logs.length);
    }
  });
});
