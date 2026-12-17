// Starting Bot runs on AgentOS and keeping chat messages in step with them.
// Used by the Next.js API routes, the Slack adapter and the worker (handoffs, routines).
import { builtin, defineAgent, mcp, type AgentDefinition, type Run } from "@paribeshn/agentos";
import { grantAccount } from "../lib/bots";
import { gateable, isGoogle, OPTIONAL_TOOLS, type Bot, type Connection, type Schedule } from "../lib/catalog";
import { q } from "../lib/db";
import { configuredProviders, defaultModel, missingKeys } from "../lib/providers";
import { getSchedule, timezone } from "../lib/schedules";
import { describeWhen, formatAt, localParts } from "../lib/when";
import { agentos, BOT_QUEUE } from "./client";
import { googleToolsFor } from "./googleTools";
import { teammateTools } from "./tools";

const TEAMMATE_RULES = `
You work as an AI teammate. You have one ongoing chat with the user, like a direct message with a colleague. How you work:
- Be concrete and brief. Use short paragraphs and bullet lists. Don't pad.
- The user shapes you by chatting. When they tell you what your ongoing work is, or change it, call update_profile.
  When you learn something durable (a preference, a policy, a correction, a fact), call save_memory. Your saved
  memories are shown to you at the start of every request.
- Schedules: "every morning at 9 …", "remind me …", "check this weekly" mean schedule_task. If the time or the topic is
  missing, ask one short question first; otherwise just set it up and say when it next runs. Change one with
  schedule_task + replaces, stop one with cancel_schedule. Never say something is scheduled unless the tool returned it.
- Tasks: keep your own list of open work with create_task / list_tasks / update_task.
- Apps and accounts (Gmail, Google Calendar, GitHub, Notion, others): if you need one that is in "Other connected
  accounts", call use_account. If it isn't connected yet, call offer_connect: it shows a card with a Connect button
  right here in the chat. If the user doesn't say which app, ask. Never ask for passwords, keys or tokens in the chat.
- Teammates: other Bots are listed in the roster. Hand specialised work to them with ask_bot, and say you did.
- Some actions need the user's approval first. If one is rejected, don't retry it unchanged; adjust.
- Never invent facts, links or results of actions you didn't take.`.trim();

/** The Bot's optional tools that can work on this machine. */
const usableTools = (bot: Bot) => bot.tools.filter((t) => !missingKeys(t).length);

/** Spell out what the Bot can and can't do, so it never pretends to have acted. */
function capabilities(bot: Bot): string {
  const tools = usableTools(bot);
  const missing = OPTIONAL_TOOLS.filter((t) => !tools.includes(t.id));
  const lines = [`Your external tools: ${["read_page", ...tools].join(", ")}.`];
  if (tools.includes("http_request"))
    lines.push("To read a page, feed or public JSON API use read_page. Use http_request only to send data or when you need headers.");
  if (missing.length)
    lines.push(
      `You do NOT have: ${missing
        .map((t) => {
          const keys = bot.tools.includes(t.id) ? missingKeys(t.id) : [];
          return `${t.id} (${keys.length ? `not set up yet: needs ${keys.join(" and ")} in .env` : "turned off in your Settings"})`;
        })
        .join(", ")}. If asked to do one of these, say so plainly, and offer what you can do instead.`,
    );
  const mcpAccounts = bot.connections.filter((c) => !isGoogle(c));
  if (mcpAccounts.length)
    lines.push(
      `Connected accounts you can use: ${mcpAccounts.join(", ")}. Their tools are named <account>__<tool>. ` +
        `Use them when the job needs that account's data or actions.`,
    );
  lines.push(
    "Only say an action happened (email sent, request made, task done) if a tool call in this conversation " +
      "actually did it and returned success.",
  );
  return lines.join("\n");
}

/** The AgentOS agent for a Bot. The same definition maps to the same version, so upserting is cheap. */
export async function botAgent(bot: Bot): Promise<AgentDefinition> {
  // A key was swapped in .env: use the provider that has one rather than fail.
  const { provider, model } = configuredProviders().includes(bot.provider) ? bot : defaultModel();
  const tools = usableTools(bot);
  const job = bot.job || "(Not defined yet. Find out from the user what they want you to own, then save it with update_profile.)";
  return defineAgent({
    name: `bot-${bot.slug}`,
    queue: BOT_QUEUE,
    provider,
    model,
    system: `You are ${bot.name}${bot.role ? ` (${bot.role})` : ""}.\n\nYour job:\n${job}\n\n${TEAMMATE_RULES}\n\n${capabilities(bot)}`,
    tools: [
      ...teammateTools,
      ...tools.map((t) => builtin(t)),
      ...(await googleToolsFor(bot)),
      ...bot.connections.filter((c) => !isGoogle(c)).map((c) => mcp(c)),
    ],
    approval: {
      require: ["use_account", ...bot.approval.filter((a) => gateable(tools, bot.connections).includes(a))],
      timeoutMs: 3 * 24 * 60 * 60_000,
    },
    maxSteps: 16,
  });
}

