import {
  conditionProblems,
  effectListProblems,
  type EffectContext,
  type EffectList,
  type KnownContent,
  type Predicate,
} from './affordance.js';
import {
  createEntity,
  formatIssues,
  type EntityType,
  type SpriteRef,
  type TypeId,
} from './entity.js';
import { affect, freeId, test, type Refusal } from './interact.js';
import type { Registry } from './registry.js';
import { spendCoins, withEntity, type EntityId, type World } from './world.js';
import { zonesOf } from './zone.js';

/** Something the player can buy, listed in the shop's catalogue from its entity type. */
export interface ShopItem {
  /** Unique across all types; what the `buy` command names. */
  readonly sku: string;
  readonly label: string;
  readonly note: string;
  /** Whole coins, above 0. */
  readonly price: number;
  readonly placement: Placement;
}

/**
 * `place` adds new entities of the type, one per offset from where the
 * player buys, all clear of every hazard zone and inside `within`; `effects`
 * then apply to each as the player, with it as the target. `limit` refuses a
 * purchase that would leave more than `most` entities of the type for which
 * `counting` holds.
 *
 * `improve` applies `effects` as the player to every entity of the type, and
 * is refused when there is none.
 */
export type Placement =
  | {
      readonly kind: 'place';
      readonly within: readonly [number, number];
      readonly offsets?: readonly number[];
      readonly state?: Readonly<Record<string, unknown>>;
      readonly effects?: EffectList;
      readonly limit?: { readonly most: number; readonly counting?: Predicate };
    }
  | { readonly kind: 'improve'; readonly effects: EffectList };

export interface CatalogueItem {
  readonly sku: string;
  readonly type: TypeId;
  readonly label: string;
  readonly note: string;
  readonly price: number;
  readonly sprite: SpriteRef;
}

/** Every type's shop items, in the registry's type order. */
export function shopCatalogue(registry: Registry): CatalogueItem[] {
  return [...registry.types.values()].flatMap((type) =>
    (type.shop ?? []).map(({ sku, label, note, price }) => ({
      sku,
      type: type.id,
      label,
      note,
      price,
      sprite: type.sprite,
    })),
  );
}

const asPlayer = (target: EntityId): EffectContext => ({
  actor: { kind: 'player' },
  target,
});

function idsOf(world: World, type: TypeId): EntityId[] {
  return Object.values(world.entities)
    .filter((entity) => entity.type === type)
    .map((entity) => entity.id);
}

/**
 * Where a group of `offsets` around a centre lands nearest `x`: wholly inside
 * `within` and clear of every hazard zone, passable or not, or null when
 * nowhere is.
 */
export function clearCentre(
  world: World,
  registry: Registry,
  x: number,
  width: number,
  offsets: readonly number[],
  within: readonly [number, number],
): number | null {
  const left = Math.min(...offsets) - width / 2;
  const right = Math.max(...offsets) + width / 2;
  const zones = zonesOf(world, registry);
  const candidates = [
    Math.min(Math.max(x, within[0] - left), within[1] - right),
    ...zones.flatMap((zone) => [zone.lo - right, zone.hi - left]),
  ];
  const clear = candidates.filter(
    (c) =>
      c + left >= within[0] &&
      c + right <= within[1] &&
      zones.every((zone) => !(c + left < zone.hi && c + right > zone.lo)),
  );
  if (clear.length === 0) return null;
  return clear.reduce((best, c) => {
    const d = Math.abs(c - x) - Math.abs(best - x);
    return d < 0 || (d === 0 && c < best) ? c : best;
  });
}

/** Why the shop refused, for the player; `reason` says it for logs and tests. */
export interface ShopRefusal extends Refusal {
  readonly code:
    | 'unknownSku'
    | 'cannotAfford'
    | 'tooMany'
    | 'nowhereClear'
    | 'nothingToImprove'
    | 'placesNothing'
    | 'stillInGarden';
}

const refuse = (code: ShopRefusal['code'], reason: string): ShopRefusal => ({
  ok: false,
  code,
  reason,
});

/** On success, `entity` is the first entity the item placed or improved. */
type Bought =
  | ShopRefusal
  | { readonly ok: true; readonly world: World; readonly entity: EntityId };

type Placed = Extract<Placement, { kind: 'place' }>;

function itemOf(
  registry: Registry,
  sku: string,
): { readonly type: EntityType; readonly item: ShopItem } | undefined {
  for (const type of registry.types.values()) {
    const item = type.shop?.find((i) => i.sku === sku);
    if (item !== undefined) return { type, item };
  }
  return undefined;
}

/** How many entities of `type` the placement's limit counts: all, without one. */
function counted(world: World, type: TypeId, placement: Placed): number {
  const counting = placement.limit?.counting;
  return idsOf(world, type).filter(
    (id) => counting === undefined || test(world, asPlayer(id), counting),
  ).length;
}

