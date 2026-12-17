// "Bots take initiative": a durable check-in loop per Bot, built on AgentOS workflows.
// Each run sleeps (parked in Postgres, no process waiting), starts one check-in, then
// starts the next run. Changing or turning off the schedule bumps checkin_gen, which
// makes older loops stop at their next wake-up.
import { defineWorkflow } from "@paribeshn/agentos-worker";
import { agentos, BOT_QUEUE } from "./client";
import { getBot, startCheckin, type CheckinInput } from "./runner";

export const checkinLoop = defineWorkflow<CheckinInput>("bot-checkin", async (ctx, input) => {
  const minutes = await ctx.step("schedule", async () => (await getBot(input.slug))?.checkin_minutes ?? null, {
    type: "value",
  });
  if (!minutes) return { stopped: "no schedule" };

  await ctx.sleep("wait", minutes * 60_000);

  const bot = await ctx.step("load-bot", () => getBot(input.slug), { type: "value" });
  if (!bot || !bot.checkin_minutes || bot.checkin_gen !== input.gen) return { stopped: "schedule changed" };

  const runId = await ctx.step("check-in", () => startCheckin(bot, ctx.runId));
  await ctx.step("next", () =>
    agentos().runs.startWorkflow("bot-checkin", input, { queue: BOT_QUEUE, idempotencyKey: `next:${ctx.runId}` }),
  );
  return { checkinRun: runId };
});
