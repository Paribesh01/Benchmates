// The Bot HQ worker: runs every Bot (queue "bots") with the teammate tools, plus the
// workflow behind routines and reminders. Run it as its own always-on process; 2+ copies in production.
//   npm run worker
import { startWorker } from "@paribeshn/agentos-worker";
import { ready } from "../lib/db";
import { armAll } from "../lib/schedules";
import { BOT_QUEUE } from "./client";
import { keepGeminiSignatures } from "./gemini";
import { googleTools } from "./googleTools";
import { waitOutRateLimits } from "./patience";
import { teammateTools } from "./tools";
import { scheduleRun } from "./workflows";

async function main() {
  globalThis.fetch = keepGeminiSignatures(waitOutRateLimits());
  await ready(); // create the bothq schema if this is the first start

  const worker = await startWorker({
    queues: [BOT_QUEUE],
    tools: [...teammateTools, ...googleTools],
    workflows: [scheduleRun],
    // Handoffs (ask_bot) hold a slot while the other Bot works, so leave headroom.
    concurrency: 12,
  });
  await armAll();
  console.log(`Bot HQ worker ${worker.id} listening on: ${worker.queues.join(", ")}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
