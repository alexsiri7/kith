import type { EntityId } from '@kith/engine';

export const TABS = [
  'care',
  'shop',
  'weather',
  'words',
  'mind',
  'brain',
  'memories',
  'time',
] as const;
export type Tab = (typeof TABS)[number];

/** What a button or a dialog asks for; `perform` carries it out. */
export type Action =
  | { readonly kind: 'tickle' }
  | { readonly kind: 'scold' }
  | { readonly kind: 'rename'; readonly kith: EntityId }
  | { readonly kind: 'name'; readonly kith: EntityId; readonly name: string }
  | { readonly kind: 'select'; readonly kith: EntityId }
  | { readonly kind: 'buy'; readonly sku: string }
  | { readonly kind: 'adopt'; readonly sku: string }
  | { readonly kind: 'tab'; readonly tab: Tab }
  | { readonly kind: 'skip'; readonly hours: number }
  | { readonly kind: 'speed'; readonly times: number }
  | { readonly kind: 'startOver' };

export interface Button {
  readonly label: string;
  readonly action: Action;
  readonly disabled?: boolean;
  /** Shown as a toggle, pressed or not. */
  readonly pressed?: boolean;
  readonly tone?: 'ghost' | 'danger';
  /** Leads with a coin, as a price does. */
  readonly coin?: boolean;
  /** Read out instead of the label, when the label alone says too little. */
  readonly name?: string;
}

export interface Item {
  readonly title: string;
  readonly lines?: readonly string[];
  readonly icon?: string;
  /** In [0, 1]. */
  readonly meter?: number;
  readonly tone?: 'alert' | 'faint' | 'neg';
  readonly button?: Button;
}

/** How a list of items looks: the prototype's shop, forecast, words, beliefs, memories, habits and steps. */
export type Look = 'sku' | 'day' | 'word' | 'belief' | 'mem' | 'habit' | 'step';

export interface ScoreRow {
  readonly label: string;
  readonly score: number;
  /** Percent of the bar, from the best positive score. */
  readonly width: number;
  readonly best: boolean;
}

export type Block =
  | { readonly kind: 'heading'; readonly text: string }
  | {
      readonly kind: 'text';
      readonly text: string;
      readonly tone?: 'hint' | 'muted';
    }
  | {
      readonly kind: 'bar';
      readonly label: string;
      /** In [0, 1]. */
      readonly value: number;
      readonly tone?: 'warn' | 'good' | 'bond';
    }
  | { readonly kind: 'buttons'; readonly buttons: readonly Button[] }
  | {
      readonly kind: 'items';
      readonly look: Look;
      readonly items: readonly Item[];
    }
  | { readonly kind: 'scores'; readonly rows: readonly ScoreRow[] }
  | { readonly kind: 'why'; readonly why: Why };

/** Why the selected Kith does what it does: its name in bold, then the reason. */
export interface Why {
  readonly name: string | null;
  readonly text: string;
}

const ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export const esc = (text: string) =>
  text.replace(/[&<>"']/g, (ch) => ESCAPES[ch]!);

const percent = (value: number) =>
  Math.round(Math.min(1, Math.max(0, value)) * 100);

/** A bar's track and fill, read out as a meter. */
function meter(label: string, value: number, width = percent(value)): string {
  return `<i role="meter" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent(value)}"><b style="width:${width}%"></b></i>`;
}

export function buttonHtml(button: Button): string {
  const classes = button.tone === 'danger' ? 'ghost danger' : button.tone;
  const attrs = [
    'type="button"',
    ...(classes === undefined ? [] : [`class="${classes}"`]),
    `data-action="${esc(JSON.stringify(button.action))}"`,
    ...(button.name === undefined ? [] : [`aria-label="${esc(button.name)}"`]),
    ...(button.pressed === undefined
      ? []
      : [`aria-pressed="${button.pressed}"`]),
    ...(button.disabled === true ? ['disabled'] : []),
  ];
  const coin =
    button.coin === true ? '<span class="coin" aria-hidden="true"></span>' : '';
  return `<button ${attrs.join(' ')}>${coin}${esc(button.label)}</button>`;
}

export function whyHtml(why: Why): string {
  return why.name === null
    ? esc(why.text)
    : `<strong>${esc(why.name)}</strong>: ${esc(why.text)}`;
}

const muted = (lines: readonly string[] = []) =>
  lines.map((line) => `<span class="muted">${esc(line)}</span>`).join('');

function itemHtml(look: Look, item: Item): string {
  const tone = item.tone === undefined ? '' : ` ${item.tone}`;
  const title = `<strong>${esc(item.title)}</strong>`;
  const bar = item.meter === undefined ? '' : meter(item.title, item.meter);
  switch (look) {
    case 'sku':
      return `<div class="sku${tone}"><div>${title}${muted(item.lines)}</div>${item.button === undefined ? '' : buttonHtml(item.button)}</div>`;
    case 'day':
      return `<div class="day${tone}">${title}${muted(item.lines)}</div>`;
    case 'word':
      return `<div class="word${tone}">${title}${muted(item.lines)}${bar}</div>`;
    case 'belief':
      return `<div class="belief${tone}"><span class="ico" aria-hidden="true">${esc(item.icon ?? '')}</span><div>${title}${muted(item.lines)}${bar}</div></div>`;
    case 'mem':
      return `<li>${muted(item.lines)}${esc(item.title)}</li>`;
    case 'habit':
      return `<p class="habit">${esc(item.title)} ${muted(item.lines)}</p>`;
    case 'step':
      return `<li>${title} ${esc(item.lines?.join(' ') ?? '')}</li>`;
  }
}

const WRAP: Readonly<Record<Look, readonly [string, string]>> = {
  sku: ['<div class="shop">', '</div>'],
  day: ['<div class="fc">', '</div>'],
  word: ['<div class="words">', '</div>'],
  belief: ['<div class="beliefs">', '</div>'],
  mem: ['<ol class="mem">', '</ol>'],
  habit: ['<div>', '</div>'],
  step: ['<ol class="hint steps">', '</ol>'],
};

function blockHtml(block: Block): string {
  switch (block.kind) {
    case 'heading':
      return `<h3>${esc(block.text)}</h3>`;
    case 'text':
      return `<p${block.tone === undefined ? '' : ` class="${block.tone}"`}>${esc(block.text)}</p>`;
    case 'bar': {
      const tone = block.tone === undefined ? '' : ` ${block.tone}`;
      return `<div class="bar${tone}"><span>${esc(block.label)}</span>${meter(block.label, block.value)}</div>`;
    }
    case 'buttons':
      return `<div class="row wrap">${block.buttons.map(buttonHtml).join('')}</div>`;
    case 'items': {
      const [open, close] = WRAP[block.look];
      const items = block.items.map((item) => itemHtml(block.look, item));
      return `${open}${items.join('')}${close}`;
    }
    case 'scores':
      return `<div class="brain">${block.rows
        .map(
          (row) =>
            `<div class="opt${row.best ? ' win' : ''}"><span>${esc(row.label)}</span>${meter(row.label, row.width / 100, row.width)}<span class="muted">${row.score.toFixed(2)}</span></div>`,
        )
        .join('')}</div>`;
    case 'why':
      return `<p class="why">${whyHtml(block.why)}</p>`;
  }
}

/** The panel's markup, every text escaped. */
export function toHtml(blocks: readonly Block[]): string {
  return blocks.map(blockHtml).join('');
}
