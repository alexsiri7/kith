# Kith

A pnpm-workspace TypeScript monorepo.

## Layout

| Path                  | What lives there                                                                                                                                                                              |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/engine`     | The pure, deterministic simulation. No DOM, no Node APIs, no network, no real clock or ambient randomness (enforced by ESLint and by its `lib` setting).                                      |
| `packages/content`    | Entity-type definitions, sprite metadata and word/meaning data. Depends on `engine`; held to the same determinism rules.                                                                      |
| `packages/client`     | Browser client (Vite + TypeScript, canvas).                                                                                                                                                   |
| `packages/server`     | Node server (Fastify) deployed to Railway. `GET /healthz` reports liveness, `GET /readyz` database readiness; serves the game at `/` and the client build at `/next/`. See [Server](#server). |
| `packages/cortex`     | Claude-facing service code (prompt templates, schemas, providers), used by the server.                                                                                                        |
| `packages/legacy-sim` | The prototype simulation ported to TypeScript, deterministic: the reference the engine is checked against. See its [README](packages/legacy-sim/README.md).                                   |
| `prototype/`          | The v2.2 prototype: the reference implementation, and the game served at `/` until the new client replaces it.                                                                                |
| `requirements/`       | Product requirements.                                                                                                                                                                         |
| `tests/`              | Repository-level tests (e.g. the determinism lint rule).                                                                                                                                      |

Shared compiler settings live in `tsconfig.base.json` (strict mode everywhere). Workspace packages import each other's TypeScript sources directly during typechecking, tests and Vite builds via the `@kith/source` export condition; `pnpm build` compiles each package to `dist/` in dependency order, then inlines the prototype into `prototype/dist/kith.html` and its sign-in card into `prototype/dist/welcome.html`, and writes beside them the files that make the game installable on a phone: its web app manifest, icons and service worker.

## Commands

Requires Node 24 and pnpm (version pinned in `package.json`).

```sh
pnpm install
pnpm typecheck   # tsc across the root and every package
pnpm lint        # ESLint + Prettier check
pnpm test        # Vitest
pnpm build       # build every package and the prototype
pnpm exec playwright install --with-deps chromium  # once, before the first pnpm e2e
pnpm e2e         # Playwright, against the built server (after pnpm build; needs Postgres, see below)
pnpm format      # apply Prettier
```

The Postgres integration tests (the `packages/server/src/*.test.ts` files that read `TEST_DATABASE_URL`) run only when `TEST_DATABASE_URL` points at a database they may create and drop schemas and roles in (as a superuser), e.g. `TEST_DATABASE_URL=postgres://kith:kith@localhost:5432/kith pnpm test`; each run works in a fresh schema of its own. Without it they are skipped locally and fail in CI. `pnpm e2e` signs in, so it migrates and writes users and worlds to the database at `DATABASE_URL` (default `postgres://kith_app:kith_app@127.0.0.1:5432/kith`, for which Playwright also sets `DATABASE_TLS=off`; any other local URL without TLS needs `DATABASE_TLS=off` too), which must connect as Kith's own role, set up with the SQL in [Operations](docs/operations.md#creating-the-schema-and-role) (with `kith_app` as its password for the default); it signs in through a fake Google (`e2e/fake-google.ts`) that Playwright starts beside the server, as a new account each time.

CI (`.github/workflows/ci.yml`) runs install, typecheck, lint, test (against a Postgres service container) and build on every pull request and on `main`, sets up Kith's schema and role in that Postgres as production has them, migrates the empty schema with the built server, runs the Playwright tests (`e2e/`) against the built server, and builds the Docker image and checks that it serves `/healthz`, the welcome page and the client, then scans that image with Trivy for known HIGH/CRITICAL vulnerabilities that have a fix, listing them in the run summary without failing CI. Dependabot (`.github/dependabot.yml`) opens weekly update pull requests for the npm dependencies, the `Dockerfile` base image and the CI actions.

Production runs on Railway at <https://kith.interstellarai.net>, declared in `.railway/railway.ts`; deploys, variables, DNS, the database and its backups are described in [Operations](docs/operations.md).

## Server

`packages/server` validates its environment at startup and refuses to start, listing every problem, if any of it is invalid (`DATABASE_TLS` is checked separately, when the database connects, and fails on its own):

| Variable                  | Required | Rule                                                                                                                                                                  |
| ------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                    | no       | Integer 1–65535; defaults to 3000.                                                                                                                                    |
| `DATABASE_URL`            | yes      | `postgres://` or `postgresql://` URL, as Kith's own role (see [Operations](docs/operations.md#database)).                                                             |
| `DATABASE_TLS`            | no       | `off` connects to `DATABASE_URL` without TLS, for a local or CI Postgres; unset, the server uses TLS verified against Supabase's root CA. Any other value is refused. |
| `LLM_API_KEY`             | yes      | Non-empty; the Requesty key.                                                                                                                                          |
| `LLM_MODEL`               | no       | Requesty model as `provider/model`, one with a list price in `mind-pricing.ts`; defaults to `anthropic/claude-haiku-4-5-20251001`.                                    |
| `MIND_DAILY_CALLS`        | no       | Whole number; Claude calls each player's Kith may make a day (UTC); defaults to 300. 0 turns the mind off.                                                            |
| `MIND_MONTHLY_SPEND_USD`  | no       | Amount in US dollars all players' Claude calls may cost a month (UTC); defaults to 20.                                                                                |
| `SENTRY_DSN`              | no       | URL; the server and the migration report errors there, without request bodies or cookies.                                                                             |
| `APP_ORIGIN`              | yes      | Public origin, e.g. `https://kith.example` (no path).                                                                                                                 |
| `SESSION_SECRET`          | yes      | At least 32 characters.                                                                                                                                               |
| `PREVIOUS_SESSION_SECRET` | no       | At least 32 characters; the `SESSION_SECRET` it replaced, still accepted while rotating (see [Operations](docs/operations.md#rotating-session_secret)).               |
| `GOOGLE_CLIENT_ID`        | yes      | The Google OAuth client's id.                                                                                                                                         |
| `GOOGLE_CLIENT_SECRET`    | yes      | The Google OAuth client's secret.                                                                                                                                     |
| `GOOGLE_AUTH_URL`         | no       | `https://` URL, or `http://` on localhost; replaces Google's authorization endpoint (end-to-end tests only).                                                          |
| `GOOGLE_TOKEN_URL`        | no       | `https://` URL, or `http://` on localhost; replaces Google's token endpoint (end-to-end tests only).                                                                  |

`GET /healthz` answers as long as the process is up; `GET /readyz` answers 200 only while Postgres responds to `SELECT 1` and 503 otherwise (Railway's deploy healthcheck, see [Operations](docs/operations.md)). Logs are JSON lines; each request carries an `x-request-id` (taken from the incoming header or generated) that appears as `reqId` in its log lines and is echoed in the response.

Requests to `/api/` are limited to 120 a minute per signed-in player, across their devices, and requests to `/auth/` to 60 a minute per address; past either limit the server answers 429 with `Retry-After`. Nothing else is limited. The counts are kept in the server's memory, so they reset on deploy and apply per instance (`railway.ts` runs one). The address is the one Railway's proxy forwards: the server trusts only the last `X-Forwarded-For` entry, the one that proxy adds, so a client cannot choose its own.

The server also serves static files: the playable v2.2 prototype (`prototype/dist/kith.html`) at `/` to signed-in players (see [Sign-in](#sign-in)), the manifest, icons and service worker that let it be added to a home screen and opened offline (the service worker keeps only the last page served at `/`, and signing out empties it; `/api/` and everything else always go to the network), and the new client's Vite build (`packages/client/dist`, built with base `/next/`) at `/next/` while it is being built. One Railway service therefore serves both the app and the API from one origin: one deploy, no CORS or cross-site cookies, and the client always ships with the server version that runs the same engine. A separate static deploy was rejected for adding a second pipeline and allowing client/server version skew for no benefit at this stage.

### Sign-in

Players sign in with Google (OpenID Connect, authorization code flow with PKCE). `GET /auth/google` sends the browser to Google; `GET /auth/google/callback` redeems the code for an ID token, creates the player's `users` row on first sign-in (keyed by the Google account's subject) and issues the session. A signed-out visitor to `/` gets the welcome card (`prototype/dist/welcome.html`) instead of the game.

The session is a cookie, `__Host-kith_session`: HTTP-only, `Secure`, `SameSite=Lax`, signed with `SESSION_SECRET`, kept to this host by its `__Host-` prefix (browsers refuse one set with a `Domain`, so a sibling subdomain cannot plant it), naming a row in `sessions` and holding an expiry 90 days out. Every request that carries a valid one gets it renewed for another 90 days, but never past a year from sign-in. Signing out (`POST /auth/sign-out`, the game's **Sign out** button) deletes the row, so every copy of that cookie stops working, while the player's other devices stay signed in; deleting a player's `sessions` rows signs them out everywhere. Changing `SESSION_SECRET` alone signs everyone out; moving its old value to `PREVIOUS_SESSION_SECRET` keeps players signed in (see [Operations](docs/operations.md#rotating-session_secret)). A `kith_session` cookie, the name before the prefix, is still accepted and moved to the new name on its next use.

Every route answers 401 without a valid session unless its config marks it `public: true`. The public ones are sign-in, its callback and sign-out under `/auth/`, `/healthz`, `/readyz`, `/`, the installable-app files and the client under `/next/`; unknown URLs answer 404. State-changing requests (anything but `GET`, `HEAD` and `OPTIONS`) to the others, and sign-out, also need an `Origin` equal to `APP_ORIGIN` (or, without one, `Sec-Fetch-Site: same-origin`) and answer 403 otherwise. Handlers read the player with `signedInUser(request)`, which refuses public routes; there `request.userId` is null when signed out.

### Persistence

Worlds are stored in Postgres, in schema `kith` of a database shared with other projects ([Operations](docs/operations.md#database)). `packages/server/src/migrations.ts` holds the schema as an ordered list of SQL migrations, which name their tables unqualified and may not reach outside that schema; `node packages/server/dist/migrate-main.js` (which needs only `DATABASE_URL`) applies the ones not yet recorded in `schema_migrations` and runs as Railway's pre-deploy command, so the schema is current before a new version takes traffic. It refuses to run unless `DATABASE_URL`'s role resolves to schema `kith` and is neither a superuser nor the database's owner.

| Table              | Holds                                                                                                                                                           |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`            | Players, keyed by their Google account (`google_subject`); erased accounts keep only their id until their mind calls age out.                                   |
| `worlds`           | One row per world: owner, name, current `version`, sim time, seed, last-seen time and scheduler lease.                                                          |
| `world_snapshots`  | The full world (the engine's save JSON) at every version.                                                                                                       |
| `world_events`     | Append-only game events, numbered per world. Nothing prunes them yet (see below).                                                                               |
| `moments`/`dreams` | The memory book: every moment and dream a world has held, kept forever even after the world itself drops them.                                                  |
| `commands`         | Every player command received, numbered per world, for replay and debugging.                                                                                    |
| `prototype_worlds` | The live v2.2 game's world, one per player, as the game saves it; replaced by `worlds` at the engine cutover.                                                   |
| `mind_calls`       | One row per Claude call made for a player's Kith: model, tokens and cost, never the prompt or the reply; kept until the end of the UTC month they were made in. |
| `sessions`         | One row per sign-in: whose it is and when it ends for good; the session cookie names it.                                                                        |

`PgWorldStore` (`packages/server/src/world-store.ts`) implements the `WorldStore` interface. `save(worldId, baseVersion, world, events)` writes the next version only if the stored version is still `baseVersion` and throws `WorldVersionConflict` otherwise, so two writers never silently overwrite each other. Loaded snapshots go through the engine's save migrations and validation. `pruneEvents(now)` implements the event retention — routine events older than 30 days are deleted — but nothing calls it yet: until a scheduler does, `world_events` grows without bound.

The live game saves through `/api/world` (`packages/server/src/prototype-worlds.ts`). `GET` returns the signed-in player's `{ state, version }`, or 404 with the `version` when they have none. `PUT` takes `{ state, version }` of at most 2 MiB. The server checks every field of the state (strings at most 2000 characters with no control characters but tabs and line breaks, nesting at most four deep, coins within the game's range) and stores the checked world; it refuses (400) a save with more than six living Kith, eggs included, unless the stored world already had more, in which case it may not gain any; a player's first save (version 0, which may be a garden kept from before the server) is taken with as many as it holds, but a save after Start over is held to six. It saves the state as the next version only if `version` is still the stored one (0 for a first save); otherwise it answers 409 with the stored `{ state, version }`, and the game reloads that world with the toast "Updated from your other device". `DELETE` is Start over: it forgets the world but keeps counting versions, so a device still holding the old world can't save it back. The game keeps its world in `localStorage` too, so it opens and plays offline and uploads the changes on its next save once the server is reachable again. A world the browser kept from before the server (`kith.world.v1` with no `kith.sync.v1`) is offered once, when the player has never had a world on the server (404 at version 0): "Bring your garden here" uploads it as their first save, and "Start fresh" forgets it.

The new client (`/next/`) keeps its one garden in the browser only, behind `WorldStore` (`packages/client/src/world-store.ts`): IndexedDB database `kith-next`, or `localStorage` key `kith.next.world.v1` where IndexedDB is missing or refuses to open. It saves when the eggs are named, every 10 seconds and when the page is hidden, restores the garden on the next visit, and forgets it on Start over. It does not reach the server yet, so two tabs playing at once each overwrite the other's save: the next visit restores whichever saved last. Each save keeps the wall-clock time it was made alongside the garden (a sibling key, not a field on `World`, which must not hold a real clock); on restore, `catchUpOnOpen` (`packages/client/src/catch-up.ts`) replays the stretch since that time with the engine's own logic and, past the v2.2 prototype's 20-minute threshold, shows the homecoming overlay. A save from before this existed opens with no catch-up.

A player's own data goes through `/api/account` (`packages/server/src/accounts.ts`), from **Download my data** and **Delete my account** in the game's Time tab. `GET` downloads `kith-data.json`: their account, world, sessions (without their ids) and mind calls. `DELETE` erases the account and signs them out on every device: their email, name and Google subject, sessions and worlds go at once, and so does their `users` row unless they made Claude calls this month. Those calls still count toward `MIND_MONTHLY_SPEND_USD`, so they stay under the nameless row until the month ends; otherwise erasing an account and signing in again would spend the cap afresh. Every hour, and when it starts, the server deletes the mind calls from before this month and the erased accounts left without any. Signing in again with the same Google account starts a new account.

### The Kith's mind

Inside claude.ai the game thinks with the artifact runtime's `sample`; everywhere else it uses the server's `/api/mind` (`packages/server/src/mind.ts`), which asks Claude through Requesty's router (`https://router.requesty.ai/v1/chat/completions`) with `LLM_API_KEY`, using the model `LLM_MODEL` names. `GET` answers `{ available }`: whether the player is still within `MIND_DAILY_CALLS` and every player's calls together within `MIND_MONTHLY_SPEND_USD`. The game reads it on opening, and its footer says "Mind: Claude" or "Mind: simple". `POST` takes `{ prompt, modelTier: "quick" }` (asked of `LLM_MODEL`, Claude Haiku 4.5 by default) and answers the JSON object Claude replied with. Past either limit it answers 429, and when Claude fails 502, both with `code: "not_granted"`, on which the game thinks with its own rules until it is next opened; a reply without JSON answers 502 with `code: "bad_reply"`, which only that one thought does without. Each call is recorded in `mind_calls` before Claude is asked, holding the most it could cost at the model's list price, so calls made at once cannot pass either limit, and a call already past a limit is refused without waiting for other players' calls (the server refuses to start with an `LLM_MODEL` that `mind-pricing.ts` has no list price for); once Claude answers it is settled with its tokens and the cost Requesty reports (or, when it reports none, the model's list price) and logged (`mind call`), and when Claude fails it is dropped. Neither the record nor the log holds the call's text.

A player can turn the mind off when placing their eggs or in the Time tab; the welcome card, the intro and the Time tab tell them their chat, name and their Kith's names go to Requesty and on to Anthropic. The choice is kept on their world as `mindOff: true`, so it follows them to their other devices and into **Download my data**, and the footer says "Mind: off". While it is off the game sends `/api/mind` no prompts (it still asks `GET` whether the mind is there, to answer at once when turned back on) and thinks with its own rules, as it does past the limits.

Build and run the image locally:

```sh
docker build -t kith-server .
docker run -p 3000:3000 \
  -e DATABASE_URL=postgres://kith_app:kith_app@host.docker.internal:5432/kith \
  -e DATABASE_TLS=off \
  -e LLM_API_KEY=... \
  -e APP_ORIGIN=http://localhost:3000 \
  -e SESSION_SECRET=$(openssl rand -hex 32) \
  -e GOOGLE_CLIENT_ID=... \
  -e GOOGLE_CLIENT_SECRET=... \
  kith-server
```
