// Creating and changing Bots, shared by the API (hire form, settings) and the Bot Builder's tools.
import { scheduleCheckins } from "../agentos/runner";
import { cleanBotInput, type BotInput } from "./botInput";
import { BUILDER_SLUG, slugify, type Bot } from "./catalog";
import { q } from "./db";
import { configuredProviders, defaultModel } from "./providers";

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

export async function createBot(input: BotInput, ikey?: string): Promise<Bot> {
  const b = await realConnections(input);
  if (!b.name || !b.job) throw new Error("name and job are required");
  if (ikey) {
    const [existing] = await q<Bot>(`SELECT * FROM bothq.bots WHERE ikey = $1`, [ikey]);
    if (existing) return existing; // the same tool call ran twice (retry / crash recovery)
  }
  const base = slugify(b.name) || "bot";
  const taken = new Set(
    (await q<{ slug: string }>(`SELECT slug FROM bothq.bots WHERE slug LIKE $1`, [`${base}%`])).map((r) => r.slug),
  );
  let slug = base === BUILDER_SLUG ? `${base}-bot` : base;
  for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`;
  const [bot] = await q<Bot>(
    `INSERT INTO bothq.bots (slug, name, emoji, role, job, provider, model, tools, approval, template, checkin_minutes, ikey, connections)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
    [slug, b.name, b.emoji, b.role, b.job, b.provider, b.model, b.tools, b.approval, b.template, b.checkin_minutes, ikey ?? null,
     b.connections],
  );
  if (bot!.checkin_minutes) await scheduleCheckins(slug, bot!.checkin_gen);
  return bot!;
}

/** Apply a partial change; a changed check-in schedule restarts the check-in loop. */
export async function updateBot(old: Bot, patch: Record<string, unknown>): Promise<Bot> {
  const b = await realConnections(cleanBotInput({ ...old, ...patch }));
  const scheduleChanged = b.checkin_minutes !== old.checkin_minutes;
  const [bot] = await q<Bot>(
    `UPDATE bothq.bots SET name=$2, emoji=$3, role=$4, job=$5, provider=$6, model=$7, tools=$8, approval=$9,
            checkin_minutes=$10, checkin_gen = checkin_gen + $11, connections=$12 WHERE slug=$1 RETURNING *`,
    [old.slug, b.name || old.name, b.emoji, b.role, b.job || old.job, b.provider, b.model, b.tools, b.approval,
     b.checkin_minutes, scheduleChanged ? 1 : 0, b.connections],
  );
  if (scheduleChanged && bot!.checkin_minutes) await scheduleCheckins(old.slug, bot!.checkin_gen);
  return bot!;
}

/** Make sure the Bot Builder exists and runs on a provider that has a key. */
export async function ensureBuilder(): Promise<void> {
  const { provider, model } = defaultModel();
  await q(
    `INSERT INTO bothq.bots (slug, name, emoji, role, job, provider, model, system)
     VALUES ($1, 'Bot Builder', '✨', 'Creates new Bots with you', 'Help the team hire new Bots.', $2, $3, true)
     ON CONFLICT (slug) DO NOTHING`,
    [BUILDER_SLUG, provider, model],
  );
  const configured = configuredProviders();
  if (configured.length)
    await q(`UPDATE bothq.bots SET provider = $2, model = $3 WHERE slug = $1 AND NOT (provider = ANY($4))`, [
      BUILDER_SLUG, provider, model, configured,
    ]);
}
