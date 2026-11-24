import type { KITH_STAGES } from '@kith/content';
import {
  aurasReaching,
  freeToAct,
  type Entity,
  type Language,
  type Mind,
  type Social,
} from '@kith/engine';
import { disc, FULL_TURN, idHash, oval, type Paint } from '../paint.js';
import { GROUND } from '../view.js';
import { hitBox, now, type Place, type Scene, type Sprite } from './sprite.js';

type Kith = Omit<Mind, 'stage'> &
  Language &
  Pick<Social, 'hatchAt'> & {
    readonly stage: (typeof KITH_STAGES)[number];
    readonly name: string;
  };

const kithOf = (entity: Entity) => entity.state as Kith;

const STAGE_SCALE: Readonly<Record<Kith['stage'], number>> = {
  egg: 1,
  baby: 0.55,
  child: 0.75,
  adult: 1,
  elder: 0.95,
  dead: 0.95,
};

export const kithScale = (entity: Entity) => STAGE_SCALE[kithOf(entity).stage];

/**
 * The engine keeps no colour for a Kith, so each takes a hue of its own from
 * its id, the same on every device.
 */
export const kithHue = (entity: Entity) => Math.floor(idHash(entity.id) * 360);

/** Whether it is still looking where the player pointed. */
function looking(kith: Kith, scene: Scene): boolean {
  return kith.look !== null && now(scene) < kith.look.until;
}

/** Gazing up at the sky the player is pointing at. */
const gazing = (kith: Kith, scene: Scene) =>
  looking(kith, scene) && scene.skyPointed;

/**
 * Where its eyes are drawn to, in world x: where the player pointed, else
 * what it is going to or doing; null when nothing holds its attention.
 */
export function attentionX(entity: Entity, scene: Scene): number | null {
  const kith = kithOf(entity);
  const { look } = kith;
  if (look !== null && now(scene) < look.until && !scene.skyPointed) {
    return look.x;
  }
  const { act } = kith;
  if (act === null || act.done || act.verb === 'idle' || act.verb === 'wander')
    return null;
  return act.tx;
}

export const freeKith = (entity: Entity) => freeToAct(kithOf(entity));

/** Awake, hatched and on dry land within earshot of music that is playing. */
function dancing(entity: Entity, scene: Scene): boolean {
  if (!freeKith(entity)) return false;
  return aurasReaching(scene.world, scene.registry, entity.id).some(
    (reaching) => scene.registry.types.get(reaching.type)?.meaning === 'music',
  );
}

function walking(entity: Entity): boolean {
  const { act } = kithOf(entity);
  return (
    act !== null &&
    !act.done &&
    act.engagedUntil === null &&
    Math.abs(act.tx - entity.x) > 4
  );
}

function drawEgg(g: Paint, entity: Entity, scene: Scene, at: Place): void {
  const kith = kithOf(entity);
  const hue = kithHue(entity);
  const left = kith.hatchAt === null ? Infinity : kith.hatchAt - now(scene);
  const hatching = left < 15_000 * scene.world.clock.scale;
  const { t } = scene;
  g.save();
  g.translate(at.x, GROUND - 2 - at.lift);
  g.rotate(hatching ? Math.sin(t / 60) * 0.15 : Math.sin(t / 700) * 0.04);
  g.fillStyle = `hsl(${hue},45%,86%)`;
  oval(g, 0, -22, 17, 23);
  g.fillStyle = `hsl(${hue},40%,62%)`;
  for (let i = 0; i < 6; i++) disc(g, Math.sin(i * 2.1) * 9, -30 + i * 5, 2.5);
  g.restore();
}

