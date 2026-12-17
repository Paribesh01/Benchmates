import { agentos } from "@/agentos/client";
import { botChat, getBot, reconcile, retryReply, sendToBot } from "@/agentos/runner";
import { q } from "@/lib/db";
import { handle, json, type Ctx } from "@/lib/http";
import { rememberTimezone } from "@/lib/schedules";

interface Approval { id: string; run_id: string }

/** The Bot's one chat: its latest messages (?limit=) and the approvals they wait for. */
export const GET = handle(async (req: Request, { params }: Ctx<"slug">) => {
  const bot = await getBot((await params).slug);
  if (!bot) return json({ error: "not found" }, 404);
  const limit = Math.min(5000, Math.max(1, Number(new URL(req.url).searchParams.get("limit")) || 100));
  const chat = await botChat(bot);
  await reconcile(chat);
  const rows = await q<{ run_id: string | null; status: string; author: string }>(
    `SELECT * FROM bothq.messages WHERE thread_id = $1 ORDER BY created_at DESC LIMIT $2`, [chat, limit + 1],
  );
  const messages = rows.slice(0, limit).reverse();
  await q(`UPDATE bothq.threads SET read_at = now() WHERE id = $1`, [chat]);
  const waiting = new Set(messages.filter((m) => m.status === "waiting_approval").map((m) => m.run_id));
  const approvals = waiting.size
    ? ((await agentos().approvals.list("pending")) as Approval[]).filter((a) => waiting.has(a.run_id))
    : [];
  return json({ messages, approvals, more: rows.length > limit });
});

/** Write to the Bot: { text, timezone }, or try a failed reply again: { retry: messageId }. */
export const POST = handle(async (req: Request, { params }: Ctx<"slug">) => {
  const bot = await getBot((await params).slug);
  if (!bot) return json({ error: "not found" }, 404);
  const { text, timezone, retry } = (await req.json()) as { text?: string; timezone?: string; retry?: string };
  if (retry) {
    const r = await retryReply(bot, retry);
    return json(r ?? { error: "nothing to retry" }, r ? 201 : 404);
  }
  if (!text?.trim()) return json({ error: "text is required" }, 400);
  await rememberTimezone(timezone);
  return json(await sendToBot(bot, text.trim()), 201);
});
