import { cleanBotInput } from "@/lib/botInput";
import { createBot, ensureBuilder } from "@/lib/bots";
import type { Bot } from "@/lib/catalog";
import { q } from "@/lib/db";
import { handle, json } from "@/lib/http";

export const GET = handle(async () => {
  await ensureBuilder();
  const bots = await q<Bot & { open_tasks: number; memories: number; working: number }>(
    `SELECT b.*,
            (SELECT count(*)::int FROM bothq.tasks t WHERE t.bot_slug = b.slug AND t.status = 'open') AS open_tasks,
            (SELECT count(*)::int FROM bothq.memories m WHERE m.bot_slug = b.slug) AS memories,
            (SELECT count(*)::int FROM bothq.messages m JOIN bothq.threads th ON th.id = m.thread_id
              WHERE COALESCE(m.bot_slug, th.bot_slug) = b.slug AND m.author = 'bot' AND m.status = 'running') AS working
       FROM bothq.bots b WHERE NOT b.system ORDER BY b.created_at`,
  );
  return json(bots);
});

/** Hire a Bot (from a marketplace template or from scratch). */
export const POST = handle(async (req: Request) => {
  const b = cleanBotInput(await req.json());
  if (!b.name || !b.job) return json({ error: "name and job are required" }, 400);
  return json(await createBot(b), 201);
});