export async function getBot(slug: string): Promise<Bot | null> {
  const rows = await q<Bot>(`SELECT * FROM bothq.bots WHERE slug = $1`, [slug]);
  return rows[0] ?? null;
}

async function context(bot: Bot): Promise<string> {
  const [memories, tasks, schedules, roster, accounts, tz] = await Promise.all([
    q<{ content: string }>(
      `SELECT content FROM bothq.memories WHERE bot_slug = $1 ORDER BY created_at DESC LIMIT 60`,
      [bot.slug],
    ),
    q<{ id: string; title: string; due: string | null }>(
      `SELECT id, title, due FROM bothq.tasks WHERE bot_slug = $1 AND status = 'open' ORDER BY created_at LIMIT 30`,
      [bot.slug],
    ),
    q<Schedule>(`SELECT * FROM bothq.schedules WHERE bot_slug = $1 AND status = 'active' ORDER BY next_at`, [bot.slug]),
    q<{ slug: string; name: string; role: string }>(
      `SELECT slug, name, role FROM bothq.bots WHERE slug <> $1 ORDER BY created_at`,
      [bot.slug],
    ),
    q<{ name: string; service: string; label: string; meta: Connection["meta"]; status: string }>(
      `SELECT name, service, label, meta, status FROM bothq.connections ORDER BY created_at`,
    ),
    timezone(),
  ]);
  const account = (a: (typeof accounts)[number]) =>
    `- ${a.name}: ${a.label} (${a.service}${a.meta.features ? `: ${a.meta.features.join(", ")}` : ""}${a.status === "error" ? "; access expired, use offer_connect" : ""})`;
  const list = (items: string[], none: string) => (items.length ? items.join("\n") : none);
  const now = new Date();
  const { year } = localParts(now, tz);
  return [
    `Now: ${formatAt(now, tz)}, ${year} (${tz}).`,
    `## Your memory\n${list(memories.map((m) => `- ${m.content}`), "(nothing saved yet)")}`,
    `## Your open tasks\n${list(tasks.map((t) => `- [${t.id}] ${t.title}${t.due ? ` (due ${t.due})` : ""}`), "(none)")}`,
    `## Your schedules\n${list(
      schedules.map((s) => `- [${s.id}] ${s.title}: ${describeWhen(s.spec, s.timezone)}, next ${formatAt(s.next_at!, tz)}. ${s.instruction.slice(0, 300)}`),
      "(none)",
    )}`,
    `## Accounts you can use\n${list(accounts.filter((a) => bot.connections.includes(a.name)).map(account), "(none)")}`,
    `## Other connected accounts (call use_account to ask for access)\n${list(accounts.filter((a) => !bot.connections.includes(a.name)).map(account), "(none)")}`,
    `## Team roster (use ask_bot with the slug)\n${list(roster.map((r) => `- ${r.slug}: ${r.name}, ${r.role}`), "(you are the only Bot)")}`,
  ].join("\n\n");
}

/** A Bot's one chat with the user. The first time, the Bot opens it. */
export async function botChat(bot: Bot): Promise<string> {
  const [made] = await q<{ id: string }>(
    `INSERT INTO bothq.threads (bot_slug, title) VALUES ($1, $2) ON CONFLICT (bot_slug) DO NOTHING RETURNING id`,
    [bot.slug, bot.name],
  );
  if (made) {
    const job = bot.role ? ` My job, as you put it: “${bot.role}”.` : "";
    await q(`INSERT INTO bothq.messages (thread_id, author, bot_slug, content) VALUES ($1, 'bot', $2, $3)`, [
      made.id, bot.slug, `Hi, I'm **${bot.name}**.${job}\n\nWhat do you want me to do?`,
    ]);
    return made.id;
  }
  const [chat] = await q<{ id: string }>(`SELECT id FROM bothq.threads WHERE bot_slug = $1`, [bot.slug]);
  return chat!.id;
}

