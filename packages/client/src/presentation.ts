import {
  weatherAt,
  type EntityId,
  type GameEvent,
  type Mind,
  type Registry,
  type Target,
  type World,
} from '@kith/engine';
import { pictureOf } from './pictures.js';
import type { Drop } from './sky.js';
import { GROUND, VIEW_H, VIEW_W } from './view.js';

/** How long, in real ms, each overlay stays up. */
export const SPEECH_MS = 3_500;
export const THOUGHT_MS = 2_500;
export const FX_MS = 1_200;
export const POINTING_MS = 10_000;

export interface Bubble {
  readonly text: string;
  readonly until: number;
}

export interface Thought {
  readonly pictures: readonly string[];
  readonly until: number;
}

/** A word or picture that floats up from where something happened and fades. */
export interface Fx {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly colour: string;
  readonly born: number;
}

/**
 * Where the player is pointing: a ring round an entity, from where it is drawn
 * on the ground so it follows it, or in the sky (view coordinates, as the sky
 * does not scroll).
 */
export interface PointingRing {
  readonly target: Target;
  readonly in: 'world' | 'sky';
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly at: number;
}

/** What the player is dragging, and how high, in view coordinates. */
export interface Held {
  readonly id: EntityId;
  readonly y: number;
}

/**
 * What the screen shows beyond the world itself: speech and thought bubbles,
 * floating fx, the pointing ring, what the player holds up, rain and
 * lightning. Client-side only and never saved; real milliseconds throughout.
 */
export class Presentation {
  readonly bubbles = new Map<EntityId, Bubble>();
  readonly thoughts = new Map<EntityId, Thought>();
  fx: Fx[] = [];
  drops: Drop[] = [];
  /** The lightning flash's strength, fading from 0.7 to 0. */
  flash = 0;
  pointing: PointingRing | null = null;
  held: Held | null = null;
  /** Each Kith's act when last observed, to show a thought when it changes. */
  private readonly acts = new Map<EntityId, string>();

  floatUp(text: string, x: number, y: number, colour: string, now: number) {
    this.fx.push({ text, x, y, colour, born: now });
  }

  point(ring: Omit<PointingRing, 'at'>, now: number): void {
    this.pointing = { ...ring, at: now };
  }

  /** Takes in a step of the world and what happened in it, `dtMs` after the last. */
  observe(
    world: World,
    registry: Registry,
    events: readonly GameEvent[],
    now: number,
    dtMs: number,
  ): void {
    for (const event of events) this.happened(world, registry, event, now);
    for (const entity of Object.values(world.entities)) {
      if (registry.types.get(entity.type)?.category !== 'kith') continue;
      const mind = entity.state as Mind;
      this.thinkOf(world, registry, entity.id, mind, now);
      if (mind.inZone !== null && Math.random() < 0.3 * (dtMs / 16)) {
        const x = entity.x + (Math.random() - 0.5) * 50;
        this.floatUp('💧', x, GROUND + 5, '#5aa0d8', now);
      }
    }
    this.weather(world, dtMs);
    this.expire(world, now, dtMs);
  }

  private happened(
    world: World,
    registry: Registry,
    event: GameEvent,
    now: number,
  ): void {
    const actor = world.entities[event.actor];
    if (event.type === 'said') {
      this.bubbles.set(event.actor, {
        text: event.text,
        until: now + SPEECH_MS,
      });
    }
    if (actor === undefined) return;
    if (event.type === 'hatch') {
      this.floatUp('♥', actor.x - 6, GROUND - 90, '#e0567a', now);
    } else if (event.type === 'fellIn') {
      this.floatUp('💦', actor.x - 10, GROUND - 20, '#5aa0d8', now);
    } else if (event.type === 'tockBought') {
      const price = [...registry.types.values()]
        .flatMap((type) => type.shop ?? [])
        .find((item) => item.sku === event.sku)?.price;
      if (price !== undefined) {
        this.floatUp(`-${price}`, actor.x - 10, GROUND - 60, '#e8b53a', now);
      }
    }
  }

  /** A Kith that sets out to do something new thinks of it for a moment. */
  private thinkOf(
    world: World,
    registry: Registry,
    id: EntityId,
    mind: Mind,
    now: number,
  ): void {
    const { act } = mind;
    const target = act?.target;
    const key =
      act === null
        ? ''
        : `${act.verb}:${target?.kind === 'entity' ? target.id : (target?.kind ?? '')}`;
    if (this.acts.get(id) === key) return;
    this.acts.set(id, key);
    if (act === null || mind.asleep) return;
    const meaning =
      target?.kind === 'player'
        ? 'you'
        : target?.kind === 'entity'
          ? registry.types.get(world.entities[target.id]?.type ?? '')?.meaning
          : act.verb;
    const picture = meaning === undefined ? undefined : pictureOf(meaning);
    if (picture !== undefined) {
      this.thoughts.set(id, { pictures: [picture], until: now + THOUGHT_MS });
    }
  }

  /** Rain and snow fall while the weather brings them; storms flash. */
  private weather(world: World, dtMs: number): void {
    const weather = weatherAt(world.seed, world.clock.simTime);
    if (!weather.rain) {
      this.drops = [];
    } else {
      const wanted = weather.storm ? 90 : 45;
      while (this.drops.length < wanted) {
        this.drops.push({
          x: Math.random() * VIEW_W,
          y: -10 - Math.random() * VIEW_H,
          speed: weather.snow
            ? 40 + Math.random() * 30
            : 380 + Math.random() * 200,
        });
      }
      for (const drop of this.drops) {
        drop.y += (drop.speed * dtMs) / 1000;
        drop.x += weather.snow ? Math.sin(drop.y / 30) * 0.5 : -0.6;
        if (drop.y > GROUND + 6) {
          drop.y = -10;
          drop.x = Math.random() * VIEW_W;
        }
      }
    }
    // The engine has no thunder: a storm flashes about every 40 real seconds.
    if (weather.storm && Math.random() < dtMs / 40_000) this.flash = 0.7;
  }

  private expire(world: World, now: number, dtMs: number): void {
    this.flash = Math.max(0, this.flash - (0.05 * dtMs) / 16);
    this.fx = this.fx.filter((fx) => now - fx.born < FX_MS);
    for (const [id, bubble] of this.bubbles) {
      if (bubble.until <= now) this.bubbles.delete(id);
    }
    for (const [id, thought] of this.thoughts) {
      if (thought.until <= now) this.thoughts.delete(id);
    }
    const ring = this.pointing;
    if (
      ring !== null &&
      (now - ring.at >= POINTING_MS ||
        (ring.target.kind === 'entity' && !(ring.target.id in world.entities)))
    ) {
      this.pointing = null;
    }
  }
}
