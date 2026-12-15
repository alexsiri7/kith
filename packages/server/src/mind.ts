import type { FastifyReply } from 'fastify';
import fp from 'fastify-plugin';
import { signedInUser } from './auth.js';
import { askMind, type MindOptions } from './mind-service.js';

/** The game only ever asks for `quick`, which claude.ai's `sample` also offers. */
export type ModelTier = 'quick';

function isModelTier(tier: unknown): tier is ModelTier {
  return tier === 'quick';
}

/** Long enough for any prompt the game builds, with room to spare. */
export const maxPromptLength = 32_000;

interface MindRequest {
  prompt: string;
  modelTier: ModelTier;
}

function isMindRequest(body: unknown): body is MindRequest {
  if (typeof body !== 'object' || body === null) return false;
  const { prompt, modelTier } = body as Record<string, unknown>;
  return (
    typeof prompt === 'string' &&
    prompt.length > 0 &&
    prompt.length <= maxPromptLength &&
    isModelTier(modelTier)
  );
}

// The code claude.ai's `sample` rejects with when it is not allowed; the game
// answers it by thinking without Claude until it is reloaded.
function notGranted(reply: FastifyReply, status: number, error: string) {
  return reply.code(status).send({ error, code: 'not_granted' });
}

/**
 * `GET /api/mind` says whether the player's Kith may think with Claude now;
 * `POST /api/mind` takes `{ prompt, modelTier }`, asks Claude and answers the
 * JSON object it replied with. Each player has a daily call limit and all of
 * them share a monthly spend cap; a call past either, or one Claude fails,
 * answers `not_granted`. Calls are logged and recorded without their text.
 */
export const mindApi = fp<MindOptions>(async (app, options) => {
  const { usage, limits } = options;
  app.get('/api/mind', async (request) => ({
    available: await usage.mayThink(signedInUser(request), limits),
  }));

  app.post('/api/mind', async (request, reply) => {
    if (!isMindRequest(request.body)) {
      return reply.code(400).send({
        error: `Expected { prompt, modelTier: "quick" } with a prompt of at most ${maxPromptLength} characters`,
      });
    }
    const ownerId = signedInUser(request);
    const answer = await askMind(options, ownerId, request.body.prompt);
    switch (answer.kind) {
      case 'overLimit':
        return notGranted(
          reply,
          429,
          'The mind has done enough thinking for now',
        );
      case 'failed':
        request.log.warn({ err: answer.err, ownerId }, 'Claude did not answer');
        return notGranted(reply, 502, 'Claude did not answer');
      case 'badReply':
        request.log.info({ ownerId, ...answer.call }, 'mind call');
        request.log.warn({ ownerId }, 'Claude replied without JSON');
        return reply
          .code(502)
          .send({ error: 'Claude replied without JSON', code: 'bad_reply' });
      case 'ok':
        request.log.info({ ownerId, ...answer.call }, 'mind call');
        return answer.json;
    }
  });
});
