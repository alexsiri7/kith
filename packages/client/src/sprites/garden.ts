import { BOARD_WORDS } from '@kith/content';
import type { Entity } from '@kith/engine';
import { disc, mix, oval, rounded, type Paint } from '../paint.js';
import { PICTURES } from '../pictures.js';
import { GROUND, VIEW_H } from '../view.js';
import { hitBox, now, type Place, type Scene, type Sprite } from './sprite.js';

/** Where a tap lands on it: `w` wide, from `top` px up to `below` px down. */
const touch =
  (w: number, top: number, below: number, dx = 0): NonNullable<Sprite['hit']> =>
  (_entity, _scene, at) =>
    hitBox(at.x + dx, w, GROUND - top, GROUND + below);

const scenery = (
  reach: number,
  draw: (g: Paint, entity: Entity, scene: Scene, at: Place) => void,
): Sprite => ({ layer: 'scenery', reach, draw });

const stateOf = <S>(entity: Entity) => entity.state as S;

/** Darkens a colour towards its night shade as the scene darkens. */
const shade = (scene: Scene, day: string, night: string) =>
  mix(day, night, Math.min(1, scene.dark));

/** Its zone's span, `[x - w/2, x + w/2]`, as the engine has it. */
function spanOf(entity: Entity, scene: Scene): [number, number] {
  const half = (scene.registry.types.get(entity.type)?.body.w ?? 0) / 2;
  return [entity.x - half, entity.x + half];
}

const RIVER: Sprite = {
  layer: 'ground',
  reach: 80,
  draw(g, entity, scene) {
    const [x1, x2] = spanOf(entity, scene);
    const { bridge } = stateOf<{ readonly bridge: boolean }>(entity);
    g.fillStyle = shade(scene, '#4d86b8', '#1d3550');
    g.fillRect(x1, GROUND + 4, x2 - x1, VIEW_H - GROUND);
    g.fillStyle = shade(scene, '#6f5a3e', '#2e261c');
    g.fillRect(x1 - 6, GROUND - 2, 6, VIEW_H - GROUND + 2);
    g.fillRect(x2, GROUND - 2, 6, VIEW_H - GROUND + 2);
    g.strokeStyle = 'rgba(255,255,255,.45)';
    g.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      g.beginPath();
      for (let x = x1; x <= x2; x += 6) {
        const y =
          GROUND + 14 + i * 16 + Math.sin(x / 14 + scene.t / 300 + i) * 2.5;
        if (x === x1) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }
    g.fillStyle = '#a67c52';
    if (bridge) {
      g.fillRect(x1 - 6, GROUND - 4, x2 - x1 + 12, 8);
      g.fillStyle = '#7d5a39';
      for (let x = x1; x < x2; x += 14) g.fillRect(x, GROUND - 4, 2, 8);
    } else {
      g.save();
      g.translate(x1 - 4, GROUND - 2);
      g.rotate(-Math.PI / 2 + 0.12);
      g.fillRect(0, -4, x2 - x1 + 8, 8);
      g.restore();
    }
  },
  hit(entity, scene) {
    const [x1, x2] = spanOf(entity, scene);
    return { x: x1, y: GROUND - 10, w: x2 - x1, h: VIEW_H - GROUND + 10 };
  },
};

interface Hive {
  readonly honey: number;
  readonly anger: number;
  readonly swarm: { readonly victim: string; readonly until: number } | null;
}

