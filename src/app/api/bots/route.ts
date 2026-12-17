import { createBot } from "@/lib/bots";
import type { Bot } from "@/lib/catalog";
import { q } from "@/lib/db";
import { handle, json } from "@/lib/http";
import { rememberTimezone } from "@/lib/schedules";

export const GET = handle(async () => {
  // Working and unread come from the runs themselves, so they're right for chats nobody has open.
  const bots = await q<Bot & { open_tasks: number; memories: number; working: number; unread: number }>(
    `SELECT b.*,
            (SELECT count(*)::int FROM bothq.tasks t WHERE t.bot_slug = b.slug AND t.status = 'open') AS open_tasks,
            (SELECT count(*)::int FROM bothq.memories m WHERE m.bot_slug = b.slug) AS memories,
            c.working, c.unread
       FROM bothq.bots b CROSS JOIN LATERAL (
         SELECT count(*) FILTER (WHERE r.status IN ('queued', 'running', 'sleeping'))::int AS working,
                count(*) FILTER (WHERE r.finished_at > th.read_at
                  AND NOT (m.kind = 'scheduled' AND COALESCE(r.output->>'text', '') ~* '^\\s*nothing new\\.?\\s*$'))::int AS unread
           FROM bothq.threads th JOIN bothq.messages m ON m.thread_id = th.id JOIN public.runs r ON r.id = m.run_id
          WHERE th.bot_slug = b.slug AND m.kind <> 'handoff') c
      ORDER BY b.created_at`,
  );
  return json(bots);
});

/** Hire a Bot: { name, description, template?, timezone? }. Everything else is shaped in the chat. */
export const POST = handle(async (req: Request) => {
  const b = (await req.json()) as Record<string, unknown>;
  const str = (k: string) => (typeof b[k] === "string" ? (b[k] as string) : "");
  if (!str("name").trim()) return json({ error: "name is required" }, 400);
  await rememberTimezone(b.timezone);
  return json(await createBot({ name: str("name"), description: str("description"), template: str("template") }), 201);
});