/** Adds `placement`'s entities of `type` nearest `x` to `world`, or why not. */
function placeItem(
  world: World,
  registry: Registry,
  type: EntityType,
  sku: string,
  placement: Placed,
  x: number,
): Bought {
  const { within, offsets = [0], state = {}, effects = [] } = placement;
  const centre = clearCentre(world, registry, x, type.body.w, offsets, within);
  if (centre === null) {
    return refuse('nowhereClear', `nowhere clear to place ${sku}`);
  }
  const ids: EntityId[] = [];
  const placed = offsets.reduce((next, offset) => {
    const id = freeId(next, type.id);
    ids.push(id);
    const entity = createEntity(registry, {
      id,
      type: type.id,
      x: centre + offset,
      state: { ...state },
    });
    return affect(
      withEntity(next, entity),
      registry,
      asPlayer(entity.id),
      effects,
    ).world;
  }, world);
  return { ok: true, world: placed, entity: ids[0]! };
}

/**
 * The player buys `sku` at `x`, paying its price from the wallet, or the
 * reason they cannot. A refused purchase costs nothing.
 */
export function buy(
  world: World,
  registry: Registry,
  sku: string,
  x: number,
): Bought {
  const found = itemOf(registry, sku);
  if (found === undefined) return refuse('unknownSku', `no shop item "${sku}"`);
  const { type, item } = found;
  const paid = spendCoins(world, item.price);
  if (paid === null) return refuse('cannotAfford', `cannot afford ${sku}`);
  const { placement } = item;
  if (placement.kind === 'improve') {
    const existing = idsOf(world, type.id);
    if (existing.length === 0)
      return refuse('nothingToImprove', `no ${type.id} to ${sku}`);
    const improved = existing.reduce(
      (next, id) =>
        affect(next, registry, asPlayer(id), placement.effects).world,
      paid,
    );
    return { ok: true, world: improved, entity: existing[0]! };
  }
  const { offsets = [0], limit } = placement;
  if (
    limit !== undefined &&
    counted(world, type.id, placement) + offsets.length > limit.most
  ) {
    return refuse('tooMany', `too many ${type.id}`);
  }
  return placeItem(paid, registry, type, sku, placement, x);
}

/**
 * Places `sku` at `x` free of charge once none of its type is left that its
 * limit counts, as the death memorial's new egg; otherwise the reason not.
 */
export function adopt(
  world: World,
  registry: Registry,
  sku: string,
  x: number,
): Bought {
  const found = itemOf(registry, sku);
  if (found === undefined) return refuse('unknownSku', `no shop item "${sku}"`);
  const { type, item } = found;
  const { placement } = item;
  if (placement.kind === 'improve') {
    return refuse('placesNothing', `${sku} places nothing`);
  }
  if (counted(world, type.id, placement) > 0) {
    return refuse('stillInGarden', `${type.id} still in the garden`);
  }
  return placeItem(world, registry, type, sku, placement, x);
}

/** Checks a type's shop items, phrased to follow `type "<id>" `. */
export function shopProblems(
  type: EntityType,
  defaults: Readonly<Record<string, unknown>>,
  known: KnownContent,
): string[] {
  const problems: string[] = [];
  for (const { sku, label, price, placement } of type.shop ?? []) {
    const say = (problem: string) =>
      problems.push(`shop item "${sku}" ${problem}`);
    if (sku === '') problems.push('shop item has no sku');
    if (label === '') say('has no label');
    if (!(Number.isInteger(price) && price > 0)) {
      say(`has invalid price ${price}`);
    }
    if (placement.kind === 'improve') {
      if (placement.effects.length === 0) say('improves with no effects');
      for (const problem of effectListProblems(
        placement.effects,
        defaults,
        known,
      )) {
        say(problem);
      }
      continue;
    }
    const { within, offsets, state = {}, effects = [], limit } = placement;
    if (!(within[0] < within[1])) {
      say(`places within invalid [${within.join(', ')}]`);
    }
    if (offsets?.length === 0) say('places at an empty list of offsets');
    if (limit !== undefined && !(limit.most >= 1)) {
      say(`limits to invalid ${limit.most}`);
    }
    const parsed = type.state.safeParse({ ...state });
    if (!parsed.success) {
      for (const issue of formatIssues(parsed.error)) {
        say(`places invalid state: ${issue}`);
      }
    }
    const placed = { ...defaults, ...state };
    for (const problem of [
      ...effectListProblems(effects, placed, known),
      ...conditionProblems(
        limit?.counting === undefined ? [] : [limit.counting],
        [],
        placed,
        known,
      ),
    ]) {
      say(problem);
    }
  }
  return problems;
}