const BEEHIVE: Sprite = {
  layer: 'scenery',
  reach: 60,
  draw(g, entity, scene) {
    const { x } = entity;
    const { honey, anger } = stateOf<Hive>(entity);
    g.fillStyle = '#6b4f35';
    g.fillRect(x - 2, GROUND - 60, 4, 60);
    g.fillRect(x - 2, GROUND - 60, 26, 4);
    g.fillStyle = '#e0a93a';
    for (let i = 0; i < 4; i++) {
      oval(g, x + 22, GROUND - 48 + i * 9, 14 - Math.abs(i - 1.5) * 3, 6);
    }
    g.fillStyle = '#5a3f2b';
    disc(g, x + 22, GROUND - 26, 3);
    if (honey > 0) {
      g.fillStyle = '#f2c14e';
      disc(g, x + 32, GROUND - 32, 3);
    }
    const bees = 3 + Math.round(anger * 8);
    g.fillStyle = '#2a2230';
    for (let i = 0; i < bees; i++) {
      const a = scene.t / (300 - anger * 150) + i * 2.1;
      g.fillRect(
        x + 22 + Math.cos(a) * (18 + anger * 14),
        GROUND - 36 + Math.sin(a * 1.3) * (14 + anger * 8),
        2.5,
        2.5,
      );
    }
  },
  front(g, entity, scene) {
    const { swarm } = stateOf<Hive>(entity);
    if (swarm === null || swarm.until <= now(scene)) return;
    const victim = scene.world.entities[swarm.victim];
    if (victim === undefined) return;
    g.fillStyle = '#2a2230';
    for (let i = 0; i < 12; i++) {
      const a = scene.t / 90 + i * 1.7;
      g.fillRect(
        victim.x + Math.cos(a) * 24,
        GROUND - 40 + Math.sin(a * 1.4) * 22,
        2.5,
        2.5,
      );
    }
  },
  hit: touch(52, 62, -14, 22),
};

const CACTUS = scenery(30, (g, { x }) => {
  g.fillStyle = '#4f8a4a';
  rounded(g, x - 9, GROUND - 58, 18, 58, 8);
  rounded(g, x - 26, GROUND - 42, 10, 24, 5);
  g.fillRect(x - 20, GROUND - 26, 12, 7);
  rounded(g, x + 16, GROUND - 48, 10, 22, 5);
  g.fillRect(x + 8, GROUND - 32, 12, 7);
  g.strokeStyle = '#e9f0d8';
  g.lineWidth = 1;
  for (let i = 0; i < 8; i++) {
    const y = GROUND - 52 + i * 6;
    g.beginPath();
    g.moveTo(x - 9, y);
    g.lineTo(x - 13, y - 2);
    g.moveTo(x + 9, y + 3);
    g.lineTo(x + 13, y + 1);
    g.stroke();
  }
  g.fillStyle = '#e0567a';
  disc(g, x, GROUND - 60, 5);
});

const LEVER = scenery(36, (g, entity, scene) => {
  const { river } = stateOf<{ readonly river: string }>(entity);
  const bridge =
    (scene.world.entities[river]?.state as { readonly bridge?: boolean })
      ?.bridge === true;
  const { x } = entity;
  g.fillStyle = '#6b6b6b';
  rounded(g, x - 10, GROUND - 12, 20, 12, 3);
  const ang = bridge ? 0.6 : -0.6;
  const kx = x + Math.sin(ang) * 30;
  const ky = GROUND - 8 - Math.cos(ang) * 30;
  g.strokeStyle = '#4a3a2a';
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(x, GROUND - 8);
  g.lineTo(kx, ky);
  g.stroke();
  g.fillStyle = bridge ? '#6fbf93' : '#d9534f';
  disc(g, kx, ky, 5);
});

const WORD_BOARD = scenery(42, (g, entity, scene, at) => {
  const { shown, shownUntil } = stateOf<{
    readonly shown: number;
    readonly shownUntil: number;
  }>(entity);
  const word = BOARD_WORDS[shown];
  const on = shownUntil > now(scene) && word !== undefined;
  const { x } = at;
  g.fillStyle = '#6b4f35';
  g.fillRect(x - 3, GROUND - 60, 6, 60);
  g.fillStyle = '#8a6a48';
  rounded(g, x - 40, GROUND - 118, 80, 62, 8);
  g.fillStyle = on ? '#fdf6e3' : '#3a4640';
  rounded(g, x - 33, GROUND - 111, 66, 48, 5);
  g.textAlign = 'center';
  if (on) {
    g.font = '22px system-ui, sans-serif';
    g.fillText(PICTURES[word.meaning], x, GROUND - 84);
    g.fillStyle = '#23302a';
    g.font = '800 15px Nunito, sans-serif';
    g.fillText(word.word, x, GROUND - 67);
  } else {
    g.fillStyle = '#9fb3a8';
    g.font = '700 11px Nunito, sans-serif';
    g.fillText('WORDS', x, GROUND - 83);
  }
  g.fillStyle = '#d9534f';
  disc(g, x + 30, GROUND - 50, 6);
  if (!on) {
    g.fillStyle = '#fff';
    g.font = '700 9px Nunito, sans-serif';
    g.textAlign = 'left';
    g.fillText('TAP', x + 22, GROUND - 38);
  }
});

