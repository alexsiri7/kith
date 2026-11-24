import type { Weather } from '@kith/engine';
import { disc, FULL_TURN, mix, type Paint } from './paint.js';
import { GROUND, VIEW_H, VIEW_W } from './view.js';

/** The sky's colour through the day, by hour. */
const SKY: readonly (readonly [number, string])[] = [
  [0, '#141b33'],
  [5, '#1f2a4a'],
  [7, '#e8b08a'],
  [9, '#a9cfe0'],
  [17, '#b4d6e2'],
  [19.5, '#e39b7b'],
  [21.5, '#2a2f55'],
  [24, '#141b33'],
];

export function skyColour(weather: Weather): string {
  const h = weather.hour;
  let i = 0;
  while (i < SKY.length - 2 && SKY[i + 1]![0] <= h) i++;
  const [h0, c0] = SKY[i]!;
  const [h1, c1] = SKY[i + 1]!;
  const colour = mix(c0, c1, (h - h0) / (h1 - h0));
  if (weather.storm) return mix(colour, '#4a525e', 0.65);
  if (weather.rain) return mix(colour, '#8a95a0', 0.4);
  return colour;
}

/** 0 by day, 1 at night, with dusk and dawn between. */
export function darkness(weather: Weather): number {
  const { hour } = weather;
  if (weather.night) return 1;
  if (hour < 7.5) return 7.5 - hour;
  if (hour > 20) return (hour - 20) / 1.5;
  return 0;
}

