import type { Registry, World } from '@kith/engine';
import { perform, type Host } from './actions.js';
import { esc, toHtml, whyHtml, type Action, type Tab } from './blocks.js';
import {
  eggNames,
  eggNameView,
  homecomingView,
  memorialView,
  renameView,
  suggestNames,
} from './dialogs.js';
import { headerView, rosterView, statusView, whyLine } from './header.js';
import type { Dialog, Notices } from './notices.js';
import { panelOf } from './tabs.js';

/** What the page asks of its host beyond what buttons do. */
export interface PageHost extends Host {
  /** Begins a new garden for the player, with these names for its two eggs. */
  begin(playerName: string, eggs: [string, string]): void;
  /** The player is back in the garden after being away. */
  greet(): void;
}

/** The panel re-renders at most this often, in real ms, unless asked sooner. */
const PANEL_MS = 1_000;

/** The tab a tab button opens, from the action it performs. */
function tabOf(button: HTMLElement): Tab {
  const action = JSON.parse(button.dataset.action!) as Action;
  if (action.kind !== 'tab')
    throw new Error('Kith needs tab buttons to open tabs');
  return action.tab;
}

/**
 * Keeps `dialog` open while `waiting`. Escape is refused, but a browser may
 * close a modal anyway on a repeated press, so it is opened again.
 */
function keepOpen(dialog: HTMLDialogElement, waiting: () => boolean): void {
  dialog.addEventListener('cancel', (e) => e.preventDefault());
  dialog.addEventListener('close', () => {
    if (waiting()) dialog.showModal();
  });
}

function find<T extends Element>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (element === null) throw new Error(`Kith needs ${selector} on the page`);
  return element;
}

/**
 * The chrome around the garden: header, roster, status, why line, tabs,
 * toasts and dialogs. It draws what the world and notices hold and hands
 * every press to `perform`.
 */
export class Page {
  private tab: Tab = 'care';
  private panelAt = -Infinity;
  private readonly painted = new Map<Element, string>();
  /** The notices dialog showing, if any. */
  private asking: {
    readonly dialog: Dialog;
    readonly action: Action | null;
  } | null = null;
  private suggested: [string, string] = ['', ''];
  /** Whether the intro still waits for the player's names. */
  private naming = false;
  /**
   * Whether a pointer is down on a button. Rewriting the button under it
   * would lose the click, so nothing is rewritten until it lifts.
   */
  private holding = false;
  private readonly el;

  constructor(
    doc: Document,
    private readonly host: PageHost,
    private readonly random: () => number = Math.random,
  ) {
    this.el = {
      name: find(doc, '#kith-name'),
      age: find(doc, '#kith-age'),
      coins: find(doc, '#coins'),
      roster: find(doc, '#roster'),
      doing: find(doc, '#kith-doing'),
      now: find(doc, '#now'),
      why: find(doc, '#why'),
      panel: find<HTMLElement>(doc, '#panel'),
      tabs: [...doc.querySelectorAll<HTMLElement>('.tabs [data-action]')].map(
        (button) => ({ button, tab: tabOf(button) }),
      ),
      toast: find<HTMLElement>(doc, '#toast'),
      intro: find<HTMLDialogElement>(doc, '#two-eggs'),
      away: find<HTMLDialogElement>(doc, '#away'),
      death: find<HTMLDialogElement>(doc, '#death'),
      nameEgg: find<HTMLDialogElement>(doc, '#name-egg'),
    };
    doc.addEventListener('click', (e) => this.pressed(e));
    doc.addEventListener('pointerdown', (e) => {
      this.holding =
        e.target instanceof Element &&
        e.target.closest('[data-action]') !== null;
    });
    for (const type of ['pointerup', 'pointercancel'] as const) {
      doc.addEventListener(type, () => (this.holding = false));
    }
    this.wireIntro();
    for (const dialog of [this.el.away, this.el.death, this.el.nameEgg]) {
      keepOpen(dialog, () => this.asking !== null);
      dialog.addEventListener('submit', (e) => {
        e.preventDefault();
        this.answered();
      });
    }
  }

  /** Whether a dialog waits for an answer, so the garden holds still. */
  get busy(): boolean {
    return this.naming || this.asking !== null;
  }

  setTab(tab: Tab): void {
    this.tab = tab;
    this.panelAt = -Infinity;
  }

  /** Asks for the player's name and two egg names to begin a garden. */
  showIntro(): void {
    this.suggested = suggestNames(this.random);
    const form = this.el.intro;
    for (const input of form.querySelectorAll('input')) input.value = '';
    find<HTMLInputElement>(form, '#first-egg').placeholder = this.suggested[0];
    find<HTMLInputElement>(form, '#second-egg').placeholder = this.suggested[1];
    this.naming = true;
    if (!form.open) form.showModal();
  }