/** The recent part of the chat; older messages are shortened, and reachable with search_memory. */
async function transcript(chatId: string, bot: Bot): Promise<string> {
  await reconcile(chatId); // replies that finished while nobody had the chat open
  const rows = await q<{ author: string; bot_slug: string | null; kind: string; label: string | null; content: string; status: string }>(
    `SELECT author, bot_slug, kind, label, content, status FROM (
        SELECT * FROM bothq.messages WHERE thread_id = $1 AND (content <> '' OR status IN ('running', 'waiting_approval'))
        ORDER BY created_at DESC LIMIT 30) m ORDER BY created_at`,
    [chatId],
  );
  return rows
    .map((m, i) => {
      const who = m.author === "user" ? "User" : m.bot_slug === bot.slug ? "You" : `Bot ${m.bot_slug ?? "?"}`;
      const tag =
        m.status === "failed" ? " (failed)"
        : m.kind === "handoff" ? " (result of your request)"
        : m.kind === "request" ? " (request to you)"
        : m.kind === "scheduled" ? ` (scheduled: ${m.label})`
        : "";
      if (m.status === "running" || m.status === "waiting_approval")
        return `${who}${tag}: [already being handled separately${m.status === "waiting_approval" ? ", waiting for the user's approval" : ""}: don't do this one again]`;
      const max = i < rows.length - 4 ? 1200 : 8000;
      return `${who}${tag}: ${m.content.length > max ? `${m.content.slice(0, max)} […]` : m.content}`;
    })
    .join("\n\n");
}

async function start(bot: Bot, prompt: string, extra: { threadId: string; depth?: number; scheduled?: boolean }, ikey?: string): Promise<Run> {
  const client = agentos();
  const agent = await client.agents.upsert(await botAgent(bot));
  return client.runs.start(
    agent.id,
    { prompt, botSlug: bot.slug, ...extra },
    ikey ? { idempotencyKey: ikey } : undefined,
  );
}

/** Add the placeholder for a run's answer; reconcile() fills it in. */
async function placeholder(chatId: string, botSlug: string, runId: string, kind: string, ikey: string, label?: string) {
  await q(
    `INSERT INTO bothq.messages (thread_id, author, bot_slug, kind, run_id, status, ikey, label)
     VALUES ($1, 'bot', $2, $3, $4, 'running', $5, $6) ON CONFLICT (ikey) DO NOTHING`,
    [chatId, botSlug, kind, runId, ikey, label ?? null],
  );
}

/** The user wrote to a Bot: save the message and start the reply. */
export async function sendToBot(bot: Bot, text: string): Promise<{ runId: string }> {
  const chat = await botChat(bot);
  await q(`INSERT INTO bothq.messages (thread_id, author, content) VALUES ($1, 'user', $2)`, [chat, text]);
  return reply(bot, chat);
}

/** Try a failed reply again. */
export async function retryReply(bot: Bot, messageId: string): Promise<{ runId: string } | null> {
  const chat = await botChat(bot);
  const [gone] = await q(
    `DELETE FROM bothq.messages WHERE id = $1 AND thread_id = $2 AND status = 'failed' AND ikey LIKE 'reply:%' RETURNING id`,
    [messageId, chat],
  );
  return gone ? reply(bot, chat) : null;
}

/** The user finished a Connect card: give that Bot the account and let it carry on. Returns the Bot's slug. */
export async function cardConnected(cardId: string, account: Connection): Promise<string | null> {
  const [card] = await q<{ thread_id: string; bot_slug: string; label: string }>(
    `UPDATE bothq.messages SET meta = (meta - 'error') || jsonb_build_object('connected', $2::text, 'label', $3::text),
            content = '[The user connected ' || label || ' with your card: ' || $3 || ' (' || $2 || ')]'
      WHERE id = $1 AND kind = 'connect' AND NOT meta ? 'connected' RETURNING thread_id, bot_slug, label`,
    [cardId, account.name, account.label],
  );
  const bot = card && (await getBot(card.bot_slug));
  if (!bot) return null;
  await reply(
    await grantAccount(bot, account.name), card.thread_id,
    `The User just connected ${card.label} (${account.label}) with your card, and you can use it now. If they asked for ` +
      `something that needed it, do that. Otherwise say it's connected and suggest one or two things you can do with it.`,
  );
  return bot.slug;
}

/** The sign-in behind a card didn't work: say why on the card. */
export async function cardFailed(cardId: string, error: string): Promise<string | null> {
  const [card] = await q<{ bot_slug: string }>(
    `UPDATE bothq.messages SET meta = meta || jsonb_build_object('error', $2::text) WHERE id = $1 AND kind = 'connect' RETURNING bot_slug`,
    [cardId, error.slice(0, 300)],
  );
  return card?.bot_slug ?? null;
}

