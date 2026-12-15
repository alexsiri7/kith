import {
  listPrice,
  maxReplyTokens,
  system,
  type PricedModel,
} from './mind-pricing.js';
import type { Mind } from './mind-service.js';

export const requestyChatUrl = 'https://router.requesty.ai/v1/chat/completions';
const requestyTimeoutMs = 30_000;

function field(value: unknown, name: PropertyKey): unknown {
  return typeof value === 'object' && value !== null
    ? Reflect.get(value, name)
    : undefined;
}

function tokenCount(usage: unknown, name: string): number {
  const count = field(usage, name);
  if (!Number.isSafeInteger(count)) {
    throw new Error(`Requesty reply has no usage.${name}`);
  }
  return count as number;
}

/** Requesty's own cost of the call, when it reports one in US dollars. */
function reportedCostMicrodollars(usage: unknown): number | undefined {
  const cost = field(usage, 'cost');
  return typeof cost === 'number' && Number.isFinite(cost) && cost >= 0
    ? Math.round(cost * 1_000_000)
    : undefined;
}

function replyText(choices: unknown): string {
  const content = field(field(field(choices, 0), 'message'), 'content');
  if (typeof content !== 'string') {
    throw new Error('Requesty reply has no message content');
  }
  return content;
}

/** Claude through Requesty's OpenAI-compatible router, paid for by `apiKey`. */
export function requestyMind(options: {
  apiKey: string;
  model: PricedModel;
  fetch?: typeof fetch;
}): Mind {
  const { apiKey, model } = options;
  const send = options.fetch ?? fetch;
  return {
    model,
    async think(prompt) {
      const res = await send(requestyChatUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          max_tokens: maxReplyTokens,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: prompt },
          ],
        }),
        signal: AbortSignal.timeout(requestyTimeoutMs),
      });
      if (!res.ok) throw new Error(`Requesty answered ${res.status}`);
      const body = (await res.json()) as Record<string, unknown>;
      const inputTokens = tokenCount(body.usage, 'prompt_tokens');
      const outputTokens = tokenCount(body.usage, 'completion_tokens');
      return {
        text: replyText(body.choices),
        call: {
          model,
          inputTokens,
          outputTokens,
          costMicrodollars:
            reportedCostMicrodollars(body.usage) ??
            listPrice(model, inputTokens, outputTokens),
        },
      };
    },
  };
}
