import { CRITTERS } from './critters.js';
import { GARDEN } from './garden.js';
import { ITEMS } from './items.js';
import { KITH } from './kith.js';
import type { Sprite } from './sprite.js';
import { TOCK } from './tock.js';

/** Each entity type's `sprite` key, and how to draw an entity of it. */
export const SPRITES: Readonly<Record<string, Sprite>> = {
  kith: KITH,
  tock: TOCK,
  ...ITEMS,
  ...GARDEN,
  ...CRITTERS,
};

export function spriteOf(key: string): Sprite {
  const sprite = Object.hasOwn(SPRITES, key) ? SPRITES[key] : undefined;
  if (sprite === undefined) throw new Error(`No sprite "${key}"`);
  return sprite;
}
