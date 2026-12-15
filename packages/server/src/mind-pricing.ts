// List prices in millionths of a dollar per token, by Requesty `provider/model`.
// Calls are held at them, and settled at them when Requesty reports no cost of
// its own, so the mind may only ask a model priced here.
const listPrices = {
  'anthropic/claude-haiku-4-5-20251001': { input: 1, output: 5 },
} as const;

export type PricedModel = keyof typeof listPrices;

/** Claude Haiku 4.5. */
export const defaultModel: PricedModel = 'anthropic/claude-haiku-4-5-20251001';

export function isPricedModel(model: string): model is PricedModel {
  return Object.hasOwn(listPrices, model);
}

export function listPrice(
  model: PricedModel,
  inputTokens: number,
  outputTokens: number,
): number {
  const price = listPrices[model];
  return inputTokens * price.input + outputTokens * price.output;
}

/** What one call to Claude used, as `mind_calls` records it. */
export interface MindCall {
  model: string;
  inputTokens: number;
  outputTokens: number;
  costMicrodollars: number;
}

/** The system message every call sends ahead of its prompt. */
export const system =
  'Reply with only the JSON the prompt asks for: no prose and no code fences.';
/** Where every call stops Claude's reply. */
export const maxReplyTokens = 1024;
const framingTokens = 32;

/**
 * The most a call can use: every token of a prompt is at least one byte of it,
 * plus a few to frame the message, and the reply stops at `maxReplyTokens`.
 */
export function mostACallUses(prompt: string, model: PricedModel): MindCall {
  const inputTokens =
    Buffer.byteLength(system) + Buffer.byteLength(prompt) + framingTokens;
  return {
    model,
    inputTokens,
    outputTokens: maxReplyTokens,
    costMicrodollars: listPrice(model, inputTokens, maxReplyTokens),
  };
}
