/** The part of the 2D canvas API the renderer draws with. */
export type Paint = Pick<
  CanvasRenderingContext2D,
  | 'fillStyle'
  | 'strokeStyle'
  | 'lineWidth'
  | 'globalAlpha'
  | 'font'
  | 'textAlign'
  | 'lineDashOffset'
  | 'setLineDash'
  | 'save'
  | 'restore'
  | 'setTransform'
  | 'translate'
  | 'rotate'
  | 'scale'
  | 'beginPath'
  | 'moveTo'
  | 'lineTo'
  | 'quadraticCurveTo'
  | 'arc'
  | 'ellipse'
  | 'roundRect'
  | 'fill'
  | 'stroke'
  | 'fillRect'
  | 'strokeRect'
  | 'fillText'
  | 'measureText'
>;

export const FULL_TURN = Math.PI * 2;

/** `#rrggbb` part way from `from` to `to`. */
export function mix(from: string, to: string, t: number): string {
  const a = channels(from);
  const b = channels(to);
  return `#${a
    .map((v, i) =>
      Math.round(v + (b[i]! - v) * t)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

function channels(hex: string): number[] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

/** A stable number in [0, 1) for `id`, for looks the world does not store. */
export function idHash(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  }
  return (h >>> 0) / 4294967296;
}

export function disc(g: Paint, x: number, y: number, r: number): void {
  g.beginPath();
  g.arc(x, y, r, 0, FULL_TURN);
  g.fill();
}

export function oval(
  g: Paint,
  x: number,
  y: number,
  rx: number,
  ry: number,
  rotation = 0,
): void {
  g.beginPath();
  g.ellipse(x, y, rx, ry, rotation, 0, FULL_TURN);
  g.fill();
}

export function rounded(
  g: Paint,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
}
