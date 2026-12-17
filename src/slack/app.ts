// Optional: talk to your Bots from Slack (Socket Mode, no public URL needed).
//   npm run slack
// Mention the app, optionally naming a Bot first:  "@Bot HQ sales-outbound: research Acme"
// Without a name, SLACK_DEFAULT_BOT answers. Each Slack thread maps to one Bot HQ thread,
// so the Bot keeps the conversation context, and approvals link back to Bot HQ.
import { App } from "@slack/bolt";
import { getBot, replyInThread, waitForRun } from "../agentos/runner";
import { q, ready } from "../lib/db";

const appUrl = process.env.APP_URL ?? "http://localhost:3000";
if (!process.env.SLACK_BOT_TOKEN || !process.env.SLACK_APP_TOKEN) {
  console.error("Set SLACK_BOT_TOKEN and SLACK_APP_TOKEN in .env (Socket Mode app with app_mentions:read, chat:write, im:history).");
  process.exit(1);
}
const app = new App({ token: process.env.SLACK_BOT_TOKEN, appToken: process.env.SLACK_APP_TOKEN, socketMode: true });

async function pickBot(text: string) {
  const m = text.match(/^\s*([a-z0-9-]+)\s*[:,]\s*([\s\S]*)$/i);
  if (m) {
    const bot = await getBot(m[1]!.toLowerCase());
    if (bot) return { bot, text: m[2]!.trim() };
  }
  const bot = await getBot(process.env.SLACK_DEFAULT_BOT ?? "");
  return bot ? { bot, text: text.trim() } : null;
}

async function handle(channel: string, threadTs: string, raw: string, say: (m: { text: string; thread_ts: string }) => Promise<unknown>) {
  const text = raw.replace(/<@[A-Z0-9]+>/g, "").trim();
  if (!text) return;
  const external = `slack:${channel}:${threadTs}`;
  const existing = await q<{ id: string; bot_slug: string }>(`SELECT id, bot_slug FROM bothq.threads WHERE external_id = $1`, [external]);
  let threadId = existing[0]?.id;
  let bot = existing[0] ? await getBot(existing[0].bot_slug) : null;
  let body = text;
  if (!bot) {
    const picked = await pickBot(text);
    if (!picked) {
      await say({ text: "Which Bot? Start with its slug, like `support: …`, or set SLACK_DEFAULT_BOT.", thread_ts: threadTs });
      return;
    }
    bot = picked.bot;
    body = picked.text;
    const [t] = await q<{ id: string }>(
      `INSERT INTO bothq.threads (bot_slug, title, kind, external_id) VALUES ($1, $2, 'slack', $3) RETURNING id`,
      [bot.slug, `Slack: ${body.slice(0, 60)}`, external],
    );
    threadId = t!.id;
  }
  await q(`INSERT INTO bothq.messages (thread_id, author, content) VALUES ($1, 'user', $2)`, [threadId, body]);
  const { runId } = await replyInThread(bot, threadId!);

  let warned = false;
  const deadline = Date.now() + 3 * 24 * 3600_000;
  for (;;) {
    const r = await waitForRun(runId, 20_000);
    if (r.status !== "timeout") {
      await say({ text: r.status === "completed" ? r.text : `${bot.emoji} I couldn't finish: ${r.text}`, thread_ts: threadTs });
      return;
    }
    if (r.text.includes("waiting_approval") && !warned) {
      warned = true;
      await say({ text: `${bot.emoji} ${bot.name} needs an approval before continuing: ${appUrl}/bots/${bot.slug}/${threadId}`, thread_ts: threadTs });
    }
    if (Date.now() > deadline) return;
  }
}

app.event("app_mention", async ({ event, say }) => {
  await handle(event.channel, event.thread_ts ?? event.ts, event.text, say);
});

app.message(async ({ message, say }) => {
  if (message.channel_type !== "im" || message.subtype || !("text" in message) || !message.text) return;
  await handle(message.channel, message.thread_ts ?? message.ts, message.text, say);
});

ready()
  .then(() => app.start())
  .then(() => console.log("Bot HQ Slack adapter connected (Socket Mode)"))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
