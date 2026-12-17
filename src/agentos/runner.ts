// Starting Bot runs on AgentOS and keeping chat messages in step with them.
// Used by the Next.js API routes, the Slack adapter and the worker (handoffs, check-ins).
import { builtin, defineAgent, mcp, type AgentDefinition, type Run } from "@paribeshn/agentos";
import { GATEABLE_TOOLS, OPTIONAL_TOOLS, TEMPLATES, type Bot } from "../lib/catalog";
import { q } from "../lib/db";
import { agentos, BOT_QUEUE } from "./client";
import { builderTools } from "./builderTools";
import { saveMemory, searchMemory, teammateTools } from "./tools";

const TEAMMATE_RULES = `
You work as an AI teammate inside the team's workspace ("Bot HQ"). How you work:
- Be concrete and brief. Use short paragraphs and bullet lists. Don't pad.
- Take initiative: if you notice follow-up work, propose it or add it with create_task.
- Memory: when you learn something durable (a preference, a policy, a correction, a fact about a customer or
  project), call save_memory. Your saved memories are shown to you at the start of every request.
- Tasks: keep your own task list up to date with create_task / list_tasks / update_task.
- Teammates: other Bots are listed in the roster. Hand specialised work to them with ask_bot, and say you did.
- Some actions need a human's approval first. If one is rejected, don't retry it unchanged; adjust.
- Never invent facts, links or results of actions you didn't take.`.trim();

/** Spell out what the Bot can and can't do, so it never pretends to have acted. */
function capabilities(bot: Bot): string {
  const missing = OPTIONAL_TOOLS.filter((t) => !bot.tools.includes(t.id));
  const lines = [`Your external tools: ${bot.tools.length ? bot.tools.join(", ") : "none"}.`];
  if (missing.length)
    lines.push(
      `You do NOT have: ${missing.map((t) => `${t.id} (${t.label.toLowerCase()})`).join(", ")}. ` +
        `If asked to do one of these, say you can't do it yourself, and offer a draft or ask a teammate Bot that can.`,
    );
  if (bot.connections.length)
    lines.push(
      `Connected accounts you can use: ${bot.connections.join(", ")}. Their tools are named <account>__<tool>. ` +
        `Use them when the job needs that account's data or actions.`,
    );
  lines.push(
    "Only say an action happened (email sent, request made, task done) if a tool call in this conversation " +
      "actually did it and returned success.",
  );
  return lines.join("\n");
}

const BUILDER_PROMPT = `
You are the Bot Builder in Bot HQ. You help the user hire a new AI teammate (a "Bot") by chatting, the way a
manager briefs a recruiter. Be warm, quick and concrete.

How to work:
1. Understand the job: what work, for whom, what a good result looks like.
2. Ask at most two short rounds of questions, and only about what you can't sensibly assume: which tools it needs,
   which actions need the user's approval, and whether it should check in on its own. Suggest defaults instead of
   asking everything. If the user says "just do it", use sensible defaults.
3. Propose the Bot in a short list: emoji + name, one-line role, the job (written as instructions to the Bot in second
   person, 4-8 sentences), tools, "asks before", check-in schedule.
4. When the user agrees, call create_bot. Then say it's ready with a link like [Open Invoice Bot](/bots/invoice-bot)
   and suggest two first things to ask it.
You can also change existing Bots with update_bot (look them up with list_bots), after confirming the change.

What a Bot can have:
- External tools: ${OPTIONAL_TOOLS.map((t) => `${t.id} (${t.help})`).join("; ")}.
- Always on: memory, a task list, and asking other Bots for help.
- Approval gates (only for tools it has, plus ask_bot/create_task): ${GATEABLE_TOOLS.join(", ")}. Default: gate send_email
  and http_request when the Bot has them.
- Check-ins: every 60 (hourly), 240, 1440 (daily) or 10080 (weekly) minutes, or off (default off unless the job is about follow-ups or monitoring).

Examples of Bots others hired: ${TEMPLATES.map((t) => `${t.emoji} ${t.name} (${t.role})`).join(", ")}.
Never claim a Bot was created or changed unless the tool call returned success.`.trim();

/** The AgentOS agent for a Bot. The same definition maps to the same version, so upserting is cheap. */
export function botAgent(bot: Bot): AgentDefinition {
  if (bot.system)
    return defineAgent({
      name: `bot-${bot.slug}`,
      queue: BOT_QUEUE,
      provider: bot.provider,
      model: bot.model,
      system: BUILDER_PROMPT,
      tools: [...builderTools, saveMemory, searchMemory],
      maxSteps: 10,
    });
  return defineAgent({
    name: `bot-${bot.slug}`,
    queue: BOT_QUEUE,
    provider: bot.provider,
    model: bot.model,
    system: `You are ${bot.name}${bot.role ? ` (${bot.role})` : ""}.\n\nYour job:\n${bot.job}\n\n${TEAMMATE_RULES}\n\n${capabilities(bot)}`,
    tools: [
      ...teammateTools,
      ...bot.tools.map((t) => builtin(t)),
      ...bot.connections.filter((c) => !c.startsWith("google")).map((c) => mcp(c)),
    ],
    approval: { require: bot.approval, timeoutMs: 3 * 24 * 60 * 60_000 },
    maxSteps: 16,
  });
}