const MUSIC_BOX = scenery(36, (g, entity, scene, at) => {
  const { playingUntil } = stateOf<{ readonly playingUntil: number }>(entity);
  const on = playingUntil > now(scene);
  const { x } = at;
  const { t } = scene;
  g.fillStyle = '#b5534a';
  rounded(g, x - 20, GROUND - 34, 40, 34, 5);
  g.fillStyle = '#f2c14e';
  g.fillRect(x - 20, GROUND - 22, 40, 4);
  const a = on ? t / 150 : 0.6;
  g.strokeStyle = '#6b4f35';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(x + 20, GROUND - 20);
  g.lineTo(x + 28 + Math.cos(a) * 8, GROUND - 20 + Math.sin(a) * 8);
  g.stroke();
  if (on) {
    g.fillStyle = '#2a2230';
    g.font = '18px system-ui, sans-serif';
    g.textAlign = 'left';
    for (let i = 0; i < 3; i++) {
      const p = (t / 1400 + i / 3) % 1;
      g.globalAlpha = 1 - p;
      g.fillText(
        i % 2 ? '♪' : '♫',
        x - 10 + Math.sin(p * 6 + i) * 18,
        GROUND - 40 - p * 60,
      );
    }
    g.globalAlpha = 1;
  }
});

const FOOD_MACHINE = scenery(24, (g, entity, _scene, at) => {
  const { stock } = stateOf<{ readonly stock: number }>(entity);
  const { x } = at;
  g.fillStyle = '#4f6d8a';
  rounded(g, x - 22, GROUND - 96, 44, 96, 7);
  g.fillStyle = '#cfe3ef';
  rounded(g, x - 15, GROUND - 88, 30, 34, 4);
  for (let i = 0; i < 3; i++) {
    g.fillStyle = i < stock ? '#d7b77c' : 'rgba(0,0,0,.12)';
    oval(g, x - 8 + i * 8, GROUND - 70, 4, 3);
  }
  g.fillStyle = '#26323a';
  g.fillRect(x - 14, GROUND - 22, 28, 10);
  g.fillStyle = stock > 0 ? '#f2c14e' : '#7b7b7b';
  disc(g, x + 12, GROUND - 40, 6);
});

const CARROT = scenery(22, (g, entity) => {
  const { growth } = stateOf<{ readonly growth: number }>(entity);
  const { x } = entity;
  const h = 6 + growth * 18;
  g.fillStyle = '#5a3f2b';
  g.fillRect(x - 22, GROUND - 2, 44, 10);
  g.fillStyle = '#4e8a3a';
  for (let k = -1; k <= 1; k++)
    oval(g, x + k * 5, GROUND - h / 2, 3, h / 2, k * 0.3);
  // Ripe when it can be eaten.
  if (growth > 0.99) {
    g.fillStyle = '#e8792b';
    g.beginPath();
    g.moveTo(x - 6, GROUND - 1);
    g.lineTo(x + 6, GROUND - 1);
    g.lineTo(x, GROUND + 7);
    g.fill();
  }
});

const BERRY_SPOTS = [
  [-20, -26],
  [10, -40],
  [22, -20],
  [-4, -14],
] as const;

const BERRY_BUSH = scenery(42, (g, entity) => {
  const { berries } = stateOf<{ readonly berries: number }>(entity);
  const { x } = entity;
  g.fillStyle = '#3f6e35';
  disc(g, x - 18, GROUND - 22, 22);
  disc(g, x + 14, GROUND - 26, 26);
  disc(g, x, GROUND - 42, 22);
  g.fillStyle = '#7b3fa0';
  for (const [dx, dy] of BERRY_SPOTS.slice(0, berries)) {
    disc(g, x + dx, GROUND + dy, 5);
  }
});

