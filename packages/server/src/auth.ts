import { createHash, randomBytes } from 'node:crypto';
import fastifyCookie from '@fastify/cookie';
import * as Sentry from '@sentry/node';
import type { FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import type { GoogleIdentity, IdentityProvider } from './google.js';
import type { Session, SessionStore } from './sessions.js';
import type { UserStore } from './users.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** The signed-in user, or null when the request carries no valid session. */
    userId: string | null;
  }
  interface FastifyContextConfig {
    /** Answered without a session; every other route needs one. */
    public?: boolean;
  }
}

export interface AuthOptions {
  appOrigin: string;
  sessionSecret: string;
  /** Also accepted when verifying cookies, while rotating SESSION_SECRET. */
  previousSessionSecret?: string | undefined;
  google: IdentityProvider;
  users: UserStore;
  sessions: SessionStore;
}

// Browsers refuse a __Host- cookie unless it is Secure, Path=/ and has no
// Domain, so a sibling subdomain can neither plant nor shadow it.
export const sessionCookie = '__Host-kith_session';
// The name before the prefix, still read so existing sessions move over on
// their next request. Every such cookie is at most 90 days idle, so this can
// go 90 days after the rename ships.
const legacySessionCookie = 'kith_session';
export const sessionMaxAgeSeconds = 90 * 24 * 60 * 60;
/** How long a session lasts from sign-in; using it never extends this. */
export const sessionLifetimeSeconds = 365 * 24 * 60 * 60;
const oauthCookie = 'kith_oauth';
const oauthCookiePath = '/auth/google';
const oauthMaxAgeSeconds = 10 * 60;
const callbackPath = '/auth/google/callback';
const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);

const cookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  signed: true,
} as const;

function issueSession(
  reply: FastifyReply,
  sessionId: string,
  lifetimeEndsAt: number,
): void {
  const now = Date.now();
  const idleExpiresAt = Math.min(
    now + sessionMaxAgeSeconds * 1000,
    lifetimeEndsAt,
  );
  reply.setCookie(sessionCookie, `${sessionId}:${idleExpiresAt}`, {
    ...cookieOptions,
    path: '/',
    maxAge: Math.ceil((idleExpiresAt - now) / 1000),
  });
}

export function clearSessionCookie(reply: FastifyReply): FastifyReply {
  return reply.clearCookie(sessionCookie, { path: '/', secure: true });
}

/** Route options for a route answered without a session. */
export const publicRoute = { config: { public: true } };

/**
 * The player a route that needs a session is answering. Throws on a public
 * route, which may be answering a signed-out visitor.
 */
export function signedInUser(request: FastifyRequest): string {
  if (request.routeOptions.config.public === true || request.userId === null) {
    throw new Error(
      `${request.method} ${request.routeOptions.url} is public and has no signed-in user`,
    );
  }
  return request.userId;
}

function unsigned(request: FastifyRequest, name: string): string | null {
  const raw = request.cookies[name];
  if (raw === undefined) return null;
  const { valid, value } = request.unsignCookie(raw);
  return valid ? value : null;
}

function sessionValue(request: FastifyRequest): string | null {
  return (
    unsigned(request, sessionCookie) ?? unsigned(request, legacySessionCookie)
  );
}

// The idle expiry is inside the signed value because a client can keep
// sending a cookie past its Max-Age.
async function currentSession(
  request: FastifyRequest,
  sessions: SessionStore,
): Promise<(Session & { id: string }) | null> {
  const [id, idleExpiresAt] = sessionValue(request)?.split(':') ?? [];
  if (id === undefined || !(Number(idleExpiresAt) > Date.now())) return null;
  const session = await sessions.find(id);
  if (session === null || !(session.expiresAt > Date.now())) return null;
  return { id, ...session };
}

// SameSite=Lax already keeps the session cookie off cross-site POSTs; this
// also refuses them from browsers or proxies that ignore SameSite.
function isSameOrigin(request: FastifyRequest, appOrigin: string): boolean {
  const origin = request.headers.origin;
  if (origin !== undefined) return origin === appOrigin;
  return request.headers['sec-fetch-site'] === 'same-origin';
}

function pkceChallenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

/**
 * Google sign-in and the session cookie it issues. Every request learns its
 * `userId`, and a valid session is renewed for another 90 days on each use,
 * never past a year from sign-in. Signing out ends the session on the server.
 * Every route answers 401 without a session unless its config marks it
 * `public`, and 403 to a state-changing request from another origin; handlers
 * read the player with `signedInUser`.
 */
