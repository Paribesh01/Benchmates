import { getBot, scheduleCheckins } from "@/agentos/runner";
import type { Bot } from "@/lib/catalog";
import { q } from "@/lib/db";
import { handle, json, type Ctx } from "@/lib/http";
import { cleanBotInput } from "@/lib/botInput";

export const GET = handle(async (_req: Request, { params }: Ctx<"slug">) => {
  const { slug } = await params;
  const bot = await getBot(slug);
  if (!bot) return json({ error: "not found" }, 404);
  const [threads, memories, tasks] = await Promise.all([
    q(`SELECT id, title, kind, updated_at FROM bothq.threads WHERE bot_slug = $1 ORDER BY updated_at DESC LIMIT 50`, [slug]),
    q(`SELECT id, content, created_at FROM bothq.memories WHERE bot_slug = $1 ORDER BY created_at DESC`, [slug]),
    q(`SELECT id, title, detail, status, due, created_at FROM bothq.tasks WHERE bot_slug = $1 ORDER BY status, created_at DESC LIMIT 100`, [slug]),
  ]);
  return json({ bot, threads, memories, tasks });
});

export const PATCH = handle(async (req: Request, { params }: Ctx<"slug">) => {
  const { slug } = await params;
  const old = await getBot(slug);
  if (!old) return json({ error: "not found" }, 404);
  const b = cleanBotInput({ ...old, ...(await req.json()) });
  const scheduleChanged = b.checkin_minutes !== old.checkin_minutes;
  const [bot] = await q<Bot>(
    `UPDATE bothq.bots SET name=$2, emoji=$3, role=$4, job=$5, provider=$6, model=$7, tools=$8, approval=$9,
            checkin_minutes=$10, checkin_gen = checkin_gen + $11 WHERE slug=$1 RETURNING *`,
    [slug, b.name || old.name, b.emoji, b.role, b.job || old.job, b.provider, b.model, b.tools, b.approval, b.checkin_minutes, scheduleChanged ? 1 : 0],
  );
  if (scheduleChanged && bot!.checkin_minutes) await scheduleCheckins(slug, bot!.checkin_gen);
  return json(bot);
});

export const DELETE = handle(async (_req: Request, { params }: Ctx<"slug">) => {
  const { slug } = await params;
  await q(`DELETE FROM bothq.bots WHERE slug = $1`, [slug]); // check-in loops stop: the Bot is gone
  return json({ ok: true });
});
