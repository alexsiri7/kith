import type { Critter, Entity } from '@kith/engine';
import { FULL_TURN, idHash, oval } from '../paint.js';
import { GROUND } from '../view.js';
import { hitBox, type Place, type Scene, type Sprite } from './sprite.js';

/** Up its tree while hidden, else on the ground facing where it is going. */
const SQUIRREL: Sprite = {
  layer: 'critter',
  reach: 20,
  draw(g, entity, scene, at) {
    const { hidden, tx, fleeing } = entity.state as Critter;
    const to = fleeing?.tx ?? tx;
    g.save();
    if (hidden) {
      g.translate(at.x + 6, GROUND - 100);
    } else {
      g.translate(at.x, GROUND - 6 - at.lift);
      if (to !== null && to < entity.x) g.scale(-1, 1);
    }
    g.fillStyle = '#b8692e';
    oval(g, 0, -5, 8, 6);
    oval(g, 8, -10, 5, 5);
    oval(g, -10, -12, 5, 10, -0.5 + Math.sin(scene.t / 200) * 0.2);
    g.fillStyle = '#2a2230';
    g.fillRect(9, -12, 2, 2);
    g.restore();
  },
  hit(entity, _scene, at) {
    return (entity.state as Critter).hidden
      ? hitBox(at.x + 6, 36, GROUND - 118, GROUND - 82)
      : hitBox(at.x, 36, GROUND - 26 - at.lift, GROUND + 10 - at.lift);
  },
};

const flight = (entity: Entity, scene: Scene, at: Place) => {
  const phase = idHash(entity.id) * FULL_TURN;
  return {
    phase,
    y: GROUND - 60 - at.lift + Math.sin(scene.t / 300 + phase) * 18,
  };
};

/** Gone while hidden; each flies at a height and in colours of its own. */
const BUTTERFLY: Sprite = {
  layer: 'critter',
  reach: 12,
  draw(g, entity, scene, at) {
    if ((entity.state as Critter).hidden) return;
    const { phase, y } = flight(entity, scene, at);
    const { t } = scene;
    const { x } = at;
    const flap = Math.abs(Math.sin(t / 70 + phase));
    g.fillStyle = phase > 1 ? '#f2c14e' : '#6aa8e0';
    g.beginPath();
    g.ellipse(x - 4, y, 5, 3 + 3 * flap, 0.6, 0, FULL_TURN);
    g.ellipse(x + 4, y, 5, 3 + 3 * flap, -0.6, 0, FULL_TURN);
    g.fill();
    g.fillStyle = '#2a2230';
    g.fillRect(x - 0.5, y - 3, 1.5, 7);
  },
  hit(entity, scene, at) {
    if ((entity.state as Critter).hidden) return null;
    const { y } = flight(entity, scene, at);
    return hitBox(at.x, 32, y - 30, y + 30);
  },
};

export const CRITTERS = {
  squirrel: SQUIRREL,
  butterfly: BUTTERFLY,
} as const satisfies Readonly<Record<string, Sprite>>;