const SHELTER = scenery(64, (g, entity, _scene, at) => {
  const { integrity } = stateOf<{ readonly integrity: number }>(entity);
  const { x } = at;
  const y = GROUND;
  g.fillStyle = '#8d8778';
  g.beginPath();
  g.arc(x, y, 62, Math.PI, 0);
  g.fill();
  g.fillStyle = '#a39d8c';
  for (let i = 0; i < 9; i++) {
    const a = Math.PI + ((i + 0.5) * Math.PI) / 9;
    disc(g, x + Math.cos(a) * 48, y + Math.sin(a) * 48, 9);
  }
  g.fillStyle = '#2b2620';
  g.beginPath();
  g.arc(x, y, 26, Math.PI, 0);
  g.fill();
  if (integrity < 0.7) {
    g.strokeStyle = '#3d3830';
    g.lineWidth = 2;
    const cracks = Math.round((1 - integrity) * 8);
    for (let i = 0; i < cracks; i++) {
      const a = Math.PI + 0.3 + i * 0.35;
      g.beginPath();
      g.moveTo(x + Math.cos(a) * 60, y + Math.sin(a) * 60);
      g.lineTo(x + Math.cos(a + 0.1) * 40, y + Math.sin(a + 0.1) * 42);
      g.stroke();
    }
  }
});

const TREE = scenery(80, (g, { x }) => {
  g.fillStyle = '#6b4f35';
  g.fillRect(x - 9, GROUND - 120, 18, 120);
  g.fillStyle = '#3f6e35';
  disc(g, x - 30, GROUND - 130, 38);
  disc(g, x + 28, GROUND - 138, 42);
  disc(g, x, GROUND - 170, 40);
});

const FLOWER_COLOURS = ['#f2c14e', '#e0567a', '#ffffff', '#b58ae0'] as const;

/** The flowers grow on the hill, which rises to its crest at their x. */
const FLOWERS: Sprite = {
  layer: 'ground',
  reach: 260,
  draw(g, { x }, scene) {
    g.fillStyle = shade(scene, '#7aa05c', '#263a28');
    g.beginPath();
    g.moveTo(x - 250, GROUND + 1);
    g.quadraticCurveTo(x, GROUND - 110, x + 190, GROUND - 40);
    g.lineTo(x + 190, GROUND + 1);
    g.fill();
    for (let i = 0; i < 14; i++) {
      const fx = x - 190 + i * 24;
      const fy = GROUND - 6 - Math.max(0, 70 - Math.abs(fx - x) * 0.45) * 0.9;
      g.fillStyle = FLOWER_COLOURS[i % FLOWER_COLOURS.length]!;
      disc(g, fx, fy, 3);
    }
  },
  hit: (_entity, _scene, at) =>
    hitBox(at.x, 2 * FLOWERS.reach, GROUND - 80, GROUND + 4),
};

/** Where mushrooms come up: nothing to see. */
const SHADE: Sprite = {
  layer: 'ground',
  reach: 0,
  draw() {},
  hit: () => null,
};

export const GARDEN = {
  river: RIVER,
  beehive: BEEHIVE,
  cactus: { ...CACTUS, hit: touch(56, 66, 4) },
  lever: { ...LEVER, hit: touch(44, 50, 6) },
  'word-board': { ...WORD_BOARD, hit: touch(84, 120, 0) },
  'food-machine': { ...FOOD_MACHINE, hit: touch(52, 100, 4) },
  'music-box': { ...MUSIC_BOX, hit: touch(60, 50, 4) },
  carrot: { ...CARROT, hit: touch(36, 35, 12) },
  'berry-bush': { ...BERRY_BUSH, hit: touch(84, 68, 4) },
  shelter: { ...SHELTER, hit: touch(124, 64, 5) },
  tree: { ...TREE, hit: touch(120, 210, 0) },
  flowers: FLOWERS,
  shade: SHADE,
} as const satisfies Readonly<Record<string, Sprite>>;