function drawHatched(g: Paint, entity: Entity, scene: Scene, at: Place) {
  const kith = kithOf(entity);
  const { t } = scene;
  const sc = kithScale(entity);
  const hue = kithHue(entity);
  const sat = !kith.alive ? 5 : kith.stage === 'elder' ? 25 : 55;
  const cold = kith.needs.cold ?? 0;
  const fear = kith.needs.fear ?? 0;
  const dance = dancing(entity, scene);
  const gaze = gazing(kith, scene);
  const look = attentionX(entity, scene);
  const dir = look !== null && look < entity.x ? -1 : 1;
  let x = at.x;
  let y = GROUND - at.lift;
  if (kith.inZone !== null) {
    y = GROUND + 26 + Math.sin(t / 180) * 5;
    x += Math.sin(t / 90) * 3;
  }
  if (cold > 0.5 && kith.alive) x += Math.sin(t / 30) * 1.5 * cold;
  const bob = dance
    ? Math.abs(Math.sin(t / 160)) * 16
    : walking(entity)
      ? Math.abs(Math.sin(t / 110)) * 4
      : kith.asleep
        ? Math.sin(t / 900) * 1.5
        : 0;

  g.save();
  g.translate(x, y - bob);
  if (dance) g.rotate(Math.sin(t / 220) * 0.18);
  g.scale(dir * sc, sc);
  if (!kith.alive) {
    g.rotate((-Math.PI / 2) * 0.95);
    g.translate(24, 8);
  }
  g.fillStyle = 'rgba(0,0,0,.18)';
  oval(g, 0, 2 + bob / sc, 28, 5);
  const body = `hsl(${hue},${sat}%,58%)`;
  g.fillStyle = `hsl(${hue},${sat}%,38%)`;
  oval(g, -12, -3, 9, 5);
  oval(g, 12, -3, 9, 5);
  g.fillStyle = body;
  g.beginPath();
  g.moveTo(-18, -58);
  g.lineTo(-30, -92);
  g.lineTo(-4, -64);
  g.fill();
  g.beginPath();
  g.moveTo(14, -60);
  g.lineTo(26, -94);
  g.lineTo(2, -64);
  g.fill();
  oval(g, 0, -34, 30, kith.asleep ? 26 : 32);
  g.fillStyle = `hsl(${hue},${sat}%,78%)`;
  oval(g, 4, -26, 17, 17);

  const blink = !kith.asleep && kith.alive && t % 4200 < 130;
  if (kith.asleep || !kith.alive || blink) {
    g.strokeStyle = '#2a2230';
    g.lineWidth = 2.5;
    g.beginPath();
    g.arc(-5, -44, 6, 0.2, Math.PI - 0.2);
    g.moveTo(21, -44);
    g.arc(15, -44, 6, 0.2, Math.PI - 0.2);
    g.stroke();
  } else {
    g.fillStyle = '#fff';
    oval(g, -5, -45, 8, 9);
    oval(g, 15, -45, 8, 9);
    const ahead =
      look !== null && Math.abs(look - entity.x) > 20
        ? Math.sign((look - entity.x) * dir) * 2
        : 0;
    const up = gaze ? -4 : 0;
    const pupil = fear > 0.5 ? 2.5 : 4.5;
    g.fillStyle = '#2a2230';
    disc(g, -3 + ahead, -44 + up, pupil);
    disc(g, 17 + ahead, -44 + up, pupil);
    g.fillStyle = '#fff';
    disc(g, -2, -46, 1.3);
    disc(g, 18, -46, 1.3);
  }
  if (kith.alive) {
    g.fillStyle = `hsla(${(hue + 330) % 360},70%,70%,.55)`;
    disc(g, -12, -33, 4);
    disc(g, 24, -33, 4);
    g.strokeStyle = '#2a2230';
    g.lineWidth = 2;
    g.beginPath();
    if (happy(kith)) {
      g.arc(6, -34, 5, 0.3, Math.PI - 0.3);
    } else {
      g.moveTo(1, -30);
      g.quadraticCurveTo(6, -35, 11, -30);
    }
    g.stroke();
  }
  g.restore();

  if (scene.world.selectedKith === entity.id && scene.hatchedCount > 1) {
    g.strokeStyle = `hsla(${hue},60%,45%,.7)`;
    g.lineWidth = 2;
    g.beginPath();
    g.ellipse(at.x, GROUND + 3, 30 * sc, 5, 0, 0, FULL_TURN);
    g.stroke();
  }
  if (kith.alive && scene.kithCount > 1) {
    g.fillStyle = 'rgba(255,255,255,.85)';
    g.font = '700 11px Nunito, sans-serif';
    g.textAlign = 'center';
    g.fillText(kith.name, at.x, GROUND + 16);
  }
  if (kith.asleep && kith.alive) {
    g.fillStyle = 'rgba(255,255,255,.85)';
    g.font = '600 14px Nunito, sans-serif';
    g.textAlign = 'left';
    const z = (t / 1000) % 2;
    g.fillText('z', x + 20 * sc, y - 70 * sc - z * 10);
    g.fillText('z', x + 28 * sc, y - 82 * sc - z * 8);
  }
}

function happy(kith: Kith): boolean {
  const { hunger = 0, cold = 0, fear = 0, lonely = 0 } = kith.needs;
  return hunger < 0.6 && cold < 0.5 && fear < 0.3 && lonely < 0.7;
}

export const KITH: Sprite = {
  layer: 'kith',
  reach: 50,
  hold: { dx: 0, lift: 19 },
  draw(g, entity, scene, at) {
    if (kithOf(entity).stage === 'egg') drawEgg(g, entity, scene, at);
    else drawHatched(g, entity, scene, at);
  },
  hit(entity, _scene, at) {
    const { alive, stage } = kithOf(entity);
    const base = GROUND - at.lift;
    if (!alive) return null;
    if (stage === 'egg') return hitBox(at.x, 48, base - 50, base + 4);
    const sc = kithScale(entity);
    return hitBox(at.x, 2 * (34 * sc + 8), base - 90 * sc, base + 10);
  },
};
