// Postgres access for Bot HQ. The app's own tables live in the "bothq" schema of the
// same database AgentOS uses, so the worker's tools can read them with one connection.
import pg from "pg";

const SCHEMA = `
CREATE SCHEMA IF NOT EXISTS bothq;

CREATE TABLE IF NOT EXISTS bothq.bots (
  slug            text PRIMARY KEY,
  name            text NOT NULL,
  emoji           text NOT NULL DEFAULT '🤖',
  role            text NOT NULL DEFAULT '',
  job             text NOT NULL,
  provider        text NOT NULL DEFAULT 'anthropic',
  model           text NOT NULL,
  tools           text[] NOT NULL DEFAULT '{}',
  approval        text[] NOT NULL DEFAULT '{}',
  template        text,
  checkin_minutes integer,
  checkin_gen     integer NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE bothq.bots ADD COLUMN IF NOT EXISTS system boolean NOT NULL DEFAULT false;
ALTER TABLE bothq.bots ADD COLUMN IF NOT EXISTS ikey text UNIQUE;

ALTER TABLE bothq.bots ADD COLUMN IF NOT EXISTS connections text[] NOT NULL DEFAULT '{}';

-- Accounts the team connected (Google via OAuth, others as MCP servers registered in AgentOS).
CREATE TABLE IF NOT EXISTS bothq.connections (
  name       text PRIMARY KEY,                       -- e.g. github, notion, google-jane
  service    text NOT NULL,                          -- google | github | notion | mcp
  label      text NOT NULL,                          -- account email or description
  secret     text,                                   -- sealed OAuth tokens (google)
  meta       jsonb NOT NULL DEFAULT '{}',            -- scopes, MCP tools, ...
  status     text NOT NULL DEFAULT 'connected',      -- connected | error
  error      text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS bothq.threads (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_slug    text NOT NULL REFERENCES bothq.bots(slug) ON DELETE CASCADE,
  title       text NOT NULL,
  kind        text NOT NULL DEFAULT 'chat',          -- chat | checkins | slack
  external_id text UNIQUE,                           -- e.g. slack channel:thread_ts
  updated_at  timestamptz NOT NULL DEFAULT now(),
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS bothq.messages (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id  uuid NOT NULL REFERENCES bothq.threads(id) ON DELETE CASCADE,
  author     text NOT NULL,                          -- user | bot
  bot_slug   text,
  kind       text NOT NULL DEFAULT 'chat',           -- chat | handoff | checkin
  content    text NOT NULL DEFAULT '',
  run_id     uuid,
  status     text NOT NULL DEFAULT 'done',           -- done | running | waiting_approval | failed
  ikey       text UNIQUE,                            -- idempotency key for messages written by tools
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS messages_thread_idx ON bothq.messages(thread_id, created_at);

CREATE TABLE IF NOT EXISTS bothq.memories (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_slug   text NOT NULL REFERENCES bothq.bots(slug) ON DELETE CASCADE,
  content    text NOT NULL,
  ikey       text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS bothq.tasks (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_slug   text NOT NULL REFERENCES bothq.bots(slug) ON DELETE CASCADE,
  title      text NOT NULL,
  detail     text NOT NULL DEFAULT '',
  status     text NOT NULL DEFAULT 'open',           -- open | done
  due        text,
  ikey       text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
`;

const g = globalThis as unknown as { __bothqPool?: pg.Pool; __bothqReady?: Promise<void>; __bothqSchema?: string };

export function pool(): pg.Pool {
  if (!g.__bothqPool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set (see .env)");
    g.__bothqPool = new pg.Pool({ connectionString: url, max: 10 });
  }
  return g.__bothqPool;
}

/** Create the bothq schema once per process (again if the schema changed, e.g. after a hot reload). */
export function ready(): Promise<void> {
  if (g.__bothqSchema !== SCHEMA) {
    g.__bothqSchema = SCHEMA;
    g.__bothqReady = undefined;
  }
  g.__bothqReady ??= pool()
    .query(SCHEMA)
    .then(() => undefined)
    .catch((err) => {
      g.__bothqReady = undefined;
      throw err;
    });
  return g.__bothqReady;
}

export async function q<T extends pg.QueryResultRow = Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  await ready();
  const { rows } = await pool().query<T>(sql, params);
  return rows;
}
