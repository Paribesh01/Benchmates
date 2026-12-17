// Optional: talk to your Bots from Slack (Socket Mode, no public URL needed).
//   npm run slack
// Mention the app, optionally naming a Bot first:  "@Bot HQ sales-outbound: research Acme"
// Without a name, SLACK_DEFAULT_BOT answers. A Slack thread stays with its Bot, and the messages land in
// that Bot's one chat in the app, where approvals are given.
import { App } from "@slack/bolt";
import { getBot, sendToBot, waitForRun } from "../agentos/runner";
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
  const key = `${channel}:${threadTs}`;
  const [known] = await q<{ bot_slug: string }>(`SELECT bot_slug FROM bothq.slack_threads WHERE key = $1`, [key]);
  let bot = known ? await getBot(known.bot_slug) : null;
  let body = text;
  if (!bot) {
    const picked = await pickBot(text);
    if (!picked) {
      await say({ text: "Which Bot? Start with its slug, like `support: …`, or set SLACK_DEFAULT_BOT.", thread_ts: threadTs });
      return;
    }
    bot = picked.bot;
    body = picked.text;
    await q(`INSERT INTO bothq.slack_threads (key, bot_slug) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING`, [key, bot.slug]);
  }
  if (!body) return;
  const { runId } = await sendToBot(bot, body);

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
      await say({ text: `${bot.emoji} ${bot.name} needs an approval before continuing: ${appUrl}/bots/${bot.slug}`, thread_ts: threadTs });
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
