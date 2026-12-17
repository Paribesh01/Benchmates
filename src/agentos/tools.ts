// Teammate tools every Bot gets: long-term memory, a task list, and handing work to another Bot.
// They run inside the Bot HQ worker. Which Bot is calling is read from the run's input, which the
// app sets when it starts the run (see runner.ts), so the model can't act as another Bot.
import { defineTool, z } from "@paribeshn/agentos";
import { q } from "../lib/db";

interface RunInput {
  prompt: string;
  botSlug: string;
  threadId?: string;
  depth?: number;
}

async function runInput(runId: string): Promise<RunInput> {
  const rows = await q<{ input: RunInput }>(`SELECT input FROM public.runs WHERE id = $1`, [runId]);
  const input = rows[0]?.input;
  if (!input?.botSlug) throw new Error(`run ${runId} was not started by Bot HQ`);
  return input;
}

export const saveMemory = defineTool({
  name: "save_memory",
  description:
    "Save a durable fact to your long-term memory: team preferences, decisions, customer details, corrections " +
    "you were given, how a recurring task should be done. One clear sentence per memory. Don't save small talk.",
  input: z.object({ fact: z.string().min(3).max(1000) }),
  run: async ({ fact }, ctx) => {
    const { botSlug } = await runInput(ctx.runId);
    await q(
      `INSERT INTO bothq.memories (bot_slug, content, ikey) VALUES ($1, $2, $3) ON CONFLICT (ikey) DO NOTHING`,
      [botSlug, fact, ctx.idempotencyKey],
    );
    return { saved: fact };
  },
});

export const searchMemory = defineTool({
  name: "search_memory",
  description: "Search your long-term memory for facts containing any of the given words.",
  input: z.object({ query: z.string().min(1) }),
  run: async ({ query }, ctx) => {
    const { botSlug } = await runInput(ctx.runId);
    const words = query.split(/\s+/).filter((w) => w.length > 2).map((w) => `%${w}%`);
    if (!words.length) return [];
    const rows = await q<{ content: string; created_at: Date }>(
      `SELECT content, created_at FROM bothq.memories WHERE bot_slug = $1 AND content ILIKE ANY($2)
        ORDER BY created_at DESC LIMIT 20`,
      [botSlug, words],
    );
    return rows.length ? rows : "No matching memories.";
  },
});

export const createTask = defineTool({
  name: "create_task",
  description:
    "Add a task to your task list (things you or the team must follow up on). Include enough detail to act on it later.",
  input: z.object({ title: z.string().min(3).max(200), detail: z.string().max(4000).optional(), due: z.string().optional() }),
  run: async ({ title, detail, due }, ctx) => {
    const { botSlug } = await runInput(ctx.runId);
    await q(
      `INSERT INTO bothq.tasks (bot_slug, title, detail, due, ikey) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (ikey) DO NOTHING`,
      [botSlug, title, detail ?? "", due ?? null, ctx.idempotencyKey],
    );
    const [task] = await q(`SELECT id, title, status FROM bothq.tasks WHERE ikey = $1`, [ctx.idempotencyKey]);
    return task;
  },
});

export const listTasks = defineTool({
  name: "list_tasks",
  description: "List tasks. By default your own open tasks; set allBots to see every Bot's open tasks.",
  input: z.object({ allBots: z.boolean().optional(), includeDone: z.boolean().optional() }),
  run: async ({ allBots, includeDone }, ctx) => {
    const { botSlug } = await runInput(ctx.runId);
    return q(
      `SELECT id, bot_slug, title, detail, status, due, created_at FROM bothq.tasks
        WHERE ($1::boolean OR bot_slug = $2) AND ($3::boolean OR status = 'open')
        ORDER BY created_at DESC LIMIT 50`,
      [Boolean(allBots), botSlug, Boolean(includeDone)],
    );
  },
});

export const updateTask = defineTool({
  name: "update_task",
  description: "Mark one of your tasks done or reopen it, optionally adding a note to its detail.",
  input: z.object({ id: z.string().uuid(), status: z.enum(["open", "done"]), note: z.string().optional() }),
  run: async ({ id, status, note }, ctx) => {
    const { botSlug } = await runInput(ctx.runId);
    const rows = await q(
      `UPDATE bothq.tasks SET status = $3, updated_at = now(),
              detail = CASE WHEN $4::text IS NULL THEN detail ELSE detail || E'\\n— ' || $4 END
        WHERE id = $1 AND bot_slug = $2 RETURNING id, title, status`,
      [id, botSlug, status, note ?? null],
    );
    return rows[0] ?? { error: "No such task among your tasks." };
  },
});

export const askBot = defineTool({
  name: "ask_bot",
  description:
    "Hand a piece of work to another teammate Bot and wait for its answer. Use the Bot's slug from the team " +
    "roster. Give it everything it needs in the request; it cannot see your conversation.",
  input: z.object({ bot: z.string(), request: z.string().min(5).max(8000) }),
  // A handoff can wait on the other Bot (and on its approvals) for a while.
  retry: { maxAttempts: 2, timeoutMs: 30 * 60_000 },
  run: async ({ bot, request }, ctx) => {
    const me = await runInput(ctx.runId);
    if ((me.depth ?? 0) >= 2) return { error: "Handoff chain too deep: answer with what you have." };
    if (bot === me.botSlug) return { error: "You can't hand work to yourself." };
    const { startHandoff, waitForRun } = await import("./runner");
    const started = await startHandoff({
      from: me.botSlug,
      to: bot,
      request,
      threadId: me.threadId,
      depth: (me.depth ?? 0) + 1,
      ikey: ctx.idempotencyKey,
    });
    if ("error" in started) return started;
    const done = await waitForRun(started.runId, 25 * 60_000, ctx.signal);
    return done.status === "completed"
      ? { from: bot, answer: done.text }
      : { error: `${bot} did not finish (${done.status}): ${done.text}` };
  },
});

export const teammateTools = [saveMemory, searchMemory, createTask, listTasks, updateTask, askBot];
