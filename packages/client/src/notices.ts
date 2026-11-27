import { awaySummary, type AwaySummary } from '@kith/content';
import {
  fears,
  nameOf,
  shopCatalogue,
  zonesOf,
  type EntityId,
  type GameEvent,
  type Registry,
  type VerbId,
  type World,
} from '@kith/engine';
import { habitText, kithIds, kithOf, typeNoun } from './labels.js';

/** How long, in real ms, each toast shows before the next. */
export const TOAST_MS = 3_400;
/** How many toasts may wait their turn; past that the oldest is dropped. */
const WAITING = 6;

/** A question the player must answer before the garden goes on. */
export type Dialog =
  | { readonly kind: 'eggName'; readonly kith: EntityId }
  | { readonly kind: 'rename'; readonly kith: EntityId }
  | {
      readonly kind: 'memorial';
      readonly kith: EntityId;
      readonly cause: string;
    }
  | { readonly kind: 'homecoming'; readonly summary: AwaySummary };

/** A command the player gave that a Kith obeyed, until it wears off (sim ms). */
export interface Asked {
  readonly verb: VerbId;
  readonly until: number;
}

function toastFor(
  world: World,
  registry: Registry,
  event: GameEvent,
): string | null {
  const name = (id: EntityId) => nameOf(world.entities[id]?.state) || id;
  const n = name(event.actor);
  switch (event.type) {
    case 'learnedSkill':
      return `💡 ${n} learned: ${habitText(event.skill)}`;
    case 'unlearnedSkill':
      return `🌫️ ${n} lost the habit: ${habitText(event.skill)}`;
    case 'learnedWord':
      return `💬 ${n} learned “${event.word}”`;
    case 'forgotWord':
      return `🌫️ ${n} forgot “${event.word}”`;
    case 'stung':
      return `Ouch! ${n} got stung by the bees.`;
    case 'pricked':
      return `${n} poked the cactus. Ouch.`;
    case 'sick':
      return `${n} ate a red mushroom and feels sick.`;
    case 'gotHoney':
      return `${n} got some honey!`;
    case 'fellIn':
      return `Splash! ${n} fell into the river.`;
    case 'warned':
      return `${n} warned ${name(event.target)} away from danger.`;
    case 'hatch':
      return `${n} hatched!`;
    case 'eggLaid':
      return `${n} made an egg!`;
    case 'shelterDamaged':
      return 'A storm damaged a shelter.';
    case 'bridgeRaised':
      return 'A storm raised the bridge.';
    case 'bought': {
      const item = shopCatalogue(registry).find((i) => i.sku === event.sku);
      return `Bought: ${(item?.label ?? event.sku).toLowerCase()}`;
    }
    default:
      return null;
  }
}

/**
 * What the player is told: one toast at a time from what live steps do, and
 * the dialogs that wait for an answer, in the order they arose. Pure: it
 * reads worlds and events and never writes them; times are real ms.
 */
export class Notices {
  private showing: { readonly text: string; readonly until: number } | null =
    null;
  private waiting: string[] = [];
  private dialogs: Dialog[] = [];
  /** Kith seen so far, so an egg new to the garden asks for a name. */
  private readonly known = new Set<EntityId>();
  /** By `kith:zoneType`, whether it stopped at that zone's bank when last seen. */
  private readonly feared = new Map<string, boolean>();
  private readonly obeyed = new Map<EntityId, Asked>();
  private readonly died = new Map<EntityId, string>();

  /** The commands each Kith obeyed. */
  get asked(): ReadonlyMap<EntityId, Asked> {
    return this.obeyed;
  }

  /** What each Kith that died while watched died of. */
  get causes(): ReadonlyMap<EntityId, string> {
    return this.died;
  }

