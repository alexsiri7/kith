import type { Paint } from './paint.js';

const show = (value: unknown): string =>
  typeof value === 'number'
    ? String(Math.round(value * 100) / 100)
    : Array.isArray(value)
      ? `[${value.map(show).join(', ')}]`
      : String(value);

/** A canvas stand-in for tests that writes down every call and setting. */
export class RecordingPaint implements Paint {
  readonly log: string[] = [];
  private readonly settings = {
    fillStyle: '#000' as Paint['fillStyle'],
    strokeStyle: '#000' as Paint['strokeStyle'],
    lineWidth: 1,
    globalAlpha: 1,
    font: '10px sans-serif',
    textAlign: 'start' as Paint['textAlign'],
    lineDashOffset: 0,
  };

  private set<K extends keyof RecordingPaint['settings']>(
    key: K,
    value: RecordingPaint['settings'][K],
  ): void {
    this.settings[key] = value;
    this.log.push(`${key} = ${show(value)}`);
  }

  private call(name: string, args: readonly unknown[]): void {
    this.log.push(`${name}(${args.map(show).join(', ')})`);
  }

  get fillStyle() {
    return this.settings.fillStyle;
  }
  set fillStyle(value) {
    this.set('fillStyle', value);
  }
  get strokeStyle() {
    return this.settings.strokeStyle;
  }
  set strokeStyle(value) {
    this.set('strokeStyle', value);
  }
  get lineWidth() {
    return this.settings.lineWidth;
  }
  set lineWidth(value) {
    this.set('lineWidth', value);
  }
  get globalAlpha() {
    return this.settings.globalAlpha;
  }
  set globalAlpha(value) {
    this.set('globalAlpha', value);
  }
  get font() {
    return this.settings.font;
  }
  set font(value) {
    this.set('font', value);
  }
  get textAlign() {
    return this.settings.textAlign;
  }
  set textAlign(value) {
    this.set('textAlign', value);
  }
  get lineDashOffset() {
    return this.settings.lineDashOffset;
  }
  set lineDashOffset(value) {
    this.set('lineDashOffset', value);
  }

  setLineDash = (...args: unknown[]) => this.call('setLineDash', args);
  save = (...args: unknown[]) => this.call('save', args);
  restore = (...args: unknown[]) => this.call('restore', args);
  setTransform = (...args: unknown[]) => this.call('setTransform', args);
  translate = (...args: unknown[]) => this.call('translate', args);
  rotate = (...args: unknown[]) => this.call('rotate', args);
  scale = (...args: unknown[]) => this.call('scale', args);
  beginPath = (...args: unknown[]) => this.call('beginPath', args);
  moveTo = (...args: unknown[]) => this.call('moveTo', args);
  lineTo = (...args: unknown[]) => this.call('lineTo', args);
  quadraticCurveTo = (...args: unknown[]) =>
    this.call('quadraticCurveTo', args);
  arc = (...args: unknown[]) => this.call('arc', args);
  ellipse = (...args: unknown[]) => this.call('ellipse', args);
  roundRect = (...args: unknown[]) => this.call('roundRect', args);
  fill = (...args: unknown[]) => this.call('fill', args);
  stroke = (...args: unknown[]) => this.call('stroke', args);
  fillRect = (...args: unknown[]) => this.call('fillRect', args);
  strokeRect = (...args: unknown[]) => this.call('strokeRect', args);
  fillText = (...args: unknown[]) => this.call('fillText', args);

  /** Text is 8 px a character. */
  measureText(text: string): TextMetrics {
    return {
      width: text.length * 8,
      actualBoundingBoxAscent: 0,
      actualBoundingBoxDescent: 0,
      actualBoundingBoxLeft: 0,
      actualBoundingBoxRight: 0,
      alphabeticBaseline: 0,
      emHeightAscent: 0,
      emHeightDescent: 0,
      fontBoundingBoxAscent: 0,
      fontBoundingBoxDescent: 0,
      hangingBaseline: 0,
      ideographicBaseline: 0,
    };
  }
}
