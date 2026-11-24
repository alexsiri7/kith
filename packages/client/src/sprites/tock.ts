import type { Planner } from '@kith/engine';
import { disc, oval, rounded } from '../paint.js';
import { GROUND } from '../view.js';
import { hitBox, type Sprite } from './sprite.js';

export const TOCK: Sprite = {
  layer: 'robot',
  reach: 30,
  hold: { dx: 14, lift: 16 },
  draw(g, entity, scene, at) {
    const { task, tx } = entity.state as Planner;
    const { t } = scene;
    const busy = task !== null;
    const moving = busy || (tx !== null && Math.abs(tx - entity.x) > 4);
    const x = at.x;
    const y =
      GROUND -
      at.lift -
      22 +
      (moving ? -Math.abs(Math.sin(t / 120)) * 3 : Math.sin(t / 400) * 2);
    g.fillStyle = 'rgba(0,0,0,.15)';
    oval(g, x, GROUND - 1, 14, 3);
    g.fillStyle = '#b8c4cc';
    rounded(g, x - 15, y - 15, 30, 28, 7);
    g.fillStyle = '#26323a';
    rounded(g, x - 10, y - 9, 20, 10, 3);
    if (t % 3800 >= 120) {
      g.fillStyle = busy ? '#7fe0c4' : '#9fb3bd';
      g.fillRect(x - 6, y - 6, 3, 4);
      g.fillRect(x + 3, y - 6, 3, 4);
    }
    g.strokeStyle = '#b8c4cc';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x, y - 15);
    g.lineTo(x, y - 24);
    g.stroke();
    g.fillStyle = busy
      ? Math.sin(t / 250) > 0
        ? '#f2c14e'
        : '#e8792b'
      : '#7b7b7b';
    disc(g, x, y - 25, 3.5);
    g.fillStyle = '#8d9aa3';
    g.fillRect(x - 12, y + 13, 7, 6);
    g.fillRect(x + 5, y + 13, 7, 6);
  },
  hit: (_entity, _scene, at) =>
    hitBox(at.x, 44, GROUND - 60 - at.lift, GROUND + 4 - at.lift),
};
