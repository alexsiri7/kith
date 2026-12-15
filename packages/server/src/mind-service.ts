import {
  mostACallUses,
  type MindCall,
  type PricedModel,
} from './mind-pricing.js';
import type { MindLimits, MindUsage } from './mind-usage.js';

export interface Thought {
  /** Claude's reply, which the prompt asked to be JSON. */
  text: string;
  call: MindCall;
}

export interface Mind {
  /** The model every call asks. */
  model: PricedModel;
  /** Rejects when Claude does not answer. */
  think(prompt: string): Promise<Thought>;
}

export interface MindOptions {
  mind: Mind;
  usage: MindUsage;
  limits: MindLimits;
}

/**
 * The JSON object in a reply, or undefined when there is none. Tolerates the
 * prose or code fence a model sometimes wraps it in.
 */
export function parseReply(text: string): Record<string, unknown> | undefined {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end < start) return undefined;
  try {
    const value: unknown = JSON.parse(text.slice(start, end + 1));
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

export type MindAnswer =
  | { kind: 'overLimit' }
  | { kind: 'failed'; err: unknown }
  | { kind: 'badReply'; call: MindCall }
  | { kind: 'ok'; json: Record<string, unknown>; call: MindCall };

/**
 * Asks Claude for the player within the limits: the most the call could cost
 * is reserved first, released when Claude does not answer, and otherwise
 * settled with what the call used, whether or not its reply holds JSON.
 */
export async function askMind(
  { mind, usage, limits }: MindOptions,
  ownerId: string,
  prompt: string,
): Promise<MindAnswer> {
  const reservation = await usage.reserve(
    ownerId,
    limits,
    mostACallUses(prompt, mind.model),
  );
  if (reservation === undefined) return { kind: 'overLimit' };
  let thought: Thought;
  try {
    thought = await mind.think(prompt);
  } catch (err) {
    await usage.release(reservation);
    return { kind: 'failed', err };
  }
  await usage.settle(reservation, thought.call);
  const json = parseReply(thought.text);
  return json === undefined
    ? { kind: 'badReply', call: thought.call }
    : { kind: 'ok', json, call: thought.call };
}
