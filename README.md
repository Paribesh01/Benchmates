# Bot HQ: AI teammates on AgentOS

A self-hosted "AI teammates" app in the spirit of Grok Bot. Press **+**, give a bot a name and a description, and shape the rest by chatting. One bot is one ongoing chat, like a direct message with a colleague. Each bot:

- **remembers** its job, your preferences and what you teach it,
- **runs routines and reminders** you ask for in the chat ("every morning at 9, send me a summary of AI news"), and posts the result in the same chat,
- **keeps a task list** of the follow-ups it owns,
- **hands work to other bots**; the hand-off shows up in both chats,
- **connects your apps right in the chat**: ask for Gmail, Google Calendar, GitHub, Notion or any MCP server and a card with a Connect button appears; the bot then carries on with what you asked,
- **asks before risky actions** such as sending email; approve, edit or reject in the chat or in the Approvals inbox,
- **works from Slack** too (optional adapter, not tested yet).

Everything a bot does runs on [AgentOS](https://github.com/Paribesh01/AgentOS) through `@paribeshn/agentos` and `@paribeshn/agentos-worker`. Every LLM call and tool call is a durable step, so a run survives worker crashes and an approval can wait for days without holding a process. The AgentOS dashboard (http://localhost:3100) shows every step and its cost.

## How it maps onto AgentOS

| Bot HQ concept | AgentOS piece |
| --- | --- |
| A Bot | An agent `bot-<slug>` on queue `bots` (`defineAgent`, upserted before each run; changing a Bot creates a new version) |
| Memory, tasks, handoff, routines, own profile, reading pages | Custom tools in `src/agentos/tools.ts` (`defineTool`) |
| Web search, HTTP, email | Built-in tools `web_search`, `http_request`, `send_email` |
| "Ask me first before…" | `approval.require` on the agent; decided through `client.approvals.decide` |
| Routines and reminders | Durable workflow `bot-schedule` (`defineWorkflow` + `ctx.sleep`): sleeps until the time, starts the bot, then parks the next run |
| Connected accounts | MCP servers registered in AgentOS, plus Gmail and Calendar tools in `src/agentos/googleTools.ts`; `use_account` always needs your approval |
| Live "Thinking… / Saved to memory" timeline | `client.runs.stream(runId)`, proxied to the browser as SSE |

AgentOS only passes `input.prompt` to the model, so the app builds each prompt from the Bot's memory, its open tasks, its schedules, the team roster and the recent chat (`src/agentos/runner.ts`). The tools find out which Bot is calling from the run's own input (`botSlug`), not from model-chosen arguments.

App data (bots, chats, memories, tasks, schedules) is stored in the `bothq` schema of the same Postgres database that AgentOS uses. The schema is created automatically on first use.

```
src/
  agentos/
    client.ts     AgentOS client + queue name
    tools.ts      teammate tools (run in the worker)
    runner.ts     Bot -> agent definition, prompt building, start runs, reconcile messages
    workflows.ts  routines and reminders (durable workflow)
    patience.ts   waits out the LLM provider's rate limits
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
4. Open http://localhost:3000, press **+**, and start chatting. The Marketplace has ready-made bots.

### Gmail and Google Calendar (optional)

The Connect card walks you through this once. You can also put the client in `.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

1. In a Google Cloud project, turn on the Gmail API and the Google Calendar API.
2. Fill in the OAuth consent screen and add yourself as a test user.
3. Create an OAuth client of type "Web application" with the redirect URI `http://localhost:3000/api/connections/google/callback` (it follows `APP_URL`).

While the consent screen is in "Testing", Google ends access after 7 days; the bot then shows the Connect card again. Tokens are stored encrypted with `BOTHQ_SECRET`. Sending mail and changing events ask for your approval unless you turn that off in the bot's Settings. After a bot has read mail or calendar, it can't open web pages in the same reply, so a malicious mail can't make it leak what it read.

### Slack (optional)

Create a Slack app with Socket Mode on. It needs the bot scopes `app_mentions:read`, `chat:write` and `im:history`, plus the events `app_mention` and `message.im`. Put `SLACK_BOT_TOKEN` (xoxb-…) and `SLACK_APP_TOKEN` (xapp-…) in `.env`, then:

```bash
npm run slack
```

Mention the app with an optional Bot slug, for example `@Bot HQ sales-outbound: research Acme`. Without a slug, `SLACK_DEFAULT_BOT` answers. A Slack thread stays with its bot, and the messages land in that bot's one chat. If a Bot needs an approval, it posts a link back to Bot HQ.

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| Reply stays at "working…" | `npm run worker` isn't running (runs on queue `bots` wait for it) |
| `LLM provider "anthropic" is not configured` | No model key in `.env` for the worker |
| `connect ECONNREFUSED ...:5544` | AgentOS isn't up, or it was started without `docker-compose.expose.yml` |
| A bot says web search or email isn't set up | `TAVILY_API_KEY`, or `RESEND_API_KEY` + `EMAIL_FROM`, is missing in `.env`. It can still read web pages. |
| "Today's free limit … is used up" | Pick another model in the bot's Settings, or put another provider's key in `.env` and restart both processes. Bots whose provider has no key use the one that has. |
| Replies take up to a minute | The LLM plan's tokens-per-minute limit (8,000 on Groq's free tier). The worker waits and continues. |

## Not built (compared with Grok Bot)

- **A cloud computer per Bot / "teach a task by showing it".** This needs a browser-automation sandbox. The natural next step is an MCP server (for example Playwright MCP) registered in the AgentOS dashboard and added to a Bot as `mcp("playwright")`.
- **Joining meetings** (Meet/Zoom/Teams).
- **Microsoft Teams**: only Slack is wired up. A Teams adapter would follow `src/slack/app.ts`.
- **Accounts and permissions**: this is a single-workspace app with no login. Put it behind your own auth before exposing it.
