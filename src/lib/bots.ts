// Creating and changing Bots, shared by the API and the Bots' own tools.
import { cleanBotInput, type BotInput } from "./botInput";
import { accountGates, CHECKIN, OPTIONAL_TOOLS, slugify, TEMPLATES, type Bot } from "./catalog";
import { agentos } from "../agentos/client";
import { q } from "./db";
import { createSchedule, timezone } from "./schedules";

/** Keep only accounts that are actually connected (and gates that belong to them). */
async function realConnections(b: BotInput): Promise<BotInput> {
  if (!b.connections.length) return b;
  const rows = await q<{ name: string }>(`SELECT name FROM bothq.connections WHERE name = ANY($1)`, [b.connections]);
  const ok = new Set(rows.map((r) => r.name));
  return {
    ...b,
    connections: b.connections.filter((c) => ok.has(c)),
    approval: b.approval.filter((a) => !a.endsWith(".*") || ok.has(a.slice(0, -2))),
  };
}

/** Hire a Bot from a name and a description; the rest are defaults it can grow out of by chatting. */
export async function createBot(input: { name: string; description: string; template?: string }): Promise<Bot> {
  const t = TEMPLATES.find((x) => x.id === input.template);
  const description = input.description.trim();
  const b = cleanBotInput({
    name: input.name,
    emoji: t?.emoji,
    role: t && description === t.job ? t.role : headline(description),
    job: description,
    tools: t?.tools ?? ["web_search", "send_email"], // it can always read web pages; http_request also sends data
    approval: t?.approval ?? OPTIONAL_TOOLS.filter((x) => x.risky).map((x) => x.id),
    template: t?.id,
  });
  if (!b.name) throw new Error("name is required");
  const base = slugify(b.name) || "bot";
  const taken = new Set(
    (await q<{ slug: string }>(`SELECT slug FROM bothq.bots WHERE slug LIKE $1`, [`${base}%`])).map((r) => r.slug),
  );
  let slug = base;
  for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`;
  const [bot] = await q<Bot>(
    `INSERT INTO bothq.bots (slug, name, emoji, role, job, provider, model, tools, approval, template)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [slug, b.name, b.emoji, b.role, b.job, b.provider, b.model, b.tools, b.approval, b.template],
  );
  if (t?.checkin_minutes)
    await createSchedule(slug, {
      title: "Check-in",
      instruction: CHECKIN,
      spec: { repeat: "interval", minutes: t.checkin_minutes },
      timezone: await timezone(),
    }, `checkin:${slug}:${bot!.created_at}`);
  return bot!;
}

/** The first sentence, short enough for the sidebar. */
function headline(text: string): string {
  const first = text.split(/(?<=[.!?])\s|\n/)[0]!.replace(/[.\s]+$/, "");
  return first.length > 80 ? `${first.slice(0, 79).trimEnd()}…` : first;
}

/** Apply a partial change. */
export async function updateBot(old: Bot, patch: Record<string, unknown>): Promise<Bot> {
  const b = await realConnections(cleanBotInput({ ...old, ...patch }));
  const [bot] = await q<Bot>(
    `UPDATE bothq.bots SET name=$2, emoji=$3, role=$4, job=$5, provider=$6, model=$7, tools=$8, approval=$9,
            connections=$10 WHERE slug=$1 RETURNING *`,
    [old.slug, b.name || old.name, b.emoji, b.role, b.job || old.job, b.provider, b.model, b.tools, b.approval, b.connections],
  );
  return bot!;
}

/** Let a Bot use an account, asking first before its actions until the user relaxes that in Settings. */
export async function grantAccount(bot: Bot, name: string): Promise<Bot> {
  if (bot.connections.includes(name)) return bot;
  return updateBot(bot, { connections: [...bot.connections, name], approval: [...bot.approval, ...accountGates(name)] });
}

/** Remove a Bot with its chat, memory and schedules, and stop what it was doing or waiting to do. */
export async function removeBot(slug: string): Promise<void> {
  await q(`DELETE FROM bothq.bots WHERE slug = $1`, [slug]);
  const runs = await q<{ id: string }>(
    `SELECT id FROM public.runs WHERE input->>'botSlug' = $1 AND status NOT IN ('completed', 'failed', 'cancelled')`, [slug],
  );
  await Promise.all(runs.map((r) => agentos().runs.cancel(r.id).catch(() => null)));
}
