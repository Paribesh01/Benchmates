// Postgres access for Bot HQ. The app's own tables live in the "bothq" schema of the
// same database AgentOS uses, so the worker's tools can read them with one connection.
import pg from "pg";
import { CHECKIN } from "./catalog";

const SCHEMA = `
SELECT pg_advisory_xact_lock(727001); -- the app and the worker may start together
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
  created_at      timestamptz NOT NULL DEFAULT now()
);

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
  kind        text NOT NULL DEFAULT 'chat',          -- unused: every Bot has one chat
  external_id text UNIQUE,                           -- e.g. slack channel:thread_ts
  updated_at  timestamptz NOT NULL DEFAULT now(),
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS bothq.messages (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id  uuid NOT NULL REFERENCES bothq.threads(id) ON DELETE CASCADE,
  author     text NOT NULL,                          -- user | bot
  bot_slug   text,
  kind       text NOT NULL DEFAULT 'chat',           -- chat | handoff | request | scheduled | connect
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

-- Work a Bot does on its own: reminders and recurring jobs ("every morning at 9").
CREATE TABLE IF NOT EXISTS bothq.schedules (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_slug    text NOT NULL REFERENCES bothq.bots(slug) ON DELETE CASCADE,
  title       text NOT NULL,
  instruction text NOT NULL,
  spec        jsonb NOT NULL,                        -- When (src/lib/when.ts)
  timezone    text NOT NULL,
  next_at     timestamptz,
  last_at     timestamptz,
  status      text NOT NULL DEFAULT 'active',        -- active | done | cancelled
  ikey        text UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS schedules_bot_idx ON bothq.schedules(bot_slug, status);

CREATE TABLE IF NOT EXISTS bothq.settings (key text PRIMARY KEY, value text NOT NULL);

-- Which Bot answers in a Slack thread; the messages themselves live in the Bot's one chat.
CREATE TABLE IF NOT EXISTS bothq.slack_threads (
  key      text PRIMARY KEY,                         -- channel:thread_ts
  bot_slug text NOT NULL REFERENCES bothq.bots(slug) ON DELETE CASCADE
);

ALTER TABLE bothq.messages ADD COLUMN IF NOT EXISTS label text; -- title of the routine that wrote it
ALTER TABLE bothq.messages ADD COLUMN IF NOT EXISTS meta jsonb;   -- ConnectCardMeta, for kind connect
ALTER TABLE bothq.threads ADD COLUMN IF NOT EXISTS read_at timestamptz NOT NULL DEFAULT now();

-- One Bot, one chat. Runs once: older versions had many threads per Bot, which start over.
DO $$ BEGIN
  IF to_regclass('bothq.threads_one_per_bot') IS NULL THEN
    DELETE FROM bothq.threads;
    CREATE UNIQUE INDEX threads_one_per_bot ON bothq.threads(bot_slug);
  END IF;
END $$;

-- Check-in intervals became ordinary schedules. Runs once.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'bothq' AND table_name = 'bots' AND column_name = 'checkin_minutes') THEN
    INSERT INTO bothq.schedules (bot_slug, title, instruction, spec, timezone, next_at, ikey)
      SELECT slug, 'Check-in', '${CHECKIN}', jsonb_build_object('repeat', 'interval', 'minutes', checkin_minutes), 'UTC',
             now() + make_interval(mins => checkin_minutes), 'checkin:' || slug
        FROM bothq.bots WHERE checkin_minutes IS NOT NULL
      ON CONFLICT (ikey) DO NOTHING;
    ALTER TABLE bothq.bots DROP COLUMN checkin_minutes, DROP COLUMN IF EXISTS checkin_gen;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'bothq' AND table_name = 'bots' AND column_name = 'system') THEN
    DELETE FROM bothq.bots WHERE system; -- the old Bot Builder
    ALTER TABLE bothq.bots DROP COLUMN system;
  END IF;
END $$;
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