  /** Draws the chrome for `world` at real time `now`. */
  paint(
    world: World,
    registry: Registry,
    notices: Notices,
    speed: number,
    now: number,
  ): void {
    const { el } = this;
    const header = headerView(world, registry, notices.causes);
    this.write(el.name, esc(header.name));
    this.write(el.age, esc(header.age));
    this.write(el.coins, String(header.coins));
    this.write(
      el.roster,
      rosterView(world, registry)
        .map(
          (chip) =>
            `<button type="button" aria-pressed="${chip.pressed}" data-action="${esc(JSON.stringify({ kind: 'select', kith: chip.id }))}"><span class="dot" aria-hidden="true" style="background:hsl(${chip.hue},55%,58%)"></span>${esc(chip.name)} <span class="st">${esc(chip.stage)}</span></button>`,
        )
        .join(''),
    );
    const status = statusView(world, registry);
    this.write(el.doing, esc(status.doing));
    this.write(el.now, esc(status.clock));
    const why = whyLine(world, registry, world.selectedKith, notices.asked);
    this.write(el.why, whyHtml(why));
    for (const { button, tab } of el.tabs) {
      const selected = String(tab === this.tab);
      if (button.getAttribute('aria-selected') !== selected) {
        button.setAttribute('aria-selected', selected);
      }
    }
    if (!this.holding && now - this.panelAt >= PANEL_MS) {
      this.panelAt = now;
      const blocks = panelOf(this.tab, world, registry, {
        asked: notices.asked,
        speed,
      });
      this.writePanel(toHtml(blocks));
    }
    const toast = notices.current(now);
    el.toast.hidden = toast === null;
    if (toast !== null && el.toast.textContent !== toast) {
      el.toast.textContent = toast;
    }
    if (!this.busy) this.ask(world, registry, notices);
  }

  /** Writes `html` into `element` only when it changed. */
  private write(element: Element, html: string): void {
    if (this.holding || this.painted.get(element) === html) return;
    this.painted.set(element, html);
    element.innerHTML = html;
  }

  /** Swaps the panel, keeping keyboard focus on the same button. */
  private writePanel(html: string): void {
    const { panel } = this.el;
    if (this.painted.get(panel) === html) return;
    const focused = document.activeElement;
    const key =
      focused instanceof HTMLElement && panel.contains(focused)
        ? focused.dataset.action
        : undefined;
    this.write(panel, html);
    if (key === undefined) return;
    for (const button of panel.querySelectorAll<HTMLElement>('[data-action]')) {
      if (button.dataset.action === key) return button.focus();
    }
  }

  private pressed(e: MouseEvent): void {
    if (!(e.target instanceof Element)) return;
    const json = e.target.closest<HTMLElement>('[data-action]')?.dataset.action;
    if (json === undefined) return;
    perform(JSON.parse(json) as Action, this.host);
    this.panelAt = -Infinity;
  }

  private wireIntro(): void {
    const form = this.el.intro;
    const name = find<HTMLInputElement>(form, '#player-name');
    const error = find<HTMLElement>(form, '#player-name-error');
    keepOpen(form, () => this.naming);
    name.addEventListener('input', () => (error.hidden = true));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const player = name.value.trim();
      if (player === '') {
        error.hidden = false;
        name.setAttribute('aria-invalid', 'true');
        return name.focus();
      }
      name.removeAttribute('aria-invalid');
      const typed = [
        find<HTMLInputElement>(form, '#first-egg').value,
        find<HTMLInputElement>(form, '#second-egg').value,
      ] as const;
      this.naming = false;
      form.close();
      this.host.begin(player, eggNames(typed, this.suggested));
      this.panelAt = -Infinity;
    });
  }

  /** Opens the next dialog the notices hold. */
  private ask(world: World, registry: Registry, notices: Notices): void {
    const dialog = notices.nextDialog();
    if (dialog === null) return;
    const { el } = this;
    let action: Action | null = null;
    let open: HTMLDialogElement;
    if (dialog.kind === 'eggName' || dialog.kind === 'rename') {
      const view =
        dialog.kind === 'eggName'
          ? eggNameView(world, registry, dialog.kith, this.random)
          : renameView(world, registry, dialog.kith);
      open = el.nameEgg;
      find(open, 'h2').textContent = view.title;
      const text = find<HTMLElement>(open, 'p');
      text.textContent = view.text;
      text.hidden = view.text === '';
      const input = find<HTMLInputElement>(open, 'input');
      input.value = '';
      input.placeholder = view.placeholder;
    } else if (dialog.kind === 'memorial') {
      const view = memorialView(world, registry, dialog.kith, dialog.cause);
      open = el.death;
      action = view.action;
      find(open, 'h2').textContent = view.title;
      find(open, '.cause').textContent = view.cause;
      find(open, 'ol').innerHTML = view.moments
        .map((moment) => `<li>${esc(moment)}</li>`)
        .join('');
      find(open, 'button').textContent = view.button;
    } else {
      const view = homecomingView(world, registry, dialog.summary);
      open = el.away;
      find(open, 'h2').textContent = view.title;
      find(open, 'ul').innerHTML = view.lines
        .map((line) => `<li>${esc(line)}</li>`)
        .join('');
      find(open, 'button').textContent = view.button;
    }
    this.asking = { dialog, action };
    open.showModal();
  }

  /** The dialog showing is answered: do what it asked, then let the next come. */
  private answered(): void {
    const asking = this.asking;
    if (asking === null) return;
    this.asking = null;
    const { dialog } = asking;
    if (dialog.kind === 'eggName' || dialog.kind === 'rename') {
      const input = find<HTMLInputElement>(this.el.nameEgg, 'input');
      const name = input.value.trim() || input.placeholder;
      perform({ kind: 'name', kith: dialog.kith, name }, this.host);
      this.el.nameEgg.close();
    } else if (dialog.kind === 'memorial') {
      if (asking.action !== null) perform(asking.action, this.host);
      this.el.death.close();
    } else {
      this.el.away.close();
      this.host.greet();
    }
    this.host.notices.closeDialog();
    this.panelAt = -Infinity;
  }
}