export async function getBot(slug: string): Promise<Bot | null> {
  const rows = await q<Bot>(`SELECT * FROM bothq.bots WHERE slug = $1`, [slug]);
  return rows[0] ?? null;
}

async function context(bot: Bot): Promise<string> {
  const [memories, tasks, roster, accounts] = await Promise.all([
    q<{ content: string }>(
      `SELECT content FROM bothq.memories WHERE bot_slug = $1 ORDER BY created_at DESC LIMIT 60`,
      [bot.slug],
    ),
    q<{ id: string; title: string; due: string | null }>(
      `SELECT id, title, due FROM bothq.tasks WHERE bot_slug = $1 AND status = 'open' ORDER BY created_at LIMIT 30`,
      [bot.slug],
    ),
    q<{ slug: string; name: string; role: string }>(
      `SELECT slug, name, role FROM bothq.bots WHERE slug <> $1 AND NOT system ORDER BY created_at`,
      [bot.slug],
    ),
    q<{ name: string; service: string; label: string; meta: { tools?: string[] } }>(
      `SELECT name, service, label, meta FROM bothq.connections WHERE $1 OR name = ANY($2) ORDER BY created_at`,
      [bot.system, bot.connections],
    ),
  ]);
  const accountLines = accounts.map(
    (a) => `- ${a.name}: ${a.label} (${a.service}${a.meta.tools ? `, ${a.meta.tools.length} tools` : ""})`,
  );
  const now = new Date();
  const weekday = now.toLocaleDateString("en-US", { weekday: "long" });
  return [
    `Today is ${weekday}, ${now.toISOString().slice(0, 10)}.`,
    `## Your memory\n${memories.length ? memories.map((m) => `- ${m.content}`).join("\n") : "(nothing saved yet)"}`,
    `## Your open tasks\n${tasks.length ? tasks.map((t) => `- [${t.id}] ${t.title}${t.due ? ` (due ${t.due})` : ""}`).join("\n") : "(none)"}`,
    `## ${bot.system ? "Connected accounts a new Bot can be given (pass names in connections)" : "Your connected accounts"}\n${
      accountLines.length ? accountLines.join("\n") : bot.system ? "(none yet: the user can add some on the Connections page)" : "(none)"
    }`,
    `## Team roster (use ask_bot with the slug)\n${roster.length ? roster.map((r) => `- ${r.slug}: ${r.name}, ${r.role}`).join("\n") : "(you are the only Bot)"}`,
  ].join("\n\n");
}

async function threadTranscript(threadId: string, bot: Bot): Promise<string> {
  const rows = await q<{ author: string; bot_slug: string | null; kind: string; content: string; status: string }>(
    `SELECT author, bot_slug, kind, content, status FROM (
        SELECT * FROM bothq.messages WHERE thread_id = $1 AND status <> 'running' AND content <> ''
        ORDER BY created_at DESC LIMIT 30) m ORDER BY created_at`,
    [threadId],
  );
  return rows
    .map((m) => {
      const who =
        m.author === "user" ? "Human" : m.bot_slug === bot.slug ? "You" : `Bot ${m.bot_slug ?? "?"}`;
      const tag = m.kind === "handoff" ? " (handoff result)" : "";
      return `${who}${tag}: ${m.content}`;
    })
    .join("\n\n");
}

async function start(bot: Bot, prompt: string, extra: { threadId?: string; depth?: number }, ikey?: string): Promise<Run> {
  const client = agentos();
  const agent = await client.agents.upsert(botAgent(bot));
  return client.runs.start(
    agent.id,
    { prompt, botSlug: bot.slug, threadId: extra.threadId, depth: extra.depth ?? 0 },
    ikey ? { idempotencyKey: ikey } : undefined,
  );
}

/** A human wrote in a thread: start the Bot's reply and add a placeholder message for it. */
export async function replyInThread(bot: Bot, threadId: string, ikey?: string): Promise<{ messageId: string; runId: string }> {
  const prompt = `${await context(bot)}\n\n## Conversation\n${await threadTranscript(threadId, bot)}\n\nReply to the latest message from the Human.`;
  const run = await start(bot, prompt, { threadId }, ikey);
  const [msg] = await q<{ id: string }>(
    `INSERT INTO bothq.messages (thread_id, author, bot_slug, run_id, status, ikey)
     VALUES ($1, 'bot', $2, $3, 'running', $4)
     ON CONFLICT (ikey) DO UPDATE SET ikey = EXCLUDED.ikey RETURNING id`,
    [threadId, bot.slug, run.id, `reply:${run.id}`],
  );
  await q(`UPDATE bothq.threads SET updated_at = now() WHERE id = $1`, [threadId]);
  return { messageId: msg!.id, runId: run.id };
}

