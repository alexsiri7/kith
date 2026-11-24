import type { Entity, Motion } from '@kith/engine';
import { disc, oval, rounded, type Paint } from '../paint.js';
import { GROUND } from '../view.js';
import { hitBox, now, type Place, type Scene, type Sprite } from './sprite.js';

const item = (
  reach: number,
  draw: (g: Paint, entity: Entity, scene: Scene, at: Place) => void,
): Sprite => ({ layer: 'item', reach, draw });

const rotten = (entity: Entity) =>
  (entity.state as { readonly rotten: boolean }).rotten;

/** The ball's centre: up in the air by its height when loose. */
function ballY(entity: Entity, at: Place): number {
  const { h } = entity.state as Motion;
  return GROUND - 11 - at.lift - (at.lift === 0 ? h : 0);
}

const BALL = item(14, (g, entity, _scene, at) => {
  const { h } = entity.state as Motion;
  if (at.lift === 0 && h > 2) {
    g.fillStyle = 'rgba(0,0,0,.15)';
    oval(g, at.x, GROUND - 1, 10 - Math.min(6, h / 20), 3);
  }
  const y = ballY(entity, at);
  g.fillStyle = '#d9534f';
  disc(g, at.x, y, 11);
  g.strokeStyle = '#fff';
  g.lineWidth = 2;
  g.beginPath();
  g.arc(at.x, y, 11, -0.6 + at.x / 20, 0.6 + at.x / 20);
  g.stroke();
});

const DOLL = item(10, (g, _entity, _scene, at) => {
  const { x } = at;
  const y = GROUND - 2 - at.lift;
  g.fillStyle = '#e8a0b4';
  g.beginPath();
  g.moveTo(x - 8, y);
  g.lineTo(x + 8, y);
  g.lineTo(x + 4, y - 14);
  g.lineTo(x - 4, y - 14);
  g.fill();
  g.fillStyle = '#f3d9c4';
  disc(g, x, y - 19, 6);
  g.fillStyle = '#7a4a2a';
  g.beginPath();
  g.arc(x, y - 21, 6, Math.PI, 0);
  g.fill();
  g.fillStyle = '#2a2230';
  g.fillRect(x - 3, y - 19, 1.5, 1.5);
  g.fillRect(x + 2, y - 19, 1.5, 1.5);
});

const TOP = item(16, (g, entity, scene, at) => {
  const { spinUntil } = entity.state as { readonly spinUntil: number };
  const spinning = spinUntil > now(scene);
  const { t } = scene;
  const a = spinning ? t / 40 : 0;
  g.save();
  g.translate(at.x, GROUND - 2 - at.lift);
  g.rotate(spinning ? Math.sin(t / 90) * 0.08 : 0.35);
  g.fillStyle = '#3d6cb9';
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(-13, -14);
  g.lineTo(13, -14);
  g.fill();
  g.fillStyle = '#f2c14e';
  for (let i = -1; i <= 1; i++) {
    const off = Math.sin(a + i) * 9;
    g.fillRect(off - 1.5, -14, 3, 11 - Math.abs(off) * 0.8);
  }
  g.fillStyle = '#e8792b';
  oval(g, 0, -14, 13, 3.5);
  g.fillStyle = '#6b4f35';
  g.fillRect(-1.5, -22, 3, 8);
  g.restore();
});

const CAKE = item(14, (g, entity, _scene, at) => {
  const bad = rotten(entity);
  const y = GROUND - 8 - at.lift;
  g.fillStyle = bad ? '#6f6a5c' : '#d7b77c';
  oval(g, at.x, y, 12, 7);
  g.fillStyle = bad ? '#55504a' : '#7a5a2a';
  for (let k = -1; k <= 1; k++) g.fillRect(at.x + k * 5, y - 2, 2, 2);
});

const BERRY = item(8, (g, entity, _scene, at) => {
  const y = GROUND - 8 - at.lift;
  g.fillStyle = rotten(entity) ? '#5e5566' : '#7b3fa0';
  disc(g, at.x, y, 6);
  g.fillStyle = '#4e8a3a';
  g.fillRect(at.x - 1, y - 9, 2, 4);
});

const HONEY = item(8, (g, _entity, _scene, at) => {
  const y = GROUND - 7 - at.lift;
  g.fillStyle = '#e8b53a';
  rounded(g, at.x - 6, y - 7, 12, 14, 3);
  g.fillStyle = '#fff5';
  g.fillRect(at.x - 3, y - 4, 2, 6);
});

const mushroom = (cap: string, spotted: boolean) =>
  item(10, (g, _entity, _scene, at) => {
    const { x } = at;
    const y = GROUND - at.lift;
    g.fillStyle = '#efe6d2';
    g.fillRect(x - 2.5, y - 9, 5, 9);
    g.fillStyle = cap;
    g.beginPath();
    g.arc(x, y - 9, 8, Math.PI, 0);
    g.fill();
    if (spotted) {
      g.fillStyle = '#fff';
      g.fillRect(x - 5, y - 13, 2, 2);
      g.fillRect(x + 2, y - 15, 2, 2);
      g.fillRect(x - 1, y - 11, 2, 2);
    }
  });

export const ITEMS = {
  ball: {
    ...BALL,
    hit: (entity, _scene, at) => {
      const y = ballY(entity, at);
      return hitBox(at.x, 48, y - 24, y + 24);
    },
  },
  doll: DOLL,
  top: TOP,
  cake: CAKE,
  berry: BERRY,
  honey: HONEY,
  'mushroom-brown': mushroom('#9a6a3f', false),
  'mushroom-red': mushroom('#c8372d', true),
} as const satisfies Readonly<Record<string, Sprite>>;