export interface SkyBodyAt {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

/** The sun by day and the moon by night, on their arc across the view; none in the rain. */
export function skyOrb(
  weather: Weather,
): (SkyBodyAt & { readonly body: 'sun' | 'moon' }) | null {
  if (weather.rain) return null;
  const arc = weather.night
    ? ((weather.hour + 2.5) % 24) / 9
    : (weather.hour - 6.5) / 15;
  return {
    body: weather.night ? 'moon' : 'sun',
    x: 60 + arc * (VIEW_W - 120),
    y: 170 - Math.sin(arc * Math.PI) * 130,
    r: 26,
  };
}

/** The clouds drifting across the view at real time `t`, in view coordinates. */
export function clouds(t: number, cameraX: number): SkyBodyAt[] {
  const span = VIEW_W + 240;
  return [0, 1, 2, 3].map((i) => {
    const x =
      ((((i * 260 + t / 500 - cameraX * 0.15) % span) + span) % span) - 120;
    return { x: x + 20, y: 55 + i * 28 - 2, r: 38 };
  });
}

/** The sky, its sun or moon, stars and clouds, and the hills behind the garden. */
export function drawSky(
  g: Paint,
  weather: Weather,
  dark: number,
  t: number,
  cameraX: number,
): void {
  const sky = skyColour(weather);
  g.fillStyle = sky;
  g.fillRect(0, 0, VIEW_W, VIEW_H);
  if (weather.night && !weather.rain) {
    g.fillStyle = '#fff';
    for (let i = 0; i < 40; i++) {
      g.globalAlpha = 0.3 + 0.5 * Math.abs(Math.sin(t / 900 + i));
      g.fillRect((i * 97) % VIEW_W, (i * 53) % 200, 2, 2);
    }
    g.globalAlpha = 1;
  }
  const orb = skyOrb(weather);
  if (orb !== null) {
    const moon = orb.body === 'moon';
    g.fillStyle = moon ? '#f1ecd6' : '#f7d77a';
    disc(g, orb.x, orb.y, moon ? 16 : 22);
    if (moon) {
      // A crescent: the sky takes a bite out of the moon.
      g.fillStyle = sky;
      disc(g, orb.x + 7, orb.y - 4, 13);
    }
  }
  g.fillStyle = weather.rain
    ? 'rgba(120,128,138,.9)'
    : weather.night
      ? 'rgba(90,100,125,.55)'
      : 'rgba(255,255,255,.85)';
  for (const cloud of clouds(t, cameraX)) {
    const cx = cloud.x - 20;
    const cy = cloud.y + 2;
    g.beginPath();
    puff(g, cx, cy, 18);
    puff(g, cx + 20, cy - 8, 22);
    puff(g, cx + 42, cy, 16);
    g.fill();
  }
  hills(
    g,
    mix('#9fb59a', '#34443f', Math.min(1, dark)),
    cameraX * 0.35,
    290,
    (x) => 250 - 40 * Math.sin(x / 210) - 20 * Math.sin(x / 83),
  );
  hills(
    g,
    mix('#7f9c7a', '#2c3b3a', Math.min(1, dark)),
    cameraX * 0.6,
    300,
    (x) => 285 - 30 * Math.sin(x / 130) - 15 * Math.sin(x / 47),
  );
}

/** A circle of its own in the current path, unjoined to the last one. */
export function puff(g: Paint, x: number, y: number, r: number): void {
  g.moveTo(x + r, y);
  g.arc(x, y, r, 0, FULL_TURN);
}

function hills(
  g: Paint,
  colour: string,
  offset: number,
  start: number,
  height: (x: number) => number,
): void {
  g.fillStyle = colour;
  g.beginPath();
  g.moveTo(0, start);
  for (let x = 0; x <= VIEW_W; x += 30) g.lineTo(x, height(x + offset));
  g.lineTo(VIEW_W, VIEW_H);
  g.lineTo(0, VIEW_H);
  g.fill();
}

/**
 * The ground under the view, snowy below freezing, with grass tufts
 * everywhere but over `gaps` (such as the river). World coordinates.
 */
export function drawGround(
  g: Paint,
  weather: Weather,
  dark: number,
  cameraX: number,
  gaps: readonly (readonly [number, number])[],
): void {
  const d = Math.min(1, dark);
  const snowy = weather.temp < 0;
  g.fillStyle = snowy
    ? mix('#e9eef0', '#8a96a0', d)
    : mix('#6f9150', '#28392a', d);
  g.fillRect(cameraX - 5, GROUND, VIEW_W + 10, VIEW_H - GROUND);
  g.fillStyle = snowy ? '#cfd8dc' : mix('#587a3c', '#1f2e22', d);
  const inGap = (x: number) => gaps.some(([a, b]) => x >= a && x <= b);
  for (
    let x = Math.floor(cameraX / 23) * 23 + 8;
    x < cameraX + VIEW_W;
    x += 23
  ) {
    if (inGap(x) || inGap(x + 8)) continue;
    g.beginPath();
    g.moveTo(x, GROUND);
    g.lineTo(x + 4, GROUND - 7 - (x % 5));
    g.lineTo(x + 8, GROUND);
    g.fill();
  }
}

/** A raindrop or snowflake, in view coordinates. */
export interface Drop {
  x: number;
  y: number;
  readonly speed: number;
}

export function drawPrecipitation(
  g: Paint,
  weather: Weather,
  drops: readonly Drop[],
): void {
  if (!weather.rain) return;
  if (weather.snow) {
    g.fillStyle = 'rgba(255,255,255,.9)';
    for (const p of drops) disc(g, p.x, p.y, 2);
    return;
  }
  g.strokeStyle = 'rgba(210,225,240,.55)';
  g.lineWidth = 1.2;
  for (const p of drops) {
    g.beginPath();
    g.moveTo(p.x, p.y);
    g.lineTo(p.x - 3, p.y + 12);
    g.stroke();
  }
}

/** The lightning flash, then the night's dimming, over the whole view. */
export function drawLight(g: Paint, flash: number, dark: number): void {
  if (flash > 0) {
    g.fillStyle = `rgba(255,255,240,${flash})`;
    g.fillRect(0, 0, VIEW_W, VIEW_H);
  }
  if (dark > 0.2) {
    g.fillStyle = `rgba(10,14,35,${Math.min(0.35, dark * 0.3)})`;
    g.fillRect(0, 0, VIEW_W, VIEW_H);
  }
}
