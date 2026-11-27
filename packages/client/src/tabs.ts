import { NEEDS, SEED_CAKE_PRICE } from '@kith/content';
import {
  fears,
  forecast,
  lexiconOf,
  shopCatalogue,
  simToRealMs,
  zonesOf,
  type EntityId,
  type ForecastDay,
  type Registry,
  type World,
} from '@kith/engine';
import type { Block, Item, Tab } from './blocks.js';
import { whyLine, wishReason } from './header.js';
import {
  habitText,
  kithOf,
  needLabel,
  nounOf,
  opinionWords,
  plannerName,
  realSpan,
  typeNoun,
  verbLabel,
  whenText,
  type KithState,
} from './labels.js';
import type { Asked } from './notices.js';
import { pictureOf } from './pictures.js';

/** What a panel reads beyond the world. */
export interface PanelContext {
  readonly asked: ReadonlyMap<EntityId, Asked>;
  /** How many times real time the garden runs. */
  readonly speed: number;
}

const WARN_ABOVE: Readonly<Record<string, number>> = {
  hunger: 0.75,
  cold: 0.6,
  fear: 0.5,
};

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const muted = (text: string): Block => ({ kind: 'text', text, tone: 'muted' });
const hint = (text: string): Block => ({ kind: 'text', text, tone: 'hint' });
const heading = (text: string): Block => ({ kind: 'heading', text });
const nameOrYours = (kith: KithState | null) => kith?.name || 'your Kith';
const dayHours = (world: World) => 24 / world.clock.scale;

export function care(world: World, registry: Registry, id: EntityId | null) {
  const kith = kithOf(world, registry, id);
  if (kith === null || id === null) return [muted('No Kith chosen.')];
  if (!kith.alive) return [muted(`${kith.name} has died.`)];
  const rename = {
    label: 'Rename',
    action: { kind: 'rename', kith: id },
    tone: 'ghost',
  } as const;
  if (kith.stage === 'egg') {
    return [
      muted('Keep the egg company. It will hatch soon.'),
      { kind: 'buttons', buttons: [rename] },
    ] satisfies Block[];
  }
  const needs = [
    ...NEEDS.filter((need) => need in kith.needs),
    ...Object.keys(kith.needs).filter(
      (need) => !(NEEDS as readonly string[]).includes(need),
    ),
  ];
  const { player } = kith;
  return [
    heading('Feelings'),
    ...needs.map((need): Block => ({
      kind: 'bar',
      label: needLabel(need),
      value: kith.needs[need]!,
      ...(kith.needs[need]! > (WARN_ABOVE[need] ?? 1) && { tone: 'warn' }),
    })),
    {
      kind: 'bar',
      label: 'Health',
      value: kith.health,
      tone: kith.health < 0.4 ? 'warn' : 'good',
    },
    heading('Your bond'),
    { kind: 'bar', label: 'Trust', value: player.trust, tone: 'bond' },
    { kind: 'bar', label: 'Affection', value: player.affection, tone: 'bond' },
    {
      kind: 'bar',
      label: 'Knows you',
      value: player.familiarity,
      tone: 'bond',
    },
    {
      kind: 'buttons',
      buttons: [
        { label: 'Tickle', action: { kind: 'tickle' } },
        { label: 'Scold', action: { kind: 'scold' }, tone: 'ghost' },
        rename,
      ],
    },
    hint(
      `Tickling rewards whatever ${kith.name} just did. Scolding discourages it. Tap the ball to kick it. Point at something and say one word to name it. Drag the garden or tap the map to look around. Tap the lever, music box, word board, food machine or spinning top to use them. Drag gadgets and shelters to move them.`,
    ),
  ] satisfies Block[];
}

export function shop(
  world: World,
  registry: Registry,
  id: EntityId | null,
): Block[] {
  const { coins } = world.player;
  const kith = kithOf(world, registry, id);
  return [
    {
      kind: 'items',
      look: 'sku',
      items: shopCatalogue(registry).map((item) => ({
        title: item.label,
        lines: [item.note],
        button: {
          label: String(item.price),
          name: `Buy ${item.label.toLowerCase()} for ${item.price} coins`,
          coin: true,
          action: { kind: 'buy', sku: item.sku },
          disabled: coins < item.price,
        },
      })),
    },
    hint(
      `${plannerName(world, registry)} looks after everyone, even while you’re away. When a Kith is very hungry or weak, it first shows them free food (carrots, berries, the food machine), then buys seed cakes with your coins, ${SEED_CAKE_PRICE} each. Leave coins before a long absence, especially with a big family. Coins come from a daily allowance, time spent together, and new words ${nameOrYours(kith)} learns.`,
    ),
  ];
}

