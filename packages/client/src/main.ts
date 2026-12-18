import { newGarden, registry } from '@kith/content';
import {
  catchUp,
  realToSimMs,
  step,
  type GameEvent,
  type World,
} from '@kith/engine';
import { camera, centredOn, followSelected, type Camera } from './camera.js';
import { catchUpOnOpen } from './catch-up.js';
import { Controls, type Moment } from './controls.js';
import { greeting } from './dialogs.js';
import { Page, type PageHost } from './dom.js';
import { Notices } from './notices.js';
import { Presentation, SPEECH_MS } from './presentation.js';
import { render, sceneOf } from './renderer.js';
import './style.css';
import { VIEW_H, VIEW_W } from './view.js';
import {
  openWorldStore,
  restoreWorld,
  type StorageEnv,
  type WorldStore,
} from './world-store.js';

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
const HOUR_MS = 3_600_000;
/** At most this much play is lost when the tab closes before a save lands. */
const SAVE_MS = 10_000;

/** No garden until the player names the eggs or a saved one returns; the page only replaces it with the engine's. */
let world: World | null = null;
/** Null when the browser keeps nothing: the garden still plays, unsaved. */
let store: WorldStore | null = null;
let cam: Camera = camera(0);
let shown = new Presentation();
/** How many times real time the garden runs. */
let speed = 1;
const controls = new Controls(registry);
const notices = new Notices();
let last = performance.now();
/** The pointer being followed; any other is ignored until it lifts. */
let pointer: number | null = null;

function persist(): void {
  if (store === null || world === null) return;
  store
    .save(world, Date.now())
    .catch((e: unknown) => console.error('Kith could not save the garden', e));
}

function enter(next: World): void {
  world = next;
  shown = new Presentation();
  notices.start(world, registry);
  const selected = world.selectedKith && world.entities[world.selectedKith];
  cam = camera(selected ? centredOn(selected.x) : 0);
}

const moment = (): Moment | null =>
  world && { world, cam, shown, now: performance.now() };

const host: PageHost = {
  registry,
  controls,
  notices,
  moment,
  skip(hours) {
    if (world === null) return;
    const since = world.clock.simTime;
    const away = realToSimMs(world.clock, hours * HOUR_MS);
    const result = catchUp(world, registry, since + away);
    world = result.world;
    notices.caughtUp(world, registry, result.events, since, true);
  },
  setSpeed(times) {
    speed = times;
  },
  startOver() {
    if (!confirm('Erase this world and start again?')) return;
    world = null;
    store
      ?.clear()
      .catch((e: unknown) =>
        console.error('Kith could not forget the garden', e),
      );
    page.showIntro();
  },
  setTab(tab) {
    page.setTab(tab);
  },
  begin(playerName, eggs) {
    enter(newGarden(Math.floor(Math.random() * 1e9), playerName, eggs));
    persist();
  },
  greet() {
    if (world === null) return;
    const id = world.selectedKith;
    const text = greeting(world, registry, id);
    if (id !== null && text !== null) {
      shown.bubbles.set(id, { text, until: performance.now() + SPEECH_MS });
    }
  },
};
const page = new Page(document, host);

function resize(): void {
  const { width } = canvas!.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas!.width = Math.round(width * dpr);
  canvas!.height = Math.round(((width * VIEW_H) / VIEW_W) * dpr);
}

/** Steps the garden `real` ms, faster at speed, unless a dialog holds it. */
function live(current: World, t: number, real: number): World {
  const events: GameEvent[] = [];
  const run = page.busy ? 0 : real * speed;
  const steps = Math.max(1, Math.ceil(run / MAX_STEP_REAL_MS));
  controls.settle({ world: current, cam, shown, now: t });
  const commands = controls.take();
  for (let i = 0; i < steps; i++) {
    const given = i === 0 ? commands : [];
    const result = step(current, (run * current.clock.scale) / steps, given, {
      registry,
      presence: {
        watching: true,
        cameraX: cam.x,
        handX: controls.handX(t, cam),
      },
      live: true,
    });
    current = result.world;
    events.push(...result.events);
  }
  shown.observe(current, registry, events, t, real);
  notices.observe(current, registry, events, t);
  return current;
}

function frame(t: number): void {
  const real = Math.max(0, Math.min(250, t - last));
  last = t;
  if (world !== null) {
    world = live(world, t, real);
    cam = followSelected(cam, world, t, real);
    const scene = sceneOf(world, registry, t, shown.pointing?.in === 'sky');
    render(ctx!, canvas!.width / VIEW_W, scene, cam, shown);
    const placeholder = controls.placeholder({ world, cam, shown, now: t });
    if (msg!.placeholder !== placeholder) msg!.placeholder = placeholder;
    page.paint(world, registry, notices, speed, t);
  }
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
  const m = moment();
  if (m === null || pointer !== null) return;
  pointer = e.pointerId;
  canvas.setPointerCapture(e.pointerId);
  cam = controls.down(m, inView(e));
});
canvas.addEventListener('pointermove', (e) => {
  const m = moment();
  if (m === null || (pointer !== null && e.pointerId !== pointer)) return;
  cam = controls.move(m, inView(e), e.pointerType === 'mouse');
});
const release = (e: PointerEvent) => {
  const m = moment();
  if (e.pointerId !== pointer) return;
  pointer = null;
  if (m !== null) cam = controls.up(m);
};
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('pointerleave', () => controls.leave());

talk.addEventListener('submit', (e) => {
  e.preventDefault();
  const m = moment();
  if (m !== null) controls.say(m, msg.value);
  msg.value = '';
});

/**
 * Opens the browser's saved garden, catching up on the time since it was
 * saved, or the intro when there is none to restore.
 */
async function restore(): Promise<void> {
  const env: StorageEnv = {
    indexedDB: globalThis.indexedDB,
    localStorage: () => window.localStorage,
  };
  store = await openWorldStore(env, registry);
  if (store === null) console.warn('Kith cannot save here: storage is blocked');
  const now = Date.now();
  const saved =
    store === null
      ? undefined
      : await restoreWorld(store, env, registry, now).catch((e: unknown) => {
          console.error('Kith could not restore the garden', e);
          return undefined;
        });
  if (saved === undefined) {
    page.showIntro();
    return;
  }
  enter(saved.world);
  const caught = catchUpOnOpen(saved.world, registry, saved.lastSeenMs, now);
  if (caught !== null) {
    world = caught.world;
    notices.caughtUp(
      world,
      registry,
      caught.events,
      caught.since,
      caught.homecoming,
    );
  }
}

window.addEventListener('resize', resize);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') persist();
});
window.addEventListener('pagehide', persist);
/** Not while hidden: the world stops advancing then, so there is nothing new to save. */
setInterval(() => {
  if (document.visibilityState === 'visible') persist();
}, SAVE_MS);
resize();
void restore();
requestAnimationFrame(frame);
