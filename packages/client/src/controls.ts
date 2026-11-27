import {
  GARDEN_TIME_SCALE,
  type Command,
  type Entity,
  type EntityId,
  type EntityType,
  type Mind,
  type Registry,
  type Target,
  type World,
} from '@kith/engine';
import { centredOn, panCamera, type Camera } from './camera.js';
import { hitTest, pointable, type Hit } from './hit.js';
import { minimapWorldX } from './minimap.js';
import { POINTING_MS, type Presentation } from './presentation.js';
import { sceneOf } from './renderer.js';
import { kithScale } from './sprites/kith.js';
import { GROUND, VIEW_W, WORLD_W } from './view.js';

/** What every input reads: the world as drawn, the camera, the screen, real ms now. */
export interface Moment {
  readonly world: World;
  readonly cam: Camera;
  readonly shown: Presentation;
  readonly now: number;
}

/** A point in the logical view. */
export interface ViewPoint {
  readonly x: number;
  readonly y: number;
}

/** The prototype's touch timings and distances, in real ms and px. */
const QUICK_MS = { item: 350, structure: 400 } as const;
const DRAG_FROM = { item: 10, structure: 12 } as const;
const EDGE = 30;
const EDGE_STEP = 6;
/** Where dragged things stay inside the garden. */
const MARGIN = { item: 15, structure: 40 } as const;
/** Pointing at the same thing again this soon tells no one anything new. */
const POINT_AGAIN_MS = 1_500;
/**
 * A mouse moves a live ring only once it has rested this long on something
 * else, so one crossing a Kith on its way to the talk box leaves it be.
 */
const HOVER_MS = 300;
/** The hand counts as where the player is for this long after it moved. */
const HAND_MS = 20_000;
/** A flung ball flies at most this fast, in px per real second… */
const FLING_MAX = 420;
/** …and one let go slower than this just drops. */
const FLING_MIN = 60;

type Kind = keyof typeof QUICK_MS;

interface Press {
  readonly id: EntityId;
  readonly kind: Kind;
  readonly kicks: boolean;
  readonly verb: string | undefined;
  readonly from: ViewPoint;
  readonly fromX: number;
  readonly at: number;
  /** Where the entity stands from the pointer, for structures. */
  readonly offset: number;
  lastX: number;
  lastAt: number;
  /** The pointer's speed along the ground, in world px per real second. */
  vx: number;
  dragging: boolean;
  x: number;
}

const clamp = (x: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, x));

const sameTarget = (a: Target, b: Target) =>
  JSON.stringify(a) === JSON.stringify(b);

/** The verb its type lets the player use it by, if any. */
function playerVerb(type: EntityType | undefined): string | undefined {
  return type?.affordances.find((a) => a.actors.includes('player'))?.verb;
}

/**
 * Turns the player's taps, drags, points, words and buttons into engine
 * commands. It reads the world and never writes it; `take` hands the
 * commands to the next step. Time is real ms, passed in.
 */
export class Controls {
  private queue: Command[] = [];
  private press: Press | null = null;
  private pan: { readonly from: number; readonly x: number } | null = null;
  private hand: { readonly x: number; readonly at: number } | null = null;
  private pointed: { readonly target: Target; at: number } | null = null;
  private hover: { readonly hit: Hit; readonly since: number } | null = null;

  constructor(
    private readonly registry: Registry,
    private readonly random: () => number = Math.random,
  ) {}

  /** The commands since the last take, in order; the queue empties. */
  take(): Command[] {
    const taken = this.queue;
    this.queue = [];
    return taken;
  }

  /** Where the player is in the garden: the hand lately, else the view's middle. */
  handX(now: number, cam: Camera): number {
    return this.hand !== null && now - this.hand.at < HAND_MS
      ? this.hand.x
      : cam.x + VIEW_W / 2;
  }