function wxText(day: ForecastDay): string {
  if (day.storm) return 'Storm';
  if (day.snow) return 'Snow';
  if (day.rain) return 'Rain';
  return day.lo < 1 ? 'Frost' : 'Clear';
}

const DAY_TITLES = ['Today', 'Tomorrow', 'Day after'];

export function weather(
  world: World,
  registry: Registry,
  id: EntityId | null,
): Block[] {
  const now = world.clock.simTime;
  const days = forecast(world.seed, now, 3).map((day, i): Item => ({
    title: DAY_TITLES[i]!,
    lines: [
      i === 0
        ? 'now'
        : `in ${realSpan(simToRealMs(world.clock, day.start - now))}`,
      wxText(day),
      `${day.lo.toFixed(0)}° to ${day.hi.toFixed(0)}°`,
    ],
    ...((day.storm || day.lo < 1) && { tone: 'alert' }),
  }));
  const entities = Object.values(world.entities);
  const shelters = entities.filter((e) => e.type === 'shelter');
  const bridges = zonesOf(world, registry).filter(
    (zone) => registry.types.get(zone.type)?.zone?.passableWhen !== undefined,
  );
  const machine = entities.find((e) => e.type === 'food-machine');
  const kith = kithOf(world, registry, id);
  const notes = [
    ...bridges.map(
      (zone) =>
        `The bridge over ${typeNoun(zone.type)} is ${zone.passable ? 'down' : 'up'}; storms raise it.`,
    ),
    ...(machine === undefined
      ? []
      : [
          `Food machine: ${(machine.state as { readonly stock: number }).stock} left today.`,
        ]),
    `A garden day lasts ${dayHours(world)} real hours. Storms damage the shelter. Below about 8°C, ${nameOrYours(kith)} gets cold outside. Carrots only grow above 4°C. Plan before you leave.`,
  ];
  return [
    { kind: 'items', look: 'day', items: days },
    ...shelters.map((shelter, i): Block => {
      const { integrity } = shelter.state as { readonly integrity: number };
      return {
        kind: 'bar',
        label: shelters.length > 1 ? `Shelter ${i + 1}` : 'Shelter',
        value: integrity,
        tone: integrity < 0.4 ? 'warn' : 'good',
      };
    }),
    hint(notes.join(' ')),
  ];
}

function teachHelp(name: string): Block[] {
  return [
    heading('Three ways to teach words'),
    {
      kind: 'items',
      look: 'step',
      items: [
        {
          title: 'Point and name.',
          lines: [
            `Point at something (hover, or tap on a phone), then type its name, like "ball". Works best when ${name} is nearby and looking.`,
          ],
        },
        {
          title: 'The word board',
          lines: [
            `in the meadow. Tap it: it lights up with a picture and a word, and ${name} comes over to watch. The board keeps showing a word until it sticks, then moves on to a new one. Drag it closer to home if you like.`,
          ],
        },
        {
          title: 'Just talk.',
          lines: [
            `Say your name often, and name feelings while ${name} has them ("hungry" when it's hungry).`,
          ],
        },
      ],
    },
  ];
}

/** What a word means to a Kith: its kin by name, else the meaning itself. */
function meaningText(world: World, meaning: string): string {
  return meaning.startsWith('kin:')
    ? nounOf(world, meaning.slice('kin:'.length))
    : meaning;
}

export function words(
  world: World,
  registry: Registry,
  id: EntityId | null,
): Block[] {
  const kith = kithOf(world, registry, id);
  const name = nameOrYours(kith);
  const entity = id === null ? undefined : world.entities[id];
  const language = entity && registry.types.get(entity.type)?.language;
  const lexicon = id === null ? {} : lexiconOf(world, registry, id);
  const entries = Object.entries(lexicon).sort(
    ([, a], [, b]) => b.strength - a.strength,
  );
  if (entries.length === 0 || language === undefined) return teachHelp(name);
  return [
    {
      kind: 'items',
      look: 'word',
      items: entries.map(([word, entry]) => ({
        title: word,
        lines: [meaningText(world, entry.meaning)],
        meter: entry.strength,
        ...(entry.strength < language.teaching.speakable && { tone: 'faint' }),
      })),
    },
    hint(
      "Faded words can't be spoken yet. Repeat them. Words stick best after a good sleep.",
    ),
    ...teachHelp(name),
  ];
}

