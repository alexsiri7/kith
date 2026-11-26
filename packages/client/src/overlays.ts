import type { Entity, Mind } from '@kith/engine';
import { FULL_TURN, rounded, type Paint } from './paint.js';
import { FX_MS, type Presentation, type PointingRing } from './presentation.js';
import { puff } from './sky.js';
import { attentionX, freeKith, kithHue, kithScale } from './sprites/kith.js';
import type { Scene } from './sprites/sprite.js';
import { GROUND, VIEW_W } from './view.js';

const isKith = (entity: Entity, scene: Scene) =>
  scene.registry.types.get(entity.type)?.category === 'kith';

/** Keeps a box `w` wide over world `x` inside the view. */
const clampBox = (cameraX: number, x: number, w: number) =>
  Math.max(cameraX + 6, Math.min(cameraX + VIEW_W - w - 6, x));

/**
 * Speech, thought bubbles, the selected Kith's attention marker, floating fx
 * and the pointing `ring`, in world coordinates.
 */
export function drawWorldOverlays(
  g: Paint,
  scene: Scene,
  shown: Presentation,
  cameraX: number,
  ring: PointingRing | null,
): void {
  drawAttention(g, scene);
  if (ring !== null) drawRing(g, ring, scene.t);
  for (const [id, bubble] of shown.bubbles) {
    const who = scene.world.entities[id];
    if (who === undefined) continue;
    if (isKith(who, scene)) {
      if (!(who.state as Mind).alive) continue;
      speech(
        g,
        cameraX,
        who.x,
        GROUND - 110 * kithScale(who) - 40,
        bubble.text,
      );
    } else {
      // Tock, or anything else that talks.
      speech(g, cameraX, who.x, GROUND - 120, bubble.text, '#dfe9ef');
    }
  }
  for (const [id, thought] of shown.thoughts) {
    const who = scene.world.entities[id];
    if (who === undefined || !freeKith(who)) continue;
    const speaking = shown.bubbles.has(id);
    const top = GROUND - 110 * kithScale(who) - (speaking ? 84 : 44);
    think(g, cameraX, who.x, top, thought.pictures.join(' '));
  }
  drawFx(g, shown, scene.t);
}

/** The pointing ring when it is in the sky, in view coordinates. */
export function drawSkyOverlays(g: Paint, shown: Presentation, t: number) {
  if (shown.pointing?.in === 'sky') drawRing(g, shown.pointing, t);
}

function speech(
  g: Paint,
  cameraX: number,
  x: number,
  top: number,
  text: string,
  fill = 'rgba(255,255,255,.95)',
): void {
  g.font = '700 16px Nunito, sans-serif';
  g.textAlign = 'left';
  const w = g.measureText(text).width + 22;
  const bx = clampBox(cameraX, x - w / 2, w);
  g.fillStyle = fill;
  rounded(g, bx, top, w, 30, 14);
  g.beginPath();
  g.moveTo(x - 6, top + 29);
  g.lineTo(x + 2, top + 40);
  g.lineTo(x + 8, top + 29);
  g.fill();
  g.fillStyle = '#23302a';
  g.fillText(text, bx + 11, top + 21);
}

function think(
  g: Paint,
  cameraX: number,
  x: number,
  top: number,
  pictures: string,
): void {
  g.font = '20px system-ui, sans-serif';
  g.textAlign = 'left';
  const w = g.measureText(pictures).width + 22;
  const bx = clampBox(cameraX, x + 20, w);
  g.fillStyle = 'rgba(255,255,255,.82)';
  rounded(g, bx, top, w, 32, 16);
  g.beginPath();
  puff(g, x + 14, top + 40, 5);
  puff(g, x + 8, top + 50, 3);
  g.fill();
  g.fillStyle = '#23302a';
  g.fillText(pictures, bx + 11, top + 23);
}

/** A marker over what the selected Kith is paying attention to. */
function drawAttention(g: Paint, scene: Scene): void {
  const id = scene.world.selectedKith;
  const kith = id === null ? undefined : scene.world.entities[id];
  if (kith === undefined || !freeKith(kith)) return;
  const x = attentionX(kith, scene);
  if (x === null || Math.abs(x - kith.x) < 30) return;
  const y = GROUND - 128 + Math.sin(scene.t / 300) * 3;
  g.fillStyle = `hsla(${kithHue(kith)},65%,50%,.85)`;
  g.beginPath();
  g.moveTo(x - 7, y);
  g.lineTo(x + 7, y);
  g.lineTo(x, y + 9);
  g.fill();
}

function drawRing(g: Paint, ring: PointingRing, t: number): void {
  g.save();
  g.strokeStyle = 'rgba(242,193,78,.95)';
  g.lineWidth = 2.5;
  g.setLineDash([6, 5]);
  g.lineDashOffset = -t / 40;
  g.beginPath();
  g.arc(ring.x, ring.y, ring.r + 6, 0, FULL_TURN);
  g.stroke();
  g.restore();
}

function drawFx(g: Paint, shown: Presentation, t: number): void {
  if (shown.fx.length === 0) return;
  g.font = '700 18px Nunito, sans-serif';
  g.textAlign = 'left';
  for (const fx of shown.fx) {
    const age = Math.max(0, t - fx.born);
    g.globalAlpha = Math.max(0, 1 - age / FX_MS);
    g.fillStyle = fx.colour;
    g.fillText(fx.text, fx.x, fx.y - (age / 1000) * 30);
  }
  g.globalAlpha = 1;
}
