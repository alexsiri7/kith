import type { Mind } from '@kith/engine';
import { disc, rounded, type Paint } from './paint.js';
import { kithHue } from './sprites/kith.js';
import type { Scene } from './sprites/sprite.js';
import { VIEW_W, WORLD_W } from './view.js';

/** The minimap's strip, top left, in view coordinates. */
export const MINIMAP = { x: 10, y: 8, w: 180, h: 12 } as const;

/**
 * The world x a tap at view point (`x`, `y`) on the minimap jumps to, or null
 * when the tap is not on it.
 */
export function minimapWorldX(x: number, y: number): number | null {
  const { x: left, y: top, w, h } = MINIMAP;
  if (x >= left + w + 6 || y >= top + h + 8) return null;
  return Math.max(0, Math.min(WORLD_W, ((x - left) / w) * WORLD_W));
}

/** The whole garden: its hazard zones and their crossings, shelters, Tock, every Kith and the view. */
export function drawMinimap(g: Paint, scene: Scene, cameraX: number): void {
  const { x: left, y: top, w, h } = MINIMAP;
  const k = w / WORLD_W;
  g.fillStyle = 'rgba(20,30,25,.45)';
  rounded(g, left - 3, top - 3, w + 6, h + 6, 6);
  g.fillStyle = 'rgba(140,190,120,.8)';
  g.fillRect(left, top + 6, w, 6);
  const { world, registry } = scene;
  const entities = Object.values(world.entities);
  for (const entity of entities) {
    const type = registry.types.get(entity.type);
    if (type === undefined) continue;
    const x1 = left + (entity.x - type.body.w / 2) * k;
    const span = type.body.w * k;
    if (type.zone !== undefined) {
      g.fillStyle = '#5aa0d8';
      g.fillRect(x1, top + 5, span, 7);
      const crossing = type.zone.passableWhen;
      const state = entity.state as Readonly<Record<string, unknown>>;
      if (crossing !== undefined && state[crossing] === true) {
        g.fillStyle = '#a67c52';
        g.fillRect(x1, top + 5, span, 2);
      }
    } else if (type.category === 'structure') {
      g.fillStyle = '#8d8778';
      g.fillRect(x1, top + 2, span, 5);
    }
  }
  g.strokeStyle = 'rgba(255,255,255,.9)';
  g.lineWidth = 1.5;
  g.strokeRect(left + cameraX * k, top, VIEW_W * k, h);
  for (const entity of entities) {
    const category = registry.types.get(entity.type)?.category;
    if (category === 'robot') {
      g.fillStyle = '#b8c4cc';
      g.fillRect(left + entity.x * k - 2, top + 4, 4, 4);
    } else if (category === 'kith' && (entity.state as Mind).alive) {
      const selected = entity.id === world.selectedKith;
      g.fillStyle = `hsl(${kithHue(entity)},60%,60%)`;
      disc(g, left + entity.x * k, top + 6, selected ? 4 : 3);
      if (selected) {
        g.strokeStyle = '#fff';
        g.lineWidth = 1;
        g.stroke();
      }
    }
  }
}
