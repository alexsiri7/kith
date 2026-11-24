import { describe, expect, it } from 'vitest';
import { createWorld, spendCoins } from './world.js';

describe('spendCoins', () => {
  const empty = createWorld(1);
  const world = { ...empty, player: { ...empty.player, coins: 10 } };

  it('takes coins from the wallet', () => {
    expect(spendCoins(world, 10)?.player.coins).toBe(0);
  });

  it('spends nothing the wallet does not hold', () => {
    expect(spendCoins(world, 11)).toBeNull();
    expect(world.player.coins).toBe(10);
  });
});