/** One Bot hands work to another (ask_bot). The handoff shows up in the caller's thread. */
export async function startHandoff(h: {
  from: string;
  to: string;
  request: string;
  threadId?: string;
  depth: number;
  ikey: string;
}): Promise<{ runId: string } | { error: string }> {
  const [from, to] = await Promise.all([getBot(h.from), getBot(h.to)]);
  if (!to) return { error: `No Bot with slug "${h.to}". Check the team roster.` };
  const prompt =
    `${await context(to)}\n\n## Request from your teammate ${from?.name ?? h.from} (${h.from})\n${h.request}\n\n` +
    `Do the work and answer ${from?.name ?? h.from} directly; your answer goes back to them.`;
  const run = await start(to, prompt, { threadId: h.threadId, depth: h.depth }, `handoff:${h.ikey}`);
  if (h.threadId) {
    await q(
      `INSERT INTO bothq.messages (thread_id, author, bot_slug, kind, run_id, status, ikey, content)
       VALUES ($1, 'bot', $2, 'handoff', $3, 'running', $4, '') ON CONFLICT (ikey) DO NOTHING`,
      [h.threadId, h.to, run.id, `handoff:${h.ikey}`],
    );
  }
  return { runId: run.id };
}

/** Proactive check-in (the "Bots take initiative" loop), posted to the Bot's Check-ins thread. */
export async function startCheckin(bot: Bot, ikey: string): Promise<string> {
  const external = `checkins:${bot.slug}`;
  const [thread] = await q<{ id: string }>(
    `INSERT INTO bothq.threads (bot_slug, title, kind, external_id) VALUES ($1, 'Check-ins', 'checkins', $2)
     ON CONFLICT (external_id) DO UPDATE SET updated_at = now() RETURNING id`,
    [bot.slug, external],
  );
  const prompt =
    `${await context(bot)}\n\n## Proactive check-in\nNobody asked you anything: this is your scheduled check-in. ` +
    `Look at your job, memory and open tasks. If something useful can be moved forward now (a follow-up, research, ` +
    `a draft, a reminder), do it with your tools and report in 2-5 bullets what you did and what needs a human. ` +
    `If nothing needs attention, reply exactly: Nothing new.`;
  const run = await start(bot, prompt, { threadId: thread!.id }, `checkin:${ikey}`);
  await q(
    `INSERT INTO bothq.messages (thread_id, author, bot_slug, kind, run_id, status, ikey)
     VALUES ($1, 'bot', $2, 'checkin', $3, 'running', $4) ON CONFLICT (ikey) DO NOTHING`,
    [thread!.id, bot.slug, run.id, `checkin:${ikey}`],
  );
  return run.id;
}

const TERMINAL = new Set(["completed", "failed", "cancelled"]);

function runText(run: Run): string {
  const out = run.output as { text?: string } | null;
  if (run.status === "completed") return out?.text?.trim() || "(no reply)";
  const err = run.error as { message?: string } | string | null;
  return typeof err === "string" ? err : err?.message ?? run.status;
}

export async function waitForRun(
  runId: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<{ status: string; text: string }> {
  const client = agentos();
  const until = Date.now() + timeoutMs;
  for (;;) {
    const run = await client.runs.get(runId);
    if (TERMINAL.has(run.status)) return { status: run.status, text: runText(run) };
    if (Date.now() > until) return { status: "timeout", text: `still ${run.status}` };
    if (signal?.aborted) throw new Error("aborted");
    await new Promise((r) => setTimeout(r, 1500));
  }
}

/** Bring placeholder messages up to date with their runs (called whenever a thread is read). */
export async function reconcile(threadId: string): Promise<void> {
  const pending = await q<{ id: string; run_id: string; status: string }>(
    `SELECT id, run_id, status FROM bothq.messages
      WHERE thread_id = $1 AND status IN ('running', 'waiting_approval') AND run_id IS NOT NULL`,
    [threadId],
  );
  const client = agentos();
  await Promise.all(
    pending.map(async (m) => {
      const run = await client.runs.get(m.run_id).catch(() => null);
      if (!run) return;
      let status = "running";
      let content = "";
      if (run.status === "completed") [status, content] = ["done", runText(run)];
      else if (run.status === "failed" || run.status === "cancelled") [status, content] = ["failed", runText(run)];
      else if (run.status === "waiting_approval") status = "waiting_approval";
      if (status === m.status && !content) return;
      // A reply is placed where it finished, after any handoffs it made while working.
      await q(
        `UPDATE bothq.messages SET status = $2, content = $3,
                created_at = CASE WHEN $2 IN ('done', 'failed') AND kind <> 'handoff' THEN now() ELSE created_at END
          WHERE id = $1`,
        [m.id, status, content],
      );
    }),
  );
}

export interface CheckinInput {
  slug: string;
  gen: number;
}

/** Start (or restart) a Bot's check-in loop (workflow "bot-checkin" in workflows.ts). */
export async function scheduleCheckins(slug: string, gen: number): Promise<void> {
  await agentos().runs.startWorkflow("bot-checkin", { slug, gen } satisfies CheckinInput, {
    queue: BOT_QUEUE,
    idempotencyKey: `checkin-loop:${slug}:${gen}`,
  });
}
