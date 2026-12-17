import { scheduleCheckins } from "@/agentos/runner";
import { cleanBotInput } from "@/lib/botInput";
import { slugify, type Bot } from "@/lib/catalog";
import { q } from "@/lib/db";
import { handle, json } from "@/lib/http";

export const GET = handle(async () => {
  const bots = await q<Bot & { open_tasks: number; memories: number }>(
    `SELECT b.*,
            (SELECT count(*)::int FROM bothq.tasks t WHERE t.bot_slug = b.slug AND t.status = 'open') AS open_tasks,
            (SELECT count(*)::int FROM bothq.memories m WHERE m.bot_slug = b.slug) AS memories
       FROM bothq.bots b ORDER BY b.created_at`,
  );
  return json(bots);
});

/** Hire a Bot (from a marketplace template or from scratch). */
export const POST = handle(async (req: Request) => {
  const b = cleanBotInput(await req.json());
  if (!b.name || !b.job) return json({ error: "name and job are required" }, 400);
  const base = slugify(b.name) || "bot";
  const taken = new Set((await q<{ slug: string }>(`SELECT slug FROM bothq.bots WHERE slug LIKE $1`, [`${base}%`])).map((r) => r.slug));
  let slug = base;
  for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`;
  const [bot] = await q<Bot>(
    `INSERT INTO bothq.bots (slug, name, emoji, role, job, provider, model, tools, approval, template, checkin_minutes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [slug, b.name, b.emoji, b.role, b.job, b.provider, b.model, b.tools, b.approval, b.template, b.checkin_minutes],
  );
  if (bot!.checkin_minutes) await scheduleCheckins(slug, bot!.checkin_gen);
  return json(bot, 201);
});
