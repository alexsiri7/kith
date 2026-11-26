import type {
  Body,
  Entity,
  Registry,
  SkyBody,
  Target,
  World,
} from '@kith/engine';
import type { Camera } from './camera.js';
import type { Held, PointingRing } from './presentation.js';
import { visible, type Drawn } from './renderer.js';
import { clouds, skyOrb, type SkyBodyAt } from './sky.js';
import type { HitBox, Place, Scene } from './sprites/sprite.js';
import { GROUND } from './view.js';

/** What a tap or point at a spot lands on, and the ring to show round it. */
export interface Hit {
  readonly target: Target;
  /** The entity it lands on; none in the sky. */
  readonly entity?: Entity;
  readonly ring: Omit<PointingRing, 'target' | 'at'>;
}

/** The smallest box a fingertip can hit, the prototype's 24 px reach either way. */
const MIN_TOUCH = 48;

/** Above this the view shows only sky, in view coordinates. */
const SKY_BELOW = GROUND - 90;

/** Its body's box, grown about its middle to at least `MIN_TOUCH` each way. */
function bodyBox(body: Body, at: Place): HitBox {
  const w = Math.max(body.w, MIN_TOUCH);
  const h = Math.max(body.h, MIN_TOUCH);
  const middle = GROUND - at.lift - body.h / 2;
  return { x: at.x - w / 2, y: middle - h / 2, w, h };
}

function boxOf(registry: Registry, scene: Scene, drawn: Drawn): HitBox | null {
  const { entity, sprite, at } = drawn;
  if (sprite.hit !== undefined) return sprite.hit(entity, scene, at);
  const type = registry.types.get(entity.type);
  return type === undefined ? null : bodyBox(type.body, at);
}

const inside = (box: HitBox, x: number, y: number) =>
  x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;

/**
 * Items first, then Kith with the selected one first, then the rest, each
 * front to back.
 */
function touchOrder(drawn: readonly Drawn[]): Drawn[] {
  const front = [...drawn].reverse();
  const on = (layer: string) => (d: Drawn) => d.sprite.layer === layer;
  const rest = (d: Drawn) => !on('item')(d) && !on('kith')(d);
  return [
    ...front.filter(on('item')),
    ...front.filter(on('kith')),
    ...front.filter(rest),
  ];
}

function skyHit(body: SkyBody, { x, y, r }: SkyBodyAt): Hit {
  return { target: { kind: 'sky', body }, ring: { in: 'sky', x, y, r } };
}

/** What is in the sky at view point `p`, as the prototype picked it. */
function skyAt(scene: Scene, cam: Camera, p: { x: number; y: number }): Hit {
  const { weather } = scene;
  const near = (body: SkyBodyAt, within: number) =>
    Math.hypot(p.x - body.x, p.y - body.y) < within;
  const orb = skyOrb(weather);
  if (orb !== null && near(orb, orb.r + 8)) return skyHit(orb.body, orb);
  const cloud = clouds(scene.t, cam.x).find((c) => near(c, c.r));
  if (cloud !== undefined) {
    return skyHit(weather.rain ? 'rain' : 'cloud', cloud);
  }
  if (weather.rain) return skyHit('rain', { ...p, r: 24 });
  if (weather.night) return skyHit('star', { ...p, r: 18 });
  return skyHit('sky', { ...p, r: 24 });
}

/**
 * What the player touches at view point `p`: an entity in view, else the sky
 * high enough up, else nothing.
 */
export function hitTest(
  scene: Scene,
  cam: Camera,
  p: { readonly x: number; readonly y: number },
  held: Held | null = null,
): Hit | null {
  const { world, registry } = scene;
  const x = p.x + cam.x;
  for (const drawn of touchOrder(visible(world, registry, cam, held))) {
    const box = boxOf(registry, scene, drawn);
    if (box === null || !inside(box, x, p.y)) continue;
    return {
      target: { kind: 'entity', id: drawn.entity.id },
      entity: drawn.entity,
      ring: {
        in: 'world',
        x: box.x + box.w / 2 - drawn.at.x,
        y: box.y + box.h / 2 + drawn.at.lift,
        r: Math.max(box.w, box.h) / 2,
      },
    };
  }
  return p.y < SKY_BELOW ? skyAt(scene, cam, p) : null;
}

/** Whether a Kith can learn a word for it: it has a meaning, or is a Kith. */
export function pointable(
  world: World,
  registry: Registry,
  target: Target,
): boolean {
  if (target.kind === 'sky') return registry.meanings.has(target.body);
  if (target.kind !== 'entity') return false;
  const entity = world.entities[target.id];
  const type = entity && registry.types.get(entity.type);
  return type?.meaning !== undefined || type?.language !== undefined;
}
