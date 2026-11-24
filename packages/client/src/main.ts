import { registry } from '@kith/content';
import { step, type GameEvent, type World } from '@kith/engine';
import {
  camera,
  centredOn,
  followSelected,
  panCamera,
  type Camera,
} from './camera.js';
import { garden } from './gallery.js';
import { minimapWorldX } from './minimap.js';
import { Presentation } from './presentation.js';
import { render, sceneOf } from './renderer.js';
import { VIEW_H, VIEW_W } from './view.js';

const canvas = document.querySelector<HTMLCanvasElement>('#world');
const ctx = canvas?.getContext('2d');
if (!canvas || !ctx)
  throw new Error('Kith needs a <canvas id="world"> with 2D support');

/** The prototype stepped the world at most this many real ms at a time. */
const MAX_STEP_REAL_MS = 200;

let world: World = garden();
const selected = world.selectedKith && world.entities[world.selectedKith];
let cam: Camera = camera(selected ? centredOn(selected.x) : 0);
const shown = new Presentation();
let last = performance.now();
let pan: { readonly from: number; readonly x: number } | null = null;

function resize(): void {
  const { width } = canvas!.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas!.width = Math.round(width * dpr);
  canvas!.height = Math.round(((width * VIEW_H) / VIEW_W) * dpr);
}

function frame(t: number): void {
  const real = Math.max(0, Math.min(250, t - last));
  last = t;
  const events: GameEvent[] = [];
  const steps = Math.max(1, Math.ceil(real / MAX_STEP_REAL_MS));
  for (let i = 0; i < steps; i++) {
    const result = step(world, (real * world.clock.scale) / steps, [], {
      registry,
      presence: { watching: true, cameraX: cam.x, handX: null },
      live: true,
    });
    world = result.world;
    events.push(...result.events);
  }
  shown.observe(world, registry, events, t, real);
  cam = followSelected(cam, world, t, real);
  const scene = sceneOf(world, registry, t, shown.pointing?.in === 'sky');
  render(ctx!, canvas!.width / VIEW_W, scene, cam, shown);
  requestAnimationFrame(frame);
}

/** A pointer event's position in the logical view. */
function inView(e: PointerEvent): { x: number; y: number } {
  const r = canvas!.getBoundingClientRect();
  return {
    x: ((e.clientX - r.left) * VIEW_W) / r.width,
    y: ((e.clientY - r.top) * VIEW_H) / r.height,
  };
}

canvas.addEventListener('pointerdown', (e) => {
  const p = inView(e);
  const jump = minimapWorldX(p.x, p.y);
  if (jump !== null) {
    cam = panCamera(cam, centredOn(jump), performance.now());
    return;
  }
  pan = { from: p.x, x: cam.x };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (pan === null) return;
  cam = panCamera(cam, pan.x - (inView(e).x - pan.from), performance.now());
});
const release = () => {
  pan = null;
};
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);

window.addEventListener('resize', resize);
resize();
requestAnimationFrame(frame);
