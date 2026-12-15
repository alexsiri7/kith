import { adopt, buy, type Registry, type ShopRefusal } from '@kith/engine';
import type { Action, Tab } from './blocks.js';
import type { Controls, Moment } from './controls.js';
import { kithOf } from './labels.js';
import type { Notices } from './notices.js';

/** What actions reach beyond commands: the page's garden, clock and tabs. */
export interface Host {
  readonly registry: Registry;
  readonly controls: Controls;
  readonly notices: Notices;
  /** The world as drawn now, or null before a garden begins. */
  moment(): Moment | null;
  skip(hours: number): void;
  setSpeed(times: number): void;
  startOver(): void;
  setTab(tab: Tab): void;
}

/** Why the shop refused, in the player's words. */
export function refusalText(code: ShopRefusal['code']): string {
  switch (code) {
    case 'cannotAfford':
      return 'Not enough coins.';
    case 'tooMany':
      return 'There’s no room for more of those.';
    case 'nowhereClear':
      return 'There’s nowhere clear to put it.';
    case 'unknownSku':
    case 'nothingToImprove':
      return 'There’s nothing to use that on yet.';
    case 'placesNothing':
    case 'stillInGarden':
      return 'You can’t buy that now.';
  }
}

/**
 * Carries out what the player asked for: a command for the next step, or a
 * change to the page. It never writes the world.
 */
export function perform(action: Action, host: Host): void {
  const { controls, notices } = host;
  const m = host.moment();
  switch (action.kind) {
    case 'tab':
      return host.setTab(action.tab);
    case 'skip':
      return host.skip(action.hours);
    case 'speed':
      return host.setSpeed(action.times);
    case 'startOver':
      return host.startOver();
  }
  if (m === null) return;
  switch (action.kind) {
    case 'tickle': {
      controls.tickle(m);
      const kith = kithOf(m.world, host.registry, m.world.selectedKith);
      if (kith?.asleep === true) {
        notices.toast(`${kith.name} stirs in its sleep.`, m.now);
      }
      return;
    }
    case 'scold':
      return controls.scold(m);
    case 'select':
      return controls.select(action.kith);
    case 'rename':
      return notices.ask({ kind: 'rename', kith: action.kith });
    case 'name': {
      controls.rename(action.kith, action.name);
      const selected = kithOf(m.world, host.registry, m.world.selectedKith);
      if (selected?.alive !== true) controls.select(action.kith);
      return;
    }
    case 'adopt': {
      const x = controls.handX(m.now, m.cam);
      const result = adopt(m.world, host.registry, action.sku, x);
      if (!result.ok) return notices.toast(refusalText(result.code), m.now);
      return controls.adopt(m, action.sku);
    }
    case 'buy': {
      const x = controls.handX(m.now, m.cam);
      const result = buy(m.world, host.registry, action.sku, x);
      if (!result.ok) return notices.toast(refusalText(result.code), m.now);
      return controls.buy(m, action.sku);
    }
  }
}
