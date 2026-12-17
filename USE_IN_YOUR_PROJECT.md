# Using AgentOS in a project

Copy this file into your project (as `AGENTOS.md`, or paste it into the project's `CLAUDE.md`) so the
project's docs and any coding assistant know how AgentOS is used here.

## What AgentOS is

A self-hosted runtime for AI agents. Every step of a run (LLM call, tool call) is saved to Postgres.
If a worker crashes, another worker continues from the last finished step. Risky tools can wait for
a human approval in the dashboard, and the dashboard shows every step, cost and approval.

AgentOS is not a hosted service. You run it yourself:

| Part | Where it comes from | Job |
| --- | --- | --- |
| API, dashboard, Postgres, Redis, stock workers | Docker images `ghcr.io/paribesh01/agentos-*` | The platform |
| `@paribeshn/agentos` (npm) | The SDK | Define agents and tools; start, stream, cancel runs; approvals |
| `@paribeshn/agentos-worker` (npm) | The worker library | Runs your agents **with your own tools** inside your project |

Source and docs: https://github.com/Paribesh01/AgentOS (the full working example is in `examples/support-bot`).

## 1. Run AgentOS (once)

```bash
mkdir agentos && cd agentos
curl -fsSLO https://raw.githubusercontent.com/Paribesh01/AgentOS/main/deploy/docker-compose.yml
curl -fsSLO https://raw.githubusercontent.com/Paribesh01/AgentOS/main/deploy/docker-compose.expose.yml
curl -fsSL https://raw.githubusercontent.com/Paribesh01/AgentOS/main/deploy/.env.example -o .env
# edit .env: POSTGRES_PASSWORD, AGENTOS_API_KEY, ENCRYPTION_KEY (openssl rand -base64 32 for each)
docker compose -f docker-compose.yml -f docker-compose.expose.yml up -d
```

- Dashboard: http://localhost:3100 (approvals happen here). API: http://localhost:4000
- `docker-compose.expose.yml` publishes Postgres on `localhost:5544` and Redis on `localhost:6380`,
  which your own worker needs.
- If all your agents run in your own worker, you can stop the stock workers:
  `docker compose stop worker`.

## 2. Install in your project

```bash
npm install @paribeshn/agentos @paribeshn/agentos-worker
```

`.env` of your project:

```
AGENTOS_URL=http://localhost:4000
AGENTOS_API_KEY=<same as AGENTOS_API_KEY in the AgentOS .env>
DATABASE_URL=postgresql://agentos:<POSTGRES_PASSWORD>@localhost:5544/agentos
REDIS_URL=redis://localhost:6380
ANTHROPIC_API_KEY=<key>   # or OPENAI_API_KEY / GROQ_API_KEY / GEMINI_API_KEY
```

The model key goes in **your worker's** environment, because your worker makes the LLM calls.

## 3. Suggested layout

```
src/agentos/
  tools.ts    your tools (defineTool)
  agents.ts   your agents (defineAgent)
  worker.ts   startWorker(...): a separate, always-on process
  client.ts   new AgentOS(): used by your app to start runs
```

### tools.ts

```ts
import { defineTool, z } from "@paribeshn/agentos";

export const refundOrder = defineTool({
  name: "refund_order", // ^[a-zA-Z0-9_-]{1,64}$, must not clash with a built-in
  description: "Refund an order. Use only for damaged or missing items.", // the model reads this
  input: z.object({ orderId: z.string(), amount: z.number().positive() }),
  run: async ({ orderId, amount }, ctx) => {
    // ctx.idempotencyKey is stable across retries and crash recovery: pass it to the payment API
    return payments.refund({ orderId, amount, idempotencyKey: ctx.idempotencyKey });
  },
});
```

### agents.ts

```ts
import { builtin, defineAgent } from "@paribeshn/agentos";
import { refundOrder } from "./tools.js";

export const supportBot = defineAgent({
  name: "support-bot",
  queue: "support", // only workers listening to "support" run it
  model: "claude-sonnet-5-5", // provider: "openai" | "groq" | "gemini" + that provider's model id
  system: "You are a support agent. Look up the order first. ...",
  tools: [refundOrder, builtin("web_search")],
  approval: { require: ["refund_order"] }, // a human approves in the dashboard first
  maxSteps: 10,
});
```

### worker.ts (run it as its own process, 2+ copies in production)

```ts
import { startWorker } from "@paribeshn/agentos-worker";
import { supportBot } from "./agents.js";
import { refundOrder } from "./tools.js";

await startWorker({
  queues: ["support"],
  agents: [supportBot], // synced to AgentOS on start; a changed definition becomes a new version
  tools: [refundOrder], // every custom tool any agent uses must be listed here
});
```

Run with `node --env-file=.env dist/agentos/worker.js` (or `tsx --env-file=.env src/agentos/worker.ts`).
In production run it like any always-on service (Docker `restart: always`, PM2, a "background worker"
on Railway/Render/Fly) with at least 2 replicas, so one can take over if the other crashes.

### Starting runs from your app (API route, Slack handler, cron, ...)

```ts
import { AgentOS } from "@paribeshn/agentos";
import { supportBot } from "./agentos/agents.js";

const client = new AgentOS(); // reads AGENTOS_URL and AGENTOS_API_KEY

const agent = await client.agents.upsert(supportBot); // same definition = same version, cheap to call
const run = await client.runs.start(agent.id, { prompt: userMessage }, { idempotencyKey: messageId });

for await (const ev of client.runs.stream(run.id)) {
  // run_created, step_started, step_completed, approval_requested, run_completed, run_failed, ...
}
const done = await client.runs.get(run.id); // done.status, (done.output as { text: string }).text
```

## Rules that matter

- **Custom tools need a worker that has their code.** The SDK only sends the agent definition (tool
  names), never the tool's code. Agents with custom tools need their own `queue`, and a worker with
  `startWorker({ queues: [that queue], tools })`. Stock Docker workers only listen to `default`.
- **The model decides which tool to call**, from the tool `description` and the agent's `system`
  prompt. An agent can only call the tools in its own `tools` list.
- **Tools run at least once.** After a crash a tool call can run again. Make side effects idempotent
  with `ctx.idempotencyKey` (send it as the API's Idempotency-Key, or record it and skip duplicates).
- **Approvals hold no process.** A run waiting for approval is parked in Postgres; workers can restart
  or be offline. Approve or reject (optionally editing the arguments) in the dashboard Approvals tab
  or with `client.approvals.decide(id, { decision: "approve" })`.
- **Changing an agent creates a new version.** Runs already started finish on their old version.
- **Built-in tools** (on in every worker): `web_search`, `http_request`, `send_email`,
  `postgres_query`. MCP servers registered in the dashboard: `mcp("github")`.

## Plain durable workflows (no LLM)

```ts
import { defineWorkflow, startWorker } from "@paribeshn/agentos-worker";

const onboarding = defineWorkflow("onboarding", async (ctx, input: { userId: string }) => {
  const account = await ctx.step("create-account", () => billing.createAccount(input.userId));
  await ctx.sleep("wait-a-day", 24 * 60 * 60 * 1000); // parked in Postgres, no process waits
  await ctx.step("welcome-email", () => email.send(account.email));
});

await startWorker({ queues: ["jobs"], workflows: [onboarding] });
// start: await client.runs.startWorkflow("onboarding", { userId: "u_1" }, { queue: "jobs" });
```

Code between steps must be deterministic (use steps for anything random, time-based or external).

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| Run stays `queued` forever | No worker listens to its queue (check the agent's `queue` and `startWorker({ queues })`) |
| `LLM provider "anthropic" is not configured: set ANTHROPIC_API_KEY` | The worker that ran it has no model key |
| `tool X is not registered on this worker` | A worker without that tool claimed the run: put the agent on its own queue |
| `agent "..." uses tools that are not passed to startWorker({ tools })` | Add the tool to `tools` |
| `AgentOS database is not ready ... run its migrations` | Wrong `DATABASE_URL`, or AgentOS hasn't started (the migrate container runs on `up`) |
| 401 from the SDK | `AGENTOS_API_KEY` differs from the one in the AgentOS `.env` |
