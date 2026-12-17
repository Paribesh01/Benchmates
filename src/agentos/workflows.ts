// Routines: each run sleeps until its time (parked in Postgres, no process waiting), starts the Bot's
// work, then parks the next run. Cancelled or replaced schedules stop at their wake-up.
import { defineWorkflow } from "@paribeshn/agentos-worker";
import { advance, getSchedule, type ScheduleInput } from "../lib/schedules";
import { startScheduled } from "./runner";

export const scheduleRun = defineWorkflow<ScheduleInput>("bot-schedule", async (ctx, { id, at }) => {
  const ms = await ctx.step("time-left", async () => Math.max(0, Date.parse(at) - Date.now()), { type: "value" });
  if (ms > 0) await ctx.sleep("wait", ms);

  const due = await ctx.step("still-wanted", async () => {
    const s = await getSchedule(id);
    return Boolean(s && s.status === "active" && new Date(s.next_at!).toISOString() === at);
  }, { type: "value" });
  if (!due) return { stopped: "cancelled or changed" };

  const runId = await ctx.step("run", () => startScheduled(id, `${id}:${at}`));
  await ctx.step("next", () => advance(id, at));
  return { runId };
});
