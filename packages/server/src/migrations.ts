import type pg from 'pg';

export interface SchemaMigration {
  /** Recorded in `schema_migrations`; never rename one that has shipped. */
  readonly name: string;
  readonly sql: string;
}

/** Applied in order; each schema change appends one migration. */
export const SCHEMA_MIGRATIONS: readonly SchemaMigration[] = [
  {
    name: '001_worlds',
    sql: `
      CREATE TABLE users (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        email text NOT NULL UNIQUE,
        display_name text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );

      -- version is the optimistic-concurrency token; event_seq and command_seq
      -- are the last sequence numbers handed out in world_events and commands.
      CREATE TABLE worlds (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        owner_id uuid NOT NULL REFERENCES users (id),
        name text NOT NULL,
        version integer NOT NULL,
        schema_version integer NOT NULL,
        sim_time double precision NOT NULL,
        seed bigint NOT NULL,
        event_seq bigint NOT NULL DEFAULT 0,
        command_seq bigint NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        last_seen_at timestamptz,
        lease_holder text,
        lease_until timestamptz
      );
      CREATE INDEX worlds_owner_id ON worlds (owner_id);

      CREATE TABLE world_snapshots (
        world_id uuid NOT NULL REFERENCES worlds (id) ON DELETE CASCADE,
        version integer NOT NULL,
        sim_time double precision NOT NULL,
        state jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (world_id, version)
      );

      CREATE TABLE world_events (
        world_id uuid NOT NULL REFERENCES worlds (id) ON DELETE CASCADE,
        seq bigint NOT NULL,
        sim_time double precision NOT NULL,
        type text NOT NULL,
        actor_id text NOT NULL,
        payload jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (world_id, seq)
      );
      CREATE INDEX world_events_created_at ON world_events (created_at);

      CREATE TABLE moments (
        world_id uuid NOT NULL REFERENCES worlds (id) ON DELETE CASCADE,
        kith_id text NOT NULL,
        sim_time double precision NOT NULL,
        text text NOT NULL,
        UNIQUE (world_id, kith_id, sim_time, text)
      );

      CREATE TABLE dreams (
        world_id uuid NOT NULL REFERENCES worlds (id) ON DELETE CASCADE,
        kith_id text,
        sim_time double precision NOT NULL,
        text text NOT NULL,
        UNIQUE NULLS NOT DISTINCT (world_id, kith_id, sim_time, text)
      );

      CREATE TABLE commands (
        world_id uuid NOT NULL REFERENCES worlds (id) ON DELETE CASCADE,
        seq bigint NOT NULL,
        received_at timestamptz NOT NULL DEFAULT now(),
        command jsonb NOT NULL,
        PRIMARY KEY (world_id, seq)
      );
    `,
  },
  {
    name: '002_google_sign_in',
    sql: `
      -- Nullable only because 001 created users without it; sign-in always sets it.
      ALTER TABLE users ADD COLUMN google_subject text UNIQUE;
      -- The Google subject is the identity; Google can hand an address that
      -- belonged to one account to a new one.
      ALTER TABLE users DROP CONSTRAINT users_email_key;
    `,
  },
  {
    name: '003_prototype_worlds',
    sql: `
      -- The v2.2 prototype's own save, as the game sends it, until the engine's
      -- worlds replace it. Starting over sets state to null but keeps counting
      -- versions, so a device still holding the old world can't overwrite the
      -- new one. json, not jsonb: the save comes back exactly as it was sent.
      CREATE TABLE prototype_worlds (
        owner_id uuid PRIMARY KEY REFERENCES users (id),
        version integer NOT NULL,
        state json,
        updated_at timestamptz NOT NULL DEFAULT now()
      );
    `,
  },
  {
    name: '004_mind_calls',
    sql: `
      -- One row per Claude call made for a player's Kith, for the daily call
      -- limit and the monthly spend cap. Never the prompt or the reply.
      -- A call is recorded before Claude is asked, holding the most it could
      -- cost, and settled with what it used once Claude answers.
      CREATE TABLE mind_calls (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        owner_id uuid NOT NULL REFERENCES users (id),
        called_at timestamptz NOT NULL DEFAULT now(),
        model text NOT NULL,
        input_tokens integer NOT NULL,
        output_tokens integer NOT NULL,
        cost_microdollars bigint NOT NULL
      );
      CREATE INDEX mind_calls_owner_id_called_at ON mind_calls (owner_id, called_at);
      CREATE INDEX mind_calls_called_at ON mind_calls (called_at);
    `,
  },
  {
    name: '005_sessions',
    sql: `
      -- One row per sign-in. The session cookie names its row, so deleting the
      -- row (sign-out) revokes every copy of that cookie. expires_at is the
      -- absolute lifetime; using the session never extends it.
      CREATE TABLE sessions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users (id),
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL
      );
      CREATE INDEX sessions_user_id ON sessions (user_id);
    `,
  },
];

