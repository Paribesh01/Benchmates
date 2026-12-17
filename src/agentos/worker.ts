// The Bot HQ worker: runs every Bot (queue "bots") with the teammate tools, plus the
// check-in workflow. Run it as its own always-on process; 2+ copies in production.
//   npm run worker
import { startWorker } from "@paribeshn/agentos-worker";
import { ensureBuilder } from "../lib/bots";
import { ready } from "../lib/db";
import { builderTools } from "./builderTools";
import { BOT_QUEUE } from "./client";
import { teammateTools } from "./tools";
import { checkinLoop } from "./workflows";

async function main() {
  await ready(); // create the bothq schema if this is the first start
  await ensureBuilder();

  const worker = await startWorker({
    queues: [BOT_QUEUE],
    tools: [...teammateTools, ...builderTools],
    workflows: [checkinLoop],
    // Handoffs (ask_bot) hold a slot while the other Bot works, so leave headroom.
    concurrency: 12,
  });
  console.log(`Bot HQ worker ${worker.id} listening on: ${worker.queues.join(", ")}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
