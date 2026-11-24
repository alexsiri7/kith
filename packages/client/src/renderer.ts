import {
  weatherAt,
  zonesOf,
  type Entity,
  type Mind,
  type Registry,
  type World,
} from '@kith/engine';
import { inView, type Camera } from './camera.js';
import { drawMinimap } from './minimap.js';
import { drawSkyOverlays, drawWorldOverlays } from './overlays.js';
import type { Paint } from './paint.js';
import type { Held, PointingRing, Presentation } from './presentation.js';
import {
  darkness,
  drawGround,
  drawLight,
  drawPrecipitation,
  drawSky,
} from './sky.js';
import { spriteOf } from './sprites/index.js';
import {
  LAYERS,
  type Place,
  type Scene,
  type Sprite,
} from './sprites/sprite.js';
import { GROUND } from './view.js';

export function sceneOf(
  world: World,
  registry: Registry,
  t: number,
  skyPointed: boolean,
): Scene {
  const weather = weatherAt(world.seed, world.clock.simTime);
  let kithCount = 0;
  let hatchedCount = 0;
  for (const entity of Object.values(world.entities)) {
    if (registry.types.get(entity.type)?.category !== 'kith') continue;
    kithCount++;
    const { alive, stage } = entity.state as Mind;
    if (alive && stage !== 'egg') hatchedCount++;
  }
  return {
    world,
    registry,
    t,
    weather,
    dark: darkness(weather),
    skyPointed,
    kithCount,
    hatchedCount,
  };
}

export interface Drawn {
  readonly entity: Entity;
  readonly sprite: Sprite;
  readonly at: Place;
}

function spriteFor(registry: Registry, entity: Entity): Sprite {
  const type = registry.types.get(entity.type);
  if (type === undefined) {
    throw new Error(`Unknown entity type "${entity.type}" for ${entity.id}`);
  }
  return spriteOf(type.sprite);
}

/** Carried things are drawn in their carrier's hold; held ones where the player holds them. */
function placeOf(
  world: World,
  registry: Registry,
  entity: Entity,
  held: Held | null,
): Place {
  const carrier =
    entity.carriedBy === undefined
      ? undefined
      : world.entities[entity.carriedBy];
  if (carrier !== undefined) {
    const hold = spriteFor(registry, carrier).hold ?? { dx: 0, lift: 0 };
    return { x: carrier.x + hold.dx, lift: hold.lift };
  }
  const y = held?.id === entity.id ? Math.min(GROUND - 8, held.y) : entity.y;
  if (entity.heldByPlayer === true && y !== undefined) {
    return { x: entity.x, lift: Math.max(0, GROUND - y) };
  }
  return { x: entity.x, lift: 0 };
}

/**
 * What is in view, back to front: the selected Kith in front of the others,
 * and what is carried in front of its carrier.
 */
export function visible(
  world: World,
  registry: Registry,
  cam: Camera,
  held: Held | null = null,
): Drawn[] {
  const layers = new Map(LAYERS.map((layer) => [layer, [] as Drawn[]]));
  const carried: Drawn[] = [];
  for (const entity of Object.values(world.entities)) {
    const sprite = spriteFor(registry, entity);
    const at = placeOf(world, registry, entity, held);
    if (!inView(cam, at.x, sprite.reach)) continue;
    const drawn = { entity, sprite, at };
    if (entity.carriedBy === undefined) layers.get(sprite.layer)!.push(drawn);
    else carried.push(drawn);
  }
  const kith = layers.get('kith')!;
  const selected = kith.findIndex(
    ({ entity }) => entity.id === world.selectedKith,
  );
  if (selected !== -1) kith.push(...kith.splice(selected, 1));
  return [...[...layers.values()].flat(), ...carried];
}

/** A pointing ring round an entity, in the world where it is drawn now; else none. */
export function ringRound(
  drawn: readonly Drawn[],
  ring: PointingRing | null,
): PointingRing | null {
  if (ring?.target.kind !== 'entity') return null;
  const { id } = ring.target;
  const on = drawn.find(({ entity }) => entity.id === id);
  if (on === undefined) return null;
  return { ...ring, x: on.at.x + ring.x, y: ring.y - on.at.lift };
}

/**
 * Draws `world` as the camera sees it, read-only, on a canvas `scale` times
 * the logical view: sky, garden, every entity's sprite, overlays, weather and
 * the minimap.
 */
export function render(
  g: Paint,
  scale: number,
  scene: Scene,
  cam: Camera,
  shown: Presentation,
): void {
  const { world, registry, weather, dark, t } = scene;
  g.setTransform(scale, 0, 0, scale, 0, 0);
  drawSky(g, weather, dark, t, cam.x);
  g.save();
  g.translate(-cam.x, 0);
  const gaps = zonesOf(world, registry).map(({ lo, hi }): [number, number] => [
    lo,
    hi,
  ]);
  drawGround(g, weather, dark, cam.x, gaps);
  const drawn = visible(world, registry, cam, shown.held);
  for (const { entity, sprite, at } of drawn) {
    sprite.draw(g, entity, scene, at);
  }
  for (const entity of Object.values(world.entities)) {
    spriteFor(registry, entity).front?.(g, entity, scene);
  }
  drawWorldOverlays(g, scene, shown, cam.x, ringRound(drawn, shown.pointing));
  g.restore();
  drawPrecipitation(g, weather, shown.drops);
  drawSkyOverlays(g, shown, t);
  drawLight(g, shown.flash, dark);
  drawMinimap(g, scene, cam.x);
}