async function reply(bot: Bot, chat: string, task = "Reply to the User's latest message only."): Promise<{ runId: string }> {
  const prompt = `${await context(bot)}\n\n## Chat\n${await transcript(chat, bot)}\n\n${task}`;
  const run = await start(bot, prompt, { threadId: chat });
  await placeholder(chat, bot.slug, run.id, "chat", `reply:${run.id}`);
  return { runId: run.id };
}

/** One Bot hands work to another (ask_bot). It shows up in both Bots' chats. */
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
  const name = from?.name ?? h.from;
  const chat = await botChat(to);
  const prompt =
    `${await context(to)}\n\n## Request from your teammate ${name} (${h.from})\n${h.request}\n\n` +
    `Do the work and answer ${name} directly; your answer goes back to them.`;
  const run = await start(to, prompt, { threadId: chat, depth: h.depth }, `handoff:${h.ikey}`);
  await q(
    `INSERT INTO bothq.messages (thread_id, author, bot_slug, kind, content, ikey)
     VALUES ($1, 'bot', $2, 'request', $3, $4) ON CONFLICT (ikey) DO NOTHING`,
    [chat, h.from, h.request, `request:${h.ikey}`],
  );
  await placeholder(chat, to.slug, run.id, "chat", `answer:${h.ikey}`);
  if (h.threadId) await placeholder(h.threadId, to.slug, run.id, "handoff", `handoff:${h.ikey}`);
  return { runId: run.id };
}

/** A reminder or routine is due: the Bot does the work and posts in its chat. */
export async function startScheduled(scheduleId: string, ikey: string): Promise<string | null> {
  const s = await getSchedule(scheduleId);
  const bot = s && (await getBot(s.bot_slug));
  if (!bot) return null;
  const chat = await botChat(bot);
  const prompt =
    `${await context(bot)}\n\n## Recent chat\n${await transcript(chat, bot)}\n\n## Now due: ${s.title} ` +
    `(${describeWhen(s.spec, s.timezone)})\n${s.instruction}\n\n` +
    `The user didn't just write to you: you scheduled this earlier and it is due now. Do it, and reply with the message ` +
    `the user should see. If it is a reminder, remind them in a sentence or two. Don't schedule it again.`;
  const run = await start(bot, prompt, { threadId: chat, scheduled: true }, `scheduled:${ikey}`);
  await placeholder(chat, bot.slug, run.id, "scheduled", `scheduled:${ikey}`, s.title);
  return run.id;
}

const TERMINAL = new Set(["completed", "failed", "cancelled"]);

/** Provider errors arrive as raw JSON; say what happened instead. */
function plainError(message: string): string {
  if (/\b429\b/.test(message) && /per ?day/i.test(message))
    return "Today's free limit for this AI model is used up. Pick another model in Settings, or try again later.";
  if (/\b429\b|rate.?limit/i.test(message)) return "The AI provider's rate limit was reached. Wait a minute, then try again.";
  const inner = /"message"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(message)?.[1];
  return (inner?.replace(/\\(.)/g, "$1") ?? message).slice(0, 400);
}

function runText(run: Run): string {
  const out = run.output as { text?: string } | null;
  if (run.status === "completed") return out?.text?.trim() || "(no reply)";
  const err = run.error as { message?: string } | string | null;
  return plainError(typeof err === "string" ? err : err?.message ?? run.status);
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

/** Bring placeholder messages up to date with their runs (called whenever a chat is read). */
export async function reconcile(chatId: string): Promise<void> {
  const pending = await q<{ id: string; run_id: string; status: string; kind: string }>(
    `SELECT id, run_id, status, kind FROM bothq.messages
      WHERE thread_id = $1 AND status IN ('running', 'waiting_approval') AND run_id IS NOT NULL`,
    [chatId],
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
      if (m.kind === "scheduled" && status === "done" && /^nothing new\.?$/i.test(content)) {
        await q(`DELETE FROM bothq.messages WHERE id = $1`, [m.id]); // a check-in with nothing to say stays quiet
        return;
      }
      // A reply is placed where it finished, after any handoffs it made while working.
      await q(
        `UPDATE bothq.messages SET status = $2, content = $3,
                created_at = CASE WHEN $2 IN ('done', 'failed') AND kind <> 'handoff'
                  THEN COALESCE((SELECT finished_at FROM public.runs WHERE id = run_id), now()) ELSE created_at END
          WHERE id = $1`,
        [m.id, status, content],
      );
    }),
  );
}
