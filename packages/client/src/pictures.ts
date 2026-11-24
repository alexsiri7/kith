import type { MEANINGS } from '@kith/content';

/** The picture for each meaning: on the word board and in thought bubbles. */
export const PICTURES: Readonly<Record<(typeof MEANINGS)[number], string>> = {
  bees: '🐝',
  honey: '🍯',
  cactus: '🌵',
  squirrel: '🐿️',
  butterfly: '🦋',
  mushroom: '🍄',
  tree: '🌳',
  no: '🚫',
  sky: '☁️',
  sun: '☀️',
  moon: '🌙',
  star: '⭐',
  cloud: '☁️',
  rain: '🌧️',
  flower: '🌸',
  friend: '💞',
  you: '✋',
  self: '🪞',
  food: '🥕',
  ball: '⚽',
  shelter: '🏠',
  robot: '🤖',
  water: '🌊',
  music: '🎵',
  machine: '🍪',
  doll: '🧸',
  toy: '🪀',
  eat: '😋',
  play: '🎈',
  sleep: '💤',
  come: '👋',
  stop: '✋',
  hungry: '🍽️',
  cold: '❄️',
  tired: '🥱',
  bored: '😐',
  lonely: '🥺',
  scared: '😨',
  hurt: '🤕',
  happy: '😊',
  good: '👍',
  bad: '👎',
  love: '♥',
};

export function pictureOf(meaning: string): string | undefined {
  return Object.hasOwn(PICTURES, meaning)
    ? PICTURES[meaning as keyof typeof PICTURES]
    : undefined;
}
