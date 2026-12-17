import { agentos } from "@/agentos/client";
import { getBot, reconcile, replyInThread } from "@/agentos/runner";
import { q } from "@/lib/db";
import { handle, json, type Ctx } from "@/lib/http";

interface Approval {
  id: string;
  run_id: string;
  tool_name: string;
  args: unknown;
  created_at: string;
}

export const GET = handle(async (_req: Request, { params }: Ctx<"id">) => {
  const { id } = await params;
  const [thread] = await q(`SELECT * FROM bothq.threads WHERE id = $1`, [id]);
  if (!thread) return json({ error: "not found" }, 404);
  await reconcile(id);
  const messages = await q<{ run_id: string | null; status: string }>(
    `SELECT * FROM bothq.messages WHERE thread_id = $1 ORDER BY created_at`,
    [id],
  );
  const waiting = new Set(messages.filter((m) => m.status === "waiting_approval").map((m) => m.run_id));
  const approvals = waiting.size
    ? ((await agentos().approvals.list("pending")) as Approval[]).filter((a) => waiting.has(a.run_id))
    : [];
  return json({ thread, messages, approvals });
});

/** Send a message in a thread: { text }. */
export const POST = handle(async (req: Request, { params }: Ctx<"id">) => {
  const { id } = await params;
  const [thread] = await q<{ bot_slug: string }>(`SELECT bot_slug FROM bothq.threads WHERE id = $1`, [id]);
  if (!thread) return json({ error: "not found" }, 404);
  const bot = await getBot(thread.bot_slug);
  if (!bot) return json({ error: "bot not found" }, 404);
  const { text } = (await req.json()) as { text?: string };
  if (!text?.trim()) return json({ error: "text is required" }, 400);
  await q(`INSERT INTO bothq.messages (thread_id, author, content) VALUES ($1, 'user', $2)`, [id, text.trim()]);
  return json(await replyInThread(bot, id), 201);
});
