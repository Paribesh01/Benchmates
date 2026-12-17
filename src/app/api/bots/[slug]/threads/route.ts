import { getBot, replyInThread } from "@/agentos/runner";
import { q } from "@/lib/db";
import { handle, json, type Ctx } from "@/lib/http";

/** Start a new conversation with a Bot: { text }. */
export const POST = handle(async (req: Request, { params }: Ctx<"slug">) => {
  const { slug } = await params;
  const bot = await getBot(slug);
  if (!bot) return json({ error: "not found" }, 404);
  const { text } = (await req.json()) as { text?: string };
  if (!text?.trim()) return json({ error: "text is required" }, 400);
  const title = text.trim().replace(/\s+/g, " ").slice(0, 70);
  const [thread] = await q<{ id: string }>(`INSERT INTO bothq.threads (bot_slug, title) VALUES ($1, $2) RETURNING id`, [slug, title]);
  await q(`INSERT INTO bothq.messages (thread_id, author, content) VALUES ($1, 'user', $2)`, [thread!.id, text.trim()]);
  const reply = await replyInThread(bot, thread!.id);
  return json({ threadId: thread!.id, ...reply }, 201);
});