// Arbitrary, but fixed: every process migrating this database must agree on it.
const migrationLockKey = 0x6b697468;

/**
 * Throws unless `migration` stays inside the schema its connection's
 * search_path resolves to (`kith` in production): it may not name any schema,
 * change the search_path, or create, alter, drop, grant on or comment on a
 * schema or database.
 * Strict on purpose: a table alias like `w.id` is refused too. SQL built in
 * strings at run time is beyond it; the role's grants stop that.
 */
export function assertConfinedToOwnSchema(migration: SchemaMigration): void {
  const stringLiteral = /'(?:[^']|'')*'/g;
  const sql = migration.sql.replace(
    new RegExp(
      String.raw`${stringLiteral.source}|--[^\n]*|\/\*[\s\S]*?\*\/`,
      'g',
    ),
    (match) => (match.startsWith("'") ? match : ' '),
  );
  // A dotted string is data (an email address), but set_config takes the
  // search_path's name as a string.
  const code = sql.replace(stringLiteral, "''");
  const identifier = String.raw`(?:"(?:[^"]|"")+"|[A-Za-z_][\w$]*)`;
  const problems = [
    code.match(new RegExp(String.raw`${identifier}\s*\.\s*${identifier}`))?.[0],
    code.match(/\b(?:CREATE|ALTER|DROP|ON|IN)\s+(?:SCHEMA|DATABASE)\b/i)?.[0],
    sql.match(/\bsearch_path\b/i)?.[0],
  ].filter((found) => found !== undefined);
  if (problems.length > 0) {
    throw new Error(
      `Migration ${migration.name} reaches outside its schema: ${problems.map((p) => `"${p}"`).join(', ')}. Name objects unqualified; the role's search_path puts them in schema kith.`,
    );
  }
}

/**
 * Applies the migrations not yet recorded in `schema_migrations`, each in its
 * own transaction, and returns their names. Refuses to start if any migration
 * reaches outside its schema. Each transaction holds an advisory lock, so two
 * deploys never apply the same migration; the lock is transaction-scoped
 * because a transaction pooler gives no session to hold it across.
 */
export async function migrateDatabase(
  pool: pg.Pool,
  migrations: readonly SchemaMigration[] = SCHEMA_MIGRATIONS,
): Promise<string[]> {
  migrations.forEach(assertConfinedToOwnSchema);
  const client = await pool.connect();
  try {
    const applied: string[] = [];
    for (const migration of migrations) {
      await client.query('BEGIN');
      try {
        if (await applyIfPending(client, migration)) {
          applied.push(migration.name);
        }
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${migration.name} failed`, {
          cause: error,
        });
      }
    }
    return applied;
  } finally {
    client.release();
  }
}

async function applyIfPending(
  client: pg.PoolClient,
  migration: SchemaMigration,
): Promise<boolean> {
  await client.query('SELECT pg_advisory_xact_lock($1)', [migrationLockKey]);
  await client.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`,
  );
  const { rowCount } = await client.query(
    'SELECT 1 FROM schema_migrations WHERE name = $1',
    [migration.name],
  );
  if (rowCount !== 0) return false;
  await client.query(migration.sql);
  await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [
    migration.name,
  ]);
  return true;
}
