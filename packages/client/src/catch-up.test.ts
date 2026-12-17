import { registry } from '@kith/content';
import { GARDEN_TIME_SCALE } from '@kith/engine';
import { describe, expect, it } from 'vitest';
import { catchUpOnOpen } from './catch-up.js';
import { fixture } from './fixture-worlds.js';

const WORLD = fixture();
const NOW = 1_700_000_000_000;
const DAY_MS = 24 * 60 * 60_000;

describe('catchUpOnOpen', () => {
  it('has nothing to catch up for a save from before lastSeenMs existed', () => {
    expect(catchUpOnOpen(WORLD, registry, undefined, NOW)).toBeNull();
  });

  it('has nothing to catch up when no time has passed', () => {
    expect(catchUpOnOpen(WORLD, registry, NOW, NOW)).toBeNull();
  });

  it('has nothing to catch up when the clock runs backward', () => {
    expect(catchUpOnOpen(WORLD, registry, NOW, NOW - 1_000)).toBeNull();
  });

  it('simulates a short gap without surfacing the homecoming overlay', () => {
    const caught = catchUpOnOpen(WORLD, registry, NOW, NOW + 60_000);
    expect(caught).not.toBeNull();
    expect(caught!.homecoming).toBe(false);
    expect(caught!.world.clock.simTime - WORLD.clock.simTime).toBe(
      60_000 * GARDEN_TIME_SCALE,
    );
    expect(caught!.since).toBe(WORLD.clock.simTime);
  });

  it('simulates N days away and shows the homecoming overlay', () => {
    const days = 3;
    const caught = catchUpOnOpen(WORLD, registry, NOW, NOW + days * DAY_MS);
    expect(caught).not.toBeNull();
    expect(caught!.homecoming).toBe(true);
    expect(caught!.world.clock.simTime - WORLD.clock.simTime).toBe(
      days * DAY_MS * GARDEN_TIME_SCALE,
    );
  });
});
