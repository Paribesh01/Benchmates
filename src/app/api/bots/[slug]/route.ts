import { getBot } from "@/agentos/runner";
import { ensureBuilder, updateBot } from "@/lib/bots";
import { BUILDER_SLUG } from "@/lib/catalog";
import { q } from "@/lib/db";
import { handle, json, type Ctx } from "@/lib/http";

export const GET = handle(async (_req: Request, { params }: Ctx<"slug">) => {
  const { slug } = await params;
  if (slug === BUILDER_SLUG) await ensureBuilder();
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
  return json(await updateBot(old, await req.json()));
});

export const DELETE = handle(async (_req: Request, { params }: Ctx<"slug">) => {
  const { slug } = await params;
  if (slug === BUILDER_SLUG) return json({ error: "the Bot Builder can't be removed" }, 400);
  await q(`DELETE FROM bothq.bots WHERE slug = $1`, [slug]); // check-in loops stop: the Bot is gone
  return json({ ok: true });
});
