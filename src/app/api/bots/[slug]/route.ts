import { getBot } from "@/agentos/runner";
import { removeBot, updateBot } from "@/lib/bots";
import { q } from "@/lib/db";
import { handle, json, type Ctx } from "@/lib/http";

export const GET = handle(async (_req: Request, { params }: Ctx<"slug">) => {
  const { slug } = await params;
  const bot = await getBot(slug);
  if (!bot) return json({ error: "not found" }, 404);
  const [memories, tasks, schedules] = await Promise.all([
    q(`SELECT id, content, created_at FROM bothq.memories WHERE bot_slug = $1 ORDER BY created_at DESC`, [slug]),
    q(`SELECT id, title, detail, status, due, created_at FROM bothq.tasks WHERE bot_slug = $1 ORDER BY status DESC, created_at DESC LIMIT 100`, [slug]),
    q(`SELECT * FROM bothq.schedules WHERE bot_slug = $1 AND status = 'active' ORDER BY next_at`, [slug]),
  ]);
  return json({ bot, memories, tasks, schedules });
});

export const PATCH = handle(async (req: Request, { params }: Ctx<"slug">) => {
  const old = await getBot((await params).slug);
  if (!old) return json({ error: "not found" }, 404);
  return json(await updateBot(old, await req.json()));
});

export const DELETE = handle(async (_req: Request, { params }: Ctx<"slug">) => {
  await removeBot((await params).slug);
  return json({ ok: true });
});