  /** Forgets everything and takes `world` as it is, telling nothing of it. */
  start(world: World, registry: Registry): void {
    this.showing = null;
    this.waiting = [];
    this.dialogs = [];
    this.known.clear();
    this.feared.clear();
    this.obeyed.clear();
    this.died.clear();
    for (const id of kithIds(world, registry)) this.known.add(id);
    this.fearsOf(world, registry, 0);
  }

  /** Takes in a live frame's world and what happened in it. */
  observe(
    world: World,
    registry: Registry,
    events: readonly GameEvent[],
    now: number,
  ): void {
    for (const event of events) {
      const text = toastFor(world, registry, event);
      if (text !== null) this.toast(text, now);
      const actor = world.entities[event.actor];
      const language = actor && registry.types.get(actor.type)?.language;
      if (event.type === 'understood' && event.obeyed && language) {
        this.obeyed.set(event.actor, {
          verb: event.verb,
          until: world.clock.simTime + language.obey.ms,
        });
      }
    }
    this.newcomers(world, registry, events);
    this.fearsOf(world, registry, now);
  }

  /** Takes in a stretch the garden caught up on, then welcomes the player back. */
  caughtUp(
    world: World,
    registry: Registry,
    events: readonly GameEvent[],
    since: number,
  ): void {
    this.newcomers(world, registry, events);
    this.fearsOf(world, registry, null);
    this.dialogs.push({
      kind: 'homecoming',
      summary: awaySummary(world, events, since),
    });
  }

  toast(text: string, now: number): void {
    const { showing } = this;
    if (showing !== null && showing.text === text && now < showing.until) {
      return;
    }
    if (this.waiting.includes(text)) return;
    this.waiting.push(text);
    if (this.waiting.length > WAITING) this.waiting.shift();
  }

  /** The toast showing at `now`, if any; the next takes over once it is done. */
  current(now: number): string | null {
    if (this.showing !== null && now < this.showing.until) {
      return this.showing.text;
    }
    const next = this.waiting.shift();
    this.showing =
      next === undefined ? null : { text: next, until: now + TOAST_MS };
    return next ?? null;
  }

  /** Asks the player a question after those already waiting. */
  ask(dialog: Dialog): void {
    this.dialogs.push(dialog);
  }

  /** The question to ask now, if any. */
  nextDialog(): Dialog | null {
    return this.dialogs[0] ?? null;
  }

  /** The question asked now is answered. */
  closeDialog(): void {
    this.dialogs.shift();
  }

  /** Mourns the Kith that died, then asks to name eggs new to the garden. */
  private newcomers(
    world: World,
    registry: Registry,
    events: readonly GameEvent[],
  ): void {
    for (const event of events) {
      if (event.type !== 'died') continue;
      this.died.set(event.actor, event.cause);
      this.dialogs.push({
        kind: 'memorial',
        kith: event.actor,
        cause: event.cause,
      });
    }
    for (const id of kithIds(world, registry)) {
      if (this.known.has(id)) continue;
      this.known.add(id);
      if (kithOf(world, registry, id)?.stage === 'egg') {
        this.dialogs.push({ kind: 'eggName', kith: id });
      }
    }
  }

  /**
   * Toasts each Kith that has come to stop at a hazard zone's bank since it
   * was last seen, at real time `now`; null only takes note.
   */
  private fearsOf(world: World, registry: Registry, now: number | null) {
    const zoneTypes = new Set(zonesOf(world, registry).map((z) => z.type));
    for (const id of kithIds(world, registry)) {
      const kith = kithOf(world, registry, id)!;
      const def = registry.types.get(world.entities[id]!.type)?.mind;
      if (def === undefined) continue;
      for (const type of zoneTypes) {
        const key = `${id}:${type}`;
        const was = this.feared.get(key);
        const is = fears(kith, def, type);
        this.feared.set(key, is);
        if (now !== null && was === false && is && kith.alive) {
          const noun = typeNoun(type).replace(/^(the|a) /, '');
          this.toast(`💡 ${kith.name || id} is wary of the ${noun} now`, now);
        }
      }
    }
  }
}
