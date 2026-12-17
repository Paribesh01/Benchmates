// Tools of the Bot Builder: it creates and changes Bots while chatting with the user.
import { defineTool, z } from "@paribeshn/agentos";
import { OPTIONAL_TOOLS } from "../lib/catalog";
import { q } from "../lib/db";

const toolIds = OPTIONAL_TOOLS.map((t) => t.id) as [string, ...string[]];

const botFields = {
  name: z.string().min(2).max(60).describe("Short name, e.g. 'Invoice Bot'"),
  emoji: z.string().max(8).describe("One emoji"),
  role: z.string().max(120).describe("One line shown to the team, e.g. 'Matches invoices to POs'"),
  job: z
    .string()
    .min(40)
    .max(4000)
    .describe("Instructions to the Bot in second person ('You ...'): what it owns, how it works, what good looks like"),
  tools: z.array(z.enum(toolIds)).describe("External tools it needs"),
  connections: z
    .array(z.string())
    .describe("Connected accounts (names from the context) the Bot may use, e.g. ['github']"),
  approval: z
    .array(z.string())
    .describe("Tools that need the user's approval before each use; '<account>.*' gates every action of an account"),
  checkin_minutes: z.number().int().nullable().describe("Proactive check-in interval in minutes: 60 (hourly), 240, 1440 (daily), 10080 (weekly), or null for off"),
};

export const createBotTool = defineTool({
  name: "create_bot",
  description: "Create (hire) a new Bot. Only call this after the user agreed to your proposal.",
  input: z.object(botFields),
  run: async (input, ctx) => {
    const [{ cleanBotInput }, { createBot }] = await Promise.all([import("../lib/botInput"), import("../lib/bots")]);
    const bot = await createBot(cleanBotInput({ ...input, template: "builder" }), ctx.idempotencyKey);
    return { created: bot.slug, name: bot.name, link: `/bots/${bot.slug}`, tools: bot.tools, approval: bot.approval };
  },
});

export const updateBotTool = defineTool({
  name: "update_bot",
  description: "Change an existing Bot (by slug). Only pass the fields that change. Confirm with the user first.",
  input: z.object({ slug: z.string(), ...Object.fromEntries(Object.entries(botFields).map(([k, v]) => [k, v.optional()])) }),
  run: async ({ slug, ...patch }) => {
    const [{ getBot }, { updateBot }] = await Promise.all([import("./runner"), import("../lib/bots")]);
    const old = await getBot(slug);
    if (!old || old.system) return { error: `No Bot "${slug}".` };
    const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    const bot = await updateBot(old, clean);
    return { updated: bot.slug, link: `/bots/${bot.slug}` };
  },
});

export const listBotsTool = defineTool({
  name: "list_bots",
  description: "List the team's Bots with their role, job, tools and approval gates.",
  input: z.object({}),
  run: async () =>
    q(`SELECT slug, name, role, job, tools, approval, checkin_minutes FROM bothq.bots WHERE NOT system ORDER BY created_at`),
});

export const builderTools = [createBotTool, updateBotTool, listBotsTool];
