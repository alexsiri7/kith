import { describe, expect, it } from 'vitest';
import { defaultModel, type MindCall } from './mind-pricing.js';
import { askMind, type Mind, type Thought } from './mind-service.js';
import type { MindLimits, MindUsage } from './mind-usage.js';

const limits: MindLimits = { dailyCalls: 300, monthlySpendUsd: 20 };
const prompt = 'You are the mind of Pip. Respond with JSON only: {"say":"..."}';
const call: MindCall = {
  model: defaultModel,
  inputTokens: 120,
  outputTokens: 30,
  costMicrodollars: 270,
};

/** Holds one reservation at a time, and remembers what became of it. */
class OneReservation implements MindUsage {
  held: { ownerId: string; call: MindCall } | undefined;
  settled: MindCall | undefined;
  released = false;

  constructor(private readonly within = true) {}

  async mayThink(): Promise<boolean> {
    return this.within;
  }

  async reserve(
    ownerId: string,
    _limits: MindLimits,
    held: MindCall,
  ): Promise<string | undefined> {
    if (!this.within) return undefined;
    this.held = { ownerId, call: held };
    return 'r1';
  }

  async settle(reservation: string, call: MindCall): Promise<void> {
    expect(reservation).toBe('r1');
    this.settled = call;
  }

  async release(reservation: string): Promise<void> {
    expect(reservation).toBe('r1');
    this.released = true;
  }
}

function mindThat(think: (prompt: string) => Promise<Thought>) {
  const asked: string[] = [];
  const mind: Mind = {
    model: defaultModel,
    think: (prompt) => {
      asked.push(prompt);
      return think(prompt);
    },
  };
  return { mind, asked };
}

describe('askMind', () => {
  it('holds the most the call could cost, then settles it with what Claude used', async () => {
    const usage = new OneReservation();
    const { mind, asked } = mindThat(async () => {
      expect(usage.held).toMatchObject({
        ownerId: 'pip',
        call: { model: defaultModel, outputTokens: 1024 },
      });
      expect(usage.held!.call.costMicrodollars).toBeGreaterThan(
        call.costMicrodollars,
      );
      return { text: '{"say":"hi!"}', call };
    });

    expect(await askMind({ mind, usage, limits }, 'pip', prompt)).toEqual({
      kind: 'ok',
      json: { say: 'hi!' },
      call,
    });
    expect(asked).toEqual([prompt]);
    expect(usage.settled).toEqual(call);
    expect(usage.released).toBe(false);
  });

  it('never asks Claude past a limit', async () => {
    const usage = new OneReservation(false);
    const { mind, asked } = mindThat(async () => ({ text: '{}', call }));

    expect(await askMind({ mind, usage, limits }, 'pip', prompt)).toEqual({
      kind: 'overLimit',
    });
    expect(asked).toEqual([]);
  });

  it('releases the reservation when Claude fails', async () => {
    const usage = new OneReservation();
    const err = new Error('Requesty answered 529');
    const { mind } = mindThat(() => Promise.reject(err));

    expect(await askMind({ mind, usage, limits }, 'pip', prompt)).toEqual({
      kind: 'failed',
      err,
    });
    expect(usage.released).toBe(true);
    expect(usage.settled).toBeUndefined();
  });

  it('settles the call when Claude replies without JSON', async () => {
    const usage = new OneReservation();
    const { mind } = mindThat(async () => ({
      text: 'I would rather not.',
      call,
    }));

    expect(await askMind({ mind, usage, limits }, 'pip', prompt)).toEqual({
      kind: 'badReply',
      call,
    });
    expect(usage.settled).toEqual(call);
    expect(usage.released).toBe(false);
  });
});