export const auth = fp<AuthOptions>(async (app, options) => {
  const redirectUri = `${options.appOrigin}${callbackPath}`;
  // Signs with the first secret and verifies with either; onRequest's renewal
  // then re-signs every cookie it accepts with SESSION_SECRET.
  await app.register(fastifyCookie, {
    secret:
      options.previousSessionSecret === undefined
        ? options.sessionSecret
        : [options.sessionSecret, options.previousSessionSecret],
  });
  app.decorateRequest('userId', null);

  app.addHook('onRequest', async (request, reply) => {
    const session = await currentSession(request, options.sessions);
    request.userId = session?.userId ?? null;
    if (session !== null) issueSession(reply, session.id, session.expiresAt);
    if (request.cookies[legacySessionCookie] !== undefined) {
      reply.clearCookie(legacySessionCookie, { path: '/' });
    }

    // Opt-out rather than opt-in, so a new route is never public by accident.
    // Unknown URLs skip the gate and still answer 404.
    if (request.is404 || request.routeOptions.config.public === true) return;
    if (request.userId === null) {
      return reply.code(401).send({ error: 'Sign in first' });
    }
    if (
      !safeMethods.has(request.method) &&
      !isSameOrigin(request, options.appOrigin)
    ) {
      return reply.code(403).send({ error: 'Cross-origin request refused' });
    }
  });

  app.get('/auth/google', publicRoute, async (_request, reply) => {
    const state = randomBytes(16).toString('base64url');
    const codeVerifier = randomBytes(32).toString('base64url');
    reply.setCookie(oauthCookie, `${state}:${codeVerifier}`, {
      ...cookieOptions,
      path: oauthCookiePath,
      maxAge: oauthMaxAgeSeconds,
    });
    return reply.redirect(
      options.google.authorizationUrl({
        redirectUri,
        state,
        codeChallenge: pkceChallenge(codeVerifier),
      }),
    );
  });

  app.get<{ Querystring: { code?: string; state?: string } }>(
    callbackPath,
    {
      ...publicRoute,
      schema: {
        querystring: {
          type: 'object',
          properties: { code: { type: 'string' }, state: { type: 'string' } },
        },
      },
    },
    async (request, reply) => {
      const [state, codeVerifier] =
        unsigned(request, oauthCookie)?.split(':') ?? [];
      reply.clearCookie(oauthCookie, { path: oauthCookiePath });
      const { code } = request.query;
      // Covers a refused consent screen too: Google then sends no code.
      if (
        code === undefined ||
        state === undefined ||
        codeVerifier === undefined ||
        request.query.state !== state
      ) {
        request.log.warn('Google sign-in callback without a matching state');
        return reply.redirect('/', 303);
      }
      let identity: GoogleIdentity;
      try {
        identity = await options.google.identify({
          code,
          redirectUri,
          codeVerifier,
        });
      } catch (err) {
        request.log.warn({ err }, 'Google sign-in failed');
        return reply.redirect('/', 303);
      }
      const lifetimeEndsAt = Date.now() + sessionLifetimeSeconds * 1000;
      let sessionId: string;
      try {
        const userId = await options.users.signIn(identity);
        sessionId = await options.sessions.start(userId, lifetimeEndsAt);
      } catch (err) {
        request.log.error({ err }, 'Failed to sign the user in');
        // Answered by hand, so Fastify's Sentry integration never sees it.
        Sentry.captureException(err);
        return reply.code(500).send({ error: 'Internal Server Error' });
      }
      issueSession(reply, sessionId, lifetimeEndsAt);
      return reply.redirect('/', 303);
    },
  );

  await app.register(async (signOut) => {
    // The game signs out with an HTML form, whose empty body Fastify would
    // otherwise refuse as an unsupported media type.
    signOut.addContentTypeParser(
      'application/x-www-form-urlencoded',
      (_request, _payload, done) => done(null),
    );
    signOut.post('/auth/sign-out', publicRoute, async (request, reply) => {
      if (!isSameOrigin(request, options.appOrigin)) {
        return reply.code(403).send({ error: 'Cross-origin request refused' });
      }
      const [sessionId] = sessionValue(request)?.split(':') ?? [];
      if (sessionId !== undefined) await options.sessions.end(sessionId);
      clearSessionCookie(reply);
      return reply.redirect('/', 303);
    });
  });
});
