// Routines and reminders. Each active schedule has one durable AgentOS workflow parked until next_at
// (see agentos/workflows.ts), so it survives restarts and needs no cron process.
import { agentos, BOT_QUEUE } from "../agentos/client";
import type { Schedule } from "./catalog";
import { q } from "./db";
import { nextRun, validTimezone, type When } from "./when";

export interface ScheduleInput {
  id: string;
  at: string;
}

const MAX_ACTIVE = 25;

/** The user's timezone, as last reported by their browser. */
export async function timezone(): Promise<string> {
  const [row] = await q<{ value: string }>(`SELECT value FROM bothq.settings WHERE key = 'timezone'`);
  return row?.value ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export async function rememberTimezone(tz: unknown): Promise<void> {
  if (!validTimezone(tz)) return;
  await q(
    `INSERT INTO bothq.settings (key, value) VALUES ('timezone', $1)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value WHERE settings.value <> EXCLUDED.value`,
    [tz],
  );
}

/** Park a workflow for the next run. The key makes this safe to repeat. */
async function arm(s: { id: string; next_at: Date | string | null }): Promise<void> {
  if (!s.next_at) return;
  const at = new Date(s.next_at).toISOString();
  await agentos().runs.startWorkflow("bot-schedule", { id: s.id, at } satisfies ScheduleInput, {
    queue: BOT_QUEUE,
    idempotencyKey: `schedule:${s.id}:${at}`,
  });
}

/** Worker start: make sure every active schedule is parked (also covers a crash between two steps). */
export async function armAll(): Promise<void> {
  const rows = await q<{ id: string; next_at: Date }>(`SELECT id, next_at FROM bothq.schedules WHERE status = 'active'`);
  await Promise.all(rows.map(arm));
}

export async function getSchedule(id: string): Promise<Schedule | null> {
  const [row] = await q<Schedule>(`SELECT * FROM bothq.schedules WHERE id = $1`, [id]);
  return row ?? null;
}

export async function createSchedule(
  botSlug: string,
  s: { title: string; instruction: string; spec: When; timezone: string },
  ikey: string,
): Promise<Schedule> {
  const [existing] = await q<Schedule>(`SELECT * FROM bothq.schedules WHERE ikey = $1`, [ikey]);
  if (existing) {
    if (existing.status === "active") await arm(existing); // the tool call was retried
    return existing;
  }
  const [{ n }] = (await q<{ n: number }>(
    `SELECT count(*)::int AS n FROM bothq.schedules WHERE bot_slug = $1 AND status = 'active'`, [botSlug],
  )) as [{ n: number }];
  if (n >= MAX_ACTIVE) throw new Error(`there are already ${MAX_ACTIVE} active schedules; cancel one first`);
  const next = nextRun(s.spec, s.timezone, new Date());
  if (!next) throw new Error("that time is already in the past");
  const [row] = await q<Schedule>(
    `INSERT INTO bothq.schedules (bot_slug, title, instruction, spec, timezone, next_at, ikey)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [botSlug, s.title, s.instruction, JSON.stringify(s.spec), s.timezone, next, ikey],
  );
  await arm(row!);
  return row!;
}

/** Its parked workflow sees the status when it wakes, and stops. */
export async function cancelSchedule(id: string, botSlug?: string): Promise<Schedule | null> {
  const [row] = await q<Schedule>(
    `UPDATE bothq.schedules SET status = 'cancelled', next_at = NULL
      WHERE id = $1 AND status = 'active' AND ($2::text IS NULL OR bot_slug = $2) RETURNING *`,
    [id, botSlug ?? null],
  );
  return row ?? null;
}

/** After a run: move to the next time, or finish a one-off. Only moves on from `ranAt`, so retries are safe. */
export async function advance(id: string, ranAt: string): Promise<void> {
  const s = await getSchedule(id);
  if (!s || s.status !== "active") return;
  if (new Date(s.next_at!).toISOString() === ranAt) {
    const next = nextRun(s.spec, s.timezone, new Date(Math.max(Date.now(), Date.parse(ranAt))), new Date(ranAt));
    await q(
      `UPDATE bothq.schedules SET last_at = now(), next_at = $2, status = $3 WHERE id = $1 AND status = 'active'
          AND date_trunc('milliseconds', next_at) = $4`,
      [id, next, next ? "active" : "done", ranAt],
    );
  }
  const now = await getSchedule(id);
  if (now?.status === "active") await arm(now);
}