  down(m: Moment, p: ViewPoint): Camera {
    if (this.press !== null || this.pan !== null) return m.cam;
    this.hover = null;
    const jump = minimapWorldX(p.x, p.y);
    if (jump !== null) return panCamera(m.cam, centredOn(jump), m.now);
    this.hand = { x: p.x + m.cam.x, at: m.now };
    const hit = this.hitAt(m, p);
    if (hit !== null) this.pointAt(m, hit);
    const entity = hit?.entity;
    const type = entity && this.registry.types.get(entity.type);
    if (entity === undefined || type === undefined) {
      this.pan = { from: p.x, x: m.cam.x };
      return m.cam;
    }
    const verb = playerVerb(type);
    if (type.category === 'kith') {
      this.touchKith(m, entity);
    } else if (type.body.draggable === true || type.body.motion !== undefined) {
      const kind = type.body.carryable === true ? 'item' : 'structure';
      const x = p.x + m.cam.x;
      this.press = {
        id: entity.id,
        kind,
        kicks: type.body.motion !== undefined,
        verb,
        from: p,
        fromX: x,
        at: m.now,
        offset: entity.x - x,
        lastX: x,
        lastAt: m.now,
        vx: 0,
        dragging: false,
        x: entity.x,
      };
    } else if (verb !== undefined) {
      this.queue.push({ type: 'use', entity: entity.id, verb });
    } else {
      this.pan = { from: p.x, x: m.cam.x };
    }
    return m.cam;
  }

  move(m: Moment, p: ViewPoint, mouse: boolean): Camera {
    if (this.pan !== null) {
      return panCamera(m.cam, this.pan.x - (p.x - this.pan.from), m.now);
    }
    const x = p.x + m.cam.x;
    this.hand = { x, at: m.now };
    const press = this.press;
    if (press === null) {
      if (mouse && minimapWorldX(p.x, p.y) === null) {
        this.hoverOver(m, this.hitAt(m, p));
      }
      return m.cam;
    }
    const dt = Math.max(1, m.now - press.lastAt);
    press.vx = press.vx * 0.5 + ((x - press.lastX) / dt) * 1000 * 0.5;
    press.lastX = x;
    press.lastAt = m.now;
    const moved = Math.hypot(p.x - press.from.x, p.y - press.from.y);
    if (moved > DRAG_FROM[press.kind]) press.dragging = true;
    if (!press.dragging) return m.cam;
    const margin = MARGIN[press.kind];
    const offset = press.kind === 'item' ? 0 : press.offset;
    press.x = clamp(x + offset, margin, WORLD_W - margin);
    this.queue.push({ type: 'drag', entity: press.id, x: press.x });
    if (press.kind === 'item') m.shown.held = { id: press.id, y: p.y };
    if (p.x > VIEW_W - EDGE)
      return panCamera(m.cam, m.cam.x + EDGE_STEP, m.now);
    if (p.x < EDGE) return panCamera(m.cam, m.cam.x - EDGE_STEP, m.now);
    return m.cam;
  }

  /** The pointer is lifted, or the browser takes it away. */
  up(m: Moment): Camera {
    this.pan = null;
    const press = this.press;
    if (press === null) return m.cam;
    this.press = null;
    if (press.dragging) {
      this.queue.push({ type: 'place', entity: press.id, x: press.x });
      m.shown.held = null;
      const v = clamp(press.vx * 0.8, -FLING_MAX, FLING_MAX);
      if (press.kicks && Math.abs(v) > FLING_MIN) {
        this.kick(press.id, v < 0 ? -1 : 1, Math.abs(v));
      }
    } else if (m.now - press.at < QUICK_MS[press.kind]) {
      const entity = m.world.entities[press.id];
      if (press.kicks && entity !== undefined) {
        const dir = entity.x >= press.fromX ? 1 : -1;
        this.kick(press.id, dir, 170 + this.random() * 70);
        m.shown.floatUp('!', entity.x, GROUND - 40, '#f2c14e', m.now);
      } else if (press.verb !== undefined) {
        this.queue.push({ type: 'use', entity: press.id, verb: press.verb });
      }
    }
    return m.cam;
  }

  /** The pointer leaves the view: the hand is gone, unless it holds something. */
  leave(): void {
    this.hover = null;
    if (this.press === null) this.hand = null;
  }

  /** Moves the ring to where the mouse has rested long enough. */
  settle(m: Moment): void {
    const { hover } = this;
    if (hover === null || m.now - hover.since < HOVER_MS) return;
    this.hover = null;
    this.pointAt(m, hover.hit);
  }

  /** Says `text` to the selected Kith, naming what the player points at. */
  say(m: Moment, text: string): void {
    const said = text.trim();
    if (said === '') return;
    const pointing = this.pointingAt(m);
    this.queue.push({
      type: 'say',
      text: said,
      ...(pointing === null ? {} : { pointing }),
    });
    const kith = m.world.selectedKith && m.world.entities[m.world.selectedKith];
    if (kith) {
      const aboveThought = GROUND - 110 * kithScale(kith) - 92;
      m.shown.floatUp(`“${said}”`, kith.x + 10, aboveThought, '#6fbf93', m.now);
    }
  }