export function mind(
  world: World,
  registry: Registry,
  id: EntityId | null,
): Block[] {
  const kith = kithOf(world, registry, id);
  const name = nameOrYours(kith);
  const now = world.clock.simTime;
  const wants = (kith?.biases ?? []).filter(
    (bias) => bias.wish === true && bias.until > now,
  );
  const beliefs = kith?.beliefs ?? [];
  const dreams = world.dreams.slice().reverse().slice(0, 12);
  return [
    heading(`What ${name} wants to do`),
    ...(wants.length === 0 || kith === null
      ? [muted('Nothing it wishes for right now.')]
      : [
          {
            kind: 'items',
            look: 'belief',
            items: wants.map((want): Item => {
              const target =
                want.target === undefined
                  ? undefined
                  : world.entities[want.target];
              const meaning =
                (target && registry.types.get(target.type)?.meaning) ??
                want.verb;
              return {
                title:
                  want.target === undefined
                    ? verbLabel(want.verb)
                    : `${verbLabel(want.verb)} ${nounOf(world, want.target)}`,
                lines: [`“${wishReason(world, registry, kith, want)}”`],
                icon: pictureOf(meaning) ?? '✨',
              };
            }),
          } satisfies Block,
          hint(
            "It follows these when it's fed, warm and safe. Needs always come first.",
          ),
        ]),
    heading(`What ${name} believes`),
    beliefs.length === 0
      ? muted('Nothing yet. Beliefs form overnight, from how the day went.')
      : {
          kind: 'items',
          look: 'belief',
          items: beliefs.map((belief) => ({
            title: `“${belief.text}”`,
            icon:
              pictureOf(belief.about === 'night' ? 'sleep' : belief.about) ??
              '?',
            meter: Math.abs(belief.feel) * belief.strength,
            ...(belief.feel < 0 && { tone: 'neg' }),
          })),
        },
    heading('Dreams'),
    dreams.length === 0
      ? muted(
          `No dreams yet. After each night's sleep, ${name}'s dream appears here.`,
        )
      : {
          kind: 'items',
          look: 'mem',
          items: dreams.map((dream) => ({
            title: dream.text,
            lines: [
              dream.kith === null
                ? whenText(dream.simTime)
                : `${nounOf(world, dream.kith)}, ${whenText(dream.simTime)}`,
            ],
          })),
        },
  ];
}

function habitStrength(value: number): string {
  if (value > 0.8) return 'strong';
  if (value > 0.5) return 'firm';
  return 'forming';
}

/** Every option its last decision weighed, best first, as the engine scored them. */
function lastDecision(world: World, kith: KithState): Block {
  const scores = kith.lastScores;
  if (scores.length === 0) return muted('Deciding…');
  const best = Math.max(0.01, ...scores.map((s) => s.score));
  return {
    kind: 'scores',
    rows: scores.map((option, i) => ({
      label:
        option.target === null ||
        (option.target === 'player' && option.verb === 'approach')
          ? verbLabel(option.verb)
          : `${verbLabel(option.verb)} ${nounOf(world, option.target)}`,
      score: option.score,
      width: Math.max(3, Math.round((Math.max(0, option.score) / best) * 100)),
      best: i === 0,
    })),
  };
}

function habits(kith: KithState): Block {
  const formed = kith.skills
    .map((skill) => {
      const [need = '', verb = '', category = ''] = skill.split(':');
      const value =
        Object.entries(kith.values[need]?.[verb] ?? {}).find(
          ([c]) => c === category,
        )?.[1] ?? 0;
      return { skill, value };
    })
    .sort((a, b) => b.value - a.value)
    .slice(0, 10);
  if (formed.length === 0) {
    return muted(
      'None yet. Habits form as needs get relieved, and when you tickle or scold.',
    );
  }
  return {
    kind: 'items',
    look: 'habit',
    items: formed.map(({ skill, value }) => ({
      title: capital(habitText(skill)),
      lines: [`(${habitStrength(value)})`],
    })),
  };
}

