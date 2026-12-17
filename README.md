# Bot HQ: AI teammates on AgentOS

A self-hosted "AI teammates" app in the spirit of Grok Bot. You hire Bots from a marketplace or build your own, give each one a job, and work with them in threads. Each Bot:

- **remembers** what the team teaches it (long-term memory you can view, add to and edit),
- **keeps a task list** of the follow-ups it owns,
- **hands work to other Bots** (`ask_bot`), and the handoff shows up in the conversation,
- **takes initiative** with an optional check-in schedule (hourly, every 4h, daily),
- **asks before risky actions**: you choose which tools need a yes (send email, HTTP calls, ...), and approve, edit or reject them inline or in the Approvals inbox,
- **works from Slack** too (optional adapter).

Everything a Bot does runs on [AgentOS](https://github.com/Paribesh01/AgentOS) through `@paribeshn/agentos` and `@paribeshn/agentos-worker`. Every LLM call and tool call is a durable step, so a run survives worker crashes and an approval can wait for days without holding a process. The AgentOS dashboard (http://localhost:3100) shows every step and its cost.

## How it maps onto AgentOS

| Bot HQ concept | AgentOS piece |
| --- | --- |
| A Bot | An agent `bot-<slug>` on queue `bots` (`defineAgent`, upserted before each run; changing a Bot creates a new version) |
| Memory, tasks, handoff | Custom tools `save_memory`, `search_memory`, `create_task`, `list_tasks`, `update_task`, `ask_bot` (`defineTool`, in `src/agentos/tools.ts`) |
| Web search, HTTP, email | Built-in tools `web_search`, `http_request`, `send_email` |
| "Ask me first before…" | `approval.require` on the agent; decided through `client.approvals.decide` |
| Takes initiative | Durable workflow `bot-checkin` (`defineWorkflow` + `ctx.sleep`), which starts one check-in and then schedules the next |
| Live "Thinking… / Saved to memory" timeline | `client.runs.stream(runId)`, proxied to the browser as SSE |

AgentOS only passes `input.prompt` to the model, so the app builds each prompt from the Bot's memory, its open tasks, the team roster and the thread transcript (`src/agentos/runner.ts`). The tools find out which Bot is calling from the run's own input (`botSlug`), not from model-chosen arguments.

App data (Bots, threads, messages, memories, tasks) is stored in the `bothq` schema of the same Postgres database that AgentOS uses. The schema is created automatically on first use.

```
src/
  agentos/
    client.ts     AgentOS client + queue name
    tools.ts      teammate tools (run in the worker)
    runner.ts     Bot -> agent definition, prompt building, start runs, reconcile messages
    workflows.ts  check-in loop (durable workflow)
    worker.ts     startWorker({ queues: ["bots"], tools, workflows })
  app/            Next.js pages + API routes
  components/     UI (sidebar, chat, approvals, tasks, Bot settings)
  slack/app.ts    optional Slack adapter (Socket Mode)
```

## Run it

1. **AgentOS** must be running with Postgres and Redis exposed. On this machine it's set up in `~/newprojects/agentos-runtime`, using the published `ghcr.io/paribesh01/agentos-*` images (see `USE_IN_YOUR_PROJECT.md`, step 1):
   ```bash
   cd ~/newprojects/agentos-runtime
   docker compose -f docker-compose.yml -f docker-compose.expose.yml up -d
   ```
2. **Configure** `.env` (already created from your AgentOS `.env`). Set a model key: `ANTHROPIC_API_KEY`, or another provider's key, and pick that provider in the Bot's settings. For `web_search`, set `TAVILY_API_KEY`. For `send_email`, set `RESEND_API_KEY` and `EMAIL_FROM`.
3. **Start** two processes:
   ```bash
   npm install
   npm run worker   # runs the Bots (keep it running; 2+ copies in production)
   npm run dev      # the app on http://localhost:3000
   ```
4. Open http://localhost:3000, go to **Marketplace**, hire a Bot and give it work.

### Slack (optional)

Create a Slack app with Socket Mode on. It needs the bot scopes `app_mentions:read`, `chat:write` and `im:history`, plus the events `app_mention` and `message.im`. Put `SLACK_BOT_TOKEN` (xoxb-…) and `SLACK_APP_TOKEN` (xapp-…) in `.env`, then:

```bash
npm run slack
```

Mention the app with an optional Bot slug, for example `@Bot HQ sales-outbound: research Acme`. Without a slug, `SLACK_DEFAULT_BOT` answers. Each Slack thread keeps its context. If a Bot needs an approval, it posts a link back to Bot HQ.

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| Reply stays at "working…" | `npm run worker` isn't running (runs on queue `bots` wait for it) |
| `LLM provider "anthropic" is not configured` | No model key in `.env` for the worker |
| `connect ECONNREFUSED ...:5544` | AgentOS isn't up, or it was started without `docker-compose.expose.yml` |
| Web search errors | `TAVILY_API_KEY` is missing in `.env` |

## Not built (compared with Grok Bot)

- **A cloud computer per Bot / "teach a task by showing it".** This needs a browser-automation sandbox. The natural next step is an MCP server (for example Playwright MCP) registered in the AgentOS dashboard and added to a Bot as `mcp("playwright")`.
- **Joining meetings** (Meet/Zoom/Teams).
- **Microsoft Teams**: only Slack is wired up. A Teams adapter would follow `src/slack/app.ts`.
- **Accounts and permissions**: this is a single-workspace app with no login. Put it behind your own auth before exposing it.
