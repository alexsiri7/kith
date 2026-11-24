import { drawCase, GALLERY } from './gallery.js';
import { GROUND } from './view.js';

const TILE_H = 220;
/** How far below the tile's top the ground line is drawn. */
const TILE_GROUND = 180;

const gallery = document.querySelector('#gallery')!;
const tiles = GALLERY.map((shown) => {
  const figure = document.createElement('figure');
  const canvas = document.createElement('canvas');
  canvas.width = 240;
  canvas.height = TILE_H;
  const caption = document.createElement('figcaption');
  caption.textContent = `${shown.type}: ${shown.label}`;
  figure.append(canvas, caption);
  gallery.append(figure);
  return { shown, g: canvas.getContext('2d')! };
});

function frame(t: number): void {
  for (const { shown, g } of tiles) {
    const { x } = shown.world.entities[shown.entity]!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, g.canvas.width, g.canvas.height);
    g.fillStyle = '#6f9150';
    g.fillRect(0, TILE_GROUND, g.canvas.width, TILE_H - TILE_GROUND);
    g.translate(g.canvas.width / 2 - x, TILE_GROUND - GROUND);
    drawCase(g, shown, t);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