export function brain(
  world: World,
  registry: Registry,
  id: EntityId | null,
  ctx: PanelContext,
): Block[] {
  const kith = kithOf(world, registry, id);
  const entity = id === null ? undefined : world.entities[id];
  const def = entity && registry.types.get(entity.type)?.mind;
  if (kith === null || def === undefined || kith.stage === 'egg') {
    return [muted('Nothing to see yet.')];
  }
  if (!kith.alive) return [muted('Nothing to see yet.')];
  const zoneTypes = [...new Set(zonesOf(world, registry).map((z) => z.type))];
  const opinions = Object.entries(kith.opinions)
    .filter(([type]) => !zoneTypes.includes(type))
    .sort(([, a], [, b]) => Math.abs(b) - Math.abs(a));
  const kin = Object.entries(kith.bonds).filter(
    ([other]) => other in world.entities,
  );
  return [
    { kind: 'why', why: whyLine(world, registry, id, ctx.asked) },
    heading('Last decision'),
    lastDecision(world, kith),
    heading('Habits it has formed'),
    habits(kith),
    heading('River wariness'),
    ...zoneTypes.flatMap((type): Block[] => {
      const wary = fears(kith, def, type);
      return [
        {
          kind: 'bar',
          label: capital(typeNoun(type).replace(/^(the|a) /, '')),
          value: Math.max(0, -(kith.opinions[type] ?? 0)),
          tone: wary ? 'good' : 'warn',
        },
        ...(wary ? [muted(`${kith.name} stops at the bank.`)] : []),
      ];
    }),
    heading('What it thinks of things'),
    opinions.length === 0
      ? muted('Nothing yet.')
      : {
          kind: 'items',
          look: 'habit',
          items: opinions.map(([type, v]) => ({
            title: `${capital(typeNoun(type))}: ${opinionWords(v)}`,
          })),
        },
    heading('Relationships'),
    {
      kind: 'bar',
      label: `You (${world.player.name || 'you'})`,
      value: kith.player.affection,
      tone: 'bond',
    },
    ...kin.map(([other, bond]): Block => {
      const theirs = kithOf(world, registry, other);
      const family = kith.parents.includes(other)
        ? ' (parent)'
        : theirs?.parents.includes(id!) === true
          ? ' (child)'
          : '';
      return {
        kind: 'bar',
        label: `${nounOf(world, other)}${family}`,
        value: bond.affection,
        tone: 'bond',
      };
    }),
    hint('Bars show affection.'),
  ];
}

export function memories(world: World): Block[] {
  if (world.moments.length === 0) {
    return [muted('Moments you share will be kept here.')];
  }
  return [
    {
      kind: 'items',
      look: 'mem',
      items: world.moments
        .slice()
        .reverse()
        .map((moment) => ({
          title: moment.text,
          lines: [whenText(moment.simTime)],
        })),
    },
  ];
}

export function time(
  world: World,
  registry: Registry,
  id: EntityId | null,
  ctx: PanelContext,
): Block[] {
  const name = nameOrYours(kithOf(world, registry, id));
  return [
    hint(
      `A garden day lasts ${dayHours(world)} real hours, and ${name} lives about two real weeks. Test controls below: skipping time counts as being away.`,
    ),
    {
      kind: 'buttons',
      buttons: [
        { label: 'Skip 1 hour', action: { kind: 'skip', hours: 1 } },
        { label: 'Skip 6 hours', action: { kind: 'skip', hours: 6 } },
        { label: 'Skip 1 day', action: { kind: 'skip', hours: 24 } },
      ],
    },
    {
      kind: 'buttons',
      buttons: [1, 60].map((times) => ({
        label: times === 1 ? 'Real time' : `${times}× speed`,
        action: { kind: 'speed', times },
        pressed: ctx.speed === times,
        ...(ctx.speed !== times && { tone: 'ghost' }),
      })),
    },
    {
      kind: 'buttons',
      buttons: [
        { label: 'Start over', action: { kind: 'startOver' }, tone: 'danger' },
      ],
    },
  ];
}

/** The open tab's panel, for the selected Kith. */
export function panelOf(
  tab: Tab,
  world: World,
  registry: Registry,
  ctx: PanelContext,
): Block[] {
  const id = world.selectedKith;
  switch (tab) {
    case 'care':
      return care(world, registry, id);
    case 'shop':
      return shop(world, registry, id);
    case 'weather':
      return weather(world, registry, id);
    case 'words':
      return words(world, registry, id);
    case 'mind':
      return mind(world, registry, id);
    case 'brain':
      return brain(world, registry, id, ctx);
    case 'memories':
      return memories(world);
    case 'time':
      return time(world, registry, id, ctx);
  }
}
