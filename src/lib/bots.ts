// Creating Bots, shared by the API (hire form) and the Bot Builder's create_bot tool.
import { scheduleCheckins } from "../agentos/runner";
import type { BotInput } from "./botInput";
import { slugify, type Bot } from "./catalog";
import { q } from "./db";

export async function createBot(b: BotInput): Promise<Bot> {
  if (!b.name || !b.job) throw new Error("name and job are required");
  const base = slugify(b.name) || "bot";
  const taken = new Set(
    (await q<{ slug: string }>(`SELECT slug FROM bothq.bots WHERE slug LIKE $1`, [`${base}%`])).map((r) => r.slug),
  );
  let slug = base;
  for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`;
  const [bot] = await q<Bot>(
    `INSERT INTO bothq.bots (slug, name, emoji, role, job, provider, model, tools, approval, template, checkin_minutes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [slug, b.name, b.emoji, b.role, b.job, b.provider, b.model, b.tools, b.approval, b.template, b.checkin_minutes],
  );
  if (bot!.checkin_minutes) await scheduleCheckins(slug, bot!.checkin_gen);
  return bot!;
}