  /** What the talk box suggests saying. */
  placeholder(m: Moment): string {
    const target = this.pointingAt(m);
    if (target === null) return 'Say something';
    const entity =
      target.kind === 'entity' ? m.world.entities[target.id] : undefined;
    const kith =
      entity !== undefined &&
      this.registry.types.get(entity.type)?.category === 'kith';
    if (!kith) return 'Name what you’re pointing at';
    const { name } = entity.state as { readonly name: string };
    return entity.id === m.world.selectedKith
      ? `Say its name, ${name}`
      : `Say its friend's name, ${name}`;
  }

  /** Tickles the selected Kith; a heart rises over it. */
  tickle(m: Moment): void {
    this.queue.push({ type: 'tickle' });
    this.floatOverSelected(m, '♥', -6, 90, '#e0567a');
  }

  /** Scolds the selected Kith; a mark rises over it. */
  scold(m: Moment): void {
    this.queue.push({ type: 'scold' });
    this.floatOverSelected(m, '!', -3, 95, '#d9534f');
  }

  select(kith: EntityId): void {
    this.queue.push({ type: 'select', kith });
  }

  /** Names a Kith or an egg. */
  rename(kith: EntityId, name: string): void {
    const named = name.trim();
    if (named !== '') this.queue.push({ type: 'rename', kith, name: named });
  }

  /** Buys `sku` where the player's hand is, else mid-view. */
  buy(m: Moment, sku: string): void {
    this.queue.push({ type: 'buy', sku, x: this.handX(m.now, m.cam) });
  }

  /** Places a free `sku` where `buy` would, once none of its type is left. */
  adopt(m: Moment, sku: string): void {
    this.queue.push({ type: 'adopt', sku, x: this.handX(m.now, m.cam) });
  }

  private hitAt(m: Moment, p: ViewPoint): Hit | null {
    const sky = m.shown.pointing?.in === 'sky';
    const scene = sceneOf(m.world, this.registry, m.now, sky);
    return hitTest(scene, m.cam, p, m.shown.held);
  }

  /** Points where the mouse is at once, unless that would move a live ring. */
  private hoverOver(m: Moment, hit: Hit | null): void {
    const live = this.pointingAt(m);
    if (hit === null || live === null || sameTarget(live, hit.target)) {
      this.hover = null;
      if (hit !== null) this.pointAt(m, hit);
      return;
    }
    if (this.hover === null || !sameTarget(this.hover.hit.target, hit.target)) {
      this.hover = { hit, since: m.now };
    }
    this.settle(m);
  }

  /** Rings what is pointed at, and tells the Kith unless it was just pointed at. */
  private pointAt(m: Moment, hit: Hit): void {
    const { target } = hit;
    if (!pointable(m.world, this.registry, target)) return;
    m.shown.point({ ...hit.ring, target }, m.now);
    const last = this.pointed;
    const again =
      last !== null &&
      sameTarget(last.target, target) &&
      m.now - last.at < POINT_AGAIN_MS;
    this.pointed = { target, at: m.now };
    if (!again) this.queue.push({ type: 'point', target });
  }

  private pointingAt(m: Moment): Target | null {
    const ring = m.shown.pointing;
    return ring !== null && m.now - ring.at < POINTING_MS ? ring.target : null;
  }

  /** Selects a Kith, or tickles the selected one; an egg only glows. */
  private touchKith(m: Moment, kith: Entity): void {
    if (kith.id !== m.world.selectedKith) {
      this.select(kith.id);
    } else if ((kith.state as Mind).stage === 'egg') {
      m.shown.floatUp('♡', kith.x - 6, GROUND - 55, '#f2c14e', m.now);
    } else {
      this.tickle(m);
    }
  }

  private floatOverSelected(
    m: Moment,
    text: string,
    dx: number,
    above: number,
    colour: string,
  ): void {
    const kith = m.world.selectedKith && m.world.entities[m.world.selectedKith];
    if (kith) m.shown.floatUp(text, kith.x + dx, GROUND - above, colour, m.now);
  }

  private kick(id: EntityId, dir: -1 | 1, realSpeed: number): void {
    const power = realSpeed / GARDEN_TIME_SCALE;
    this.queue.push({ type: 'kick', target: id, dir, power });
  }
}
