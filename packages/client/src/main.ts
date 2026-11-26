import { registry } from '@kith/content';
import { step, type GameEvent, type World } from '@kith/engine';
import { camera, centredOn, followSelected, type Camera } from './camera.js';
import { Controls, type Moment } from './controls.js';
import { garden } from './gallery.js';
import { Presentation } from './presentation.js';
import { render, sceneOf } from './renderer.js';
import { VIEW_H, VIEW_W } from './view.js';

const canvas = document.querySelector<HTMLCanvasElement>('#world');
const ctx = canvas?.getContext('2d');
const talk = document.querySelector<HTMLFormElement>('#talk');
const msg = document.querySelector<HTMLInputElement>('#msg');
if (!canvas || !ctx)
  throw new Error('Kith needs a <canvas id="world"> with 2D support');
if (!talk || !msg)
  throw new Error('Kith needs a <form id="talk"> with an <input id="msg">');

/** The prototype stepped the world at most this many real ms at a time. */
const MAX_STEP_REAL_MS = 200;

let world: World = garden();
const selected = world.selectedKith && world.entities[world.selectedKith];
let cam: Camera = camera(selected ? centredOn(selected.x) : 0);
const shown = new Presentation();
const controls = new Controls(registry);
let last = performance.now();
/** The pointer being followed; any other is ignored until it lifts. */
let pointer: number | null = null;

const moment = (): Moment => ({ world, cam, shown, now: performance.now() });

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
  controls.settle({ world, cam, shown, now: t });
  const commands = controls.take();
  for (let i = 0; i < steps; i++) {
    const given = i === 0 ? commands : [];
    const result = step(world, (real * world.clock.scale) / steps, given, {
      registry,
      presence: {
        watching: true,
        cameraX: cam.x,
        handX: controls.handX(t, cam),
      },
      live: true,
    });
    world = result.world;
    events.push(...result.events);
  }
  shown.observe(world, registry, events, t, real);
  cam = followSelected(cam, world, t, real);
  const scene = sceneOf(world, registry, t, shown.pointing?.in === 'sky');
  render(ctx!, canvas!.width / VIEW_W, scene, cam, shown);
  const placeholder = controls.placeholder({ world, cam, shown, now: t });
  if (msg!.placeholder !== placeholder) msg!.placeholder = placeholder;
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
  if (pointer !== null) return;
  pointer = e.pointerId;
  canvas.setPointerCapture(e.pointerId);
  cam = controls.down(moment(), inView(e));
});
canvas.addEventListener('pointermove', (e) => {
  if (pointer !== null && e.pointerId !== pointer) return;
  cam = controls.move(moment(), inView(e), e.pointerType === 'mouse');
});
const release = (e: PointerEvent) => {
  if (e.pointerId !== pointer) return;
  pointer = null;
  cam = controls.up(moment());
};
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('pointerleave', () => controls.leave());

talk.addEventListener('submit', (e) => {
  e.preventDefault();
  controls.say(moment(), msg.value);
  msg.value = '';
});

window.addEventListener('resize', resize);
resize();
requestAnimationFrame(frame);
