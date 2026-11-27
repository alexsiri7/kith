import {
  mindOf,
  nameOf,
  serialiseWorld,
  step,
  validateWorld,
  type GameEvent,
  type World,
} from '@kith/engine';
import { describe, expect, it } from 'vitest';
import { newGarden } from './new-garden.js';
import { registry } from './registry.js';

const live = {
  registry,
  presence: { watching: true, cameraX: 0, handX: null },
  live: true,
} as const;

describe('a new garden', () => {
  const world = newGarden(42, 'Sam', ['Pip', 'Moss']);

  it('is a valid world that survives a save', () => {
    expect(validateWorld(JSON.parse(serialiseWorld(world)), registry)).toEqual(
      world,
    );
  });

  it('holds the player and two named eggs, the first selected', () => {
    expect(world.player.name).toBe('Sam');
    expect(world.selectedKith).toBe('kith-1');
    for (const [id, name] of [
      ['kith-1', 'Pip'],
      ['kith-2', 'Moss'],
    ] as const) {
      expect(nameOf(world.entities[id]!.state)).toBe(name);
      expect(mindOf(world, id).stage).toBe('egg');
    }
  });

  it('hatches both eggs within a real minute', () => {
    let next: World = world;
    const events: GameEvent[] = [];
    for (let ms = 0; ms < 60_000; ms += 200) {
      const result = step(next, 200 * next.clock.scale, [], live);
      next = result.world;
      events.push(...result.events);
    }
    expect(
      events.filter((e) => e.type === 'hatch').map((e) => e.actor),
    ).toEqual(['kith-1', 'kith-2']);
  });
});
