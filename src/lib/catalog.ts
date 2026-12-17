// Pure data shared by the browser and the server: the tool catalog and the Bot marketplace.

import type { When } from "./when";

export type Provider = "anthropic" | "openai" | "groq" | "gemini" | "openai-compatible";

export interface Bot {
  slug: string;
  name: string;
  emoji: string;
  role: string;
  job: string;
  provider: Provider;
  model: string;
  tools: string[];
  approval: string[];
  template: string | null;
  connections: string[];
  created_at: string;
}

export type GoogleFeature = "gmail" | "calendar";

/** What the Connect card in a chat can offer. */
export const CONNECTABLE = [
  { id: "gmail", name: "Gmail", icon: "📬", blurb: "Read and search mail, write drafts. Sending asks you first.", service: "google" },
  { id: "calendar", name: "Google Calendar", icon: "📅", blurb: "See your events. Adding or changing one asks you first.", service: "google" },
  { id: "github", name: "GitHub", icon: "🐙", blurb: "Issues, pull requests, repositories and code search.", service: "github" },
  { id: "notion", name: "Notion", icon: "📝", blurb: "Search, read and update pages and databases.", service: "notion" },
  { id: "other", name: "Another app", icon: "🔌", blurb: "Any app with a remote MCP server.", service: "mcp" },
] as const satisfies Array<{ id: string; name: string; icon: string; blurb: string; service: Service["id"] }>;

export type ConnectableId = (typeof CONNECTABLE)[number]["id"];

/** Stored on the chat message that shows a Connect card. */
export interface ConnectCardMeta {
  run: string;
  app: ConnectableId;
  fields?: Record<string, string>;
  connected?: string;
  label?: string;
  error?: string;
}

/** Google actions that change something outside: behind an approval unless the user turns that off. */
export const GOOGLE_GATED = ["gmail_send", "calendar_save", "calendar_delete"];
export const isGoogle = (connection: string) => connection.startsWith("google-");

/** Services the team can connect. Google uses OAuth; the others become MCP servers in AgentOS. */
export interface Service {
  id: "google" | "github" | "notion" | "mcp";
  name: string;
  icon: string;
  blurb: string;
  fields: Array<{ key: string; label: string; placeholder?: string; secret?: boolean; help?: string; optional?: boolean }>;
}

export const SERVICES: Service[] = [
  {
    id: "google",
    name: "Google",
    icon: "📬",
    blurb: "Gmail and Google Calendar: read and search mail, draft and send replies, see and create events.",
    fields: [],
  },
  {
    id: "github",
    name: "GitHub",
    icon: "🐙",
    blurb: "Issues, pull requests, repositories and code search (GitHub's MCP server).",
    fields: [
      {
        key: "token",
        label: "Personal access token",
        secret: true,
        placeholder: "github_pat_…",
        help: "Create one at github.com/settings/personal-access-tokens with the repos and permissions the Bots need.",
      },
    ],
  },
  {
    id: "notion",
    name: "Notion",
    icon: "📝",
    blurb: "Search, read and update pages and databases (Notion's MCP server).",
    fields: [
      {
        key: "token",
        label: "Internal integration secret",
        secret: true,
        placeholder: "ntn_…",
        help: "Create an integration at notion.so/profile/integrations, then share the pages it may use with it.",
      },
    ],
  },
  {
    id: "mcp",
    name: "Any MCP server",
    icon: "🔌",
    blurb: "Connect any service that has a remote MCP server (Linear, Sentry, Stripe, your own…).",
    fields: [
      { key: "name", label: "Name", placeholder: "linear" },
      { key: "url", label: "Server URL", placeholder: "https://mcp.example.com/mcp" },
      { key: "header", label: "Auth header", placeholder: "Authorization: Bearer …", secret: true, optional: true },
    ],
  },
];

export interface Connection {
  name: string;
  service: Service["id"];
  label: string;
  status: "connected" | "error";
  error: string | null;
  meta: { tools?: string[]; features?: GoogleFeature[] };
  created_at: string;
  bots?: string[];
}

/** Work a Bot does on its own, at a set time. */
export interface Schedule {
  id: string;
  bot_slug: string;
  title: string;
  instruction: string;
  spec: When;
  timezone: string;
  next_at: string | null;
  last_at: string | null;
  status: "active" | "done" | "cancelled";
}

/** What a Bot does on a check-in, a routine some marketplace Bots come with. (Used in SQL: no quotes.) */
export const CHECKIN =
  "Look at your job, memory and open tasks. If something useful can be moved forward now, do it with your tools and " +
  "report in 2-5 bullets what you did and what needs a human. If nothing needs attention, reply exactly: Nothing new.";

/** Tools a bot can be given. Teammate tools (memory, tasks, handoff) are always on. */
export const OPTIONAL_TOOLS: Array<{ id: string; label: string; help: string; risky?: boolean }> = [
  { id: "web_search", label: "Web search", help: "Search the web (needs TAVILY_API_KEY on the worker)." },
  { id: "http_request", label: "HTTP requests", help: "Call APIs and send data to other services.", risky: true },
  { id: "send_email", label: "Send email", help: "Send email (needs RESEND_API_KEY + EMAIL_FROM).", risky: true },
];

export const TEAMMATE_TOOLS = [
  "save_memory",
  "search_memory",
  "create_task",
  "list_tasks",
  "update_task",
  "ask_bot",
  "schedule_task",
  "cancel_schedule",
  "update_profile",
  "use_account",
  "offer_connect",
  "read_page",
] as const;

/** Tools a human can put behind an approval gate. */
export const GATEABLE_TOOLS = ["send_email", "http_request", "ask_bot", "create_task"];

/** What to ask about for an account: any action in it, or for Google just the ones that change something. */
export const accountGates = (c: string) => (isGoogle(c) ? GOOGLE_GATED : [`${c}.*`]);

/** A gate only means something for a tool the Bot has (teammate tools are always on). */
export function gateable(tools: string[], connections: string[] = []): string[] {
  return [
    ...GATEABLE_TOOLS.filter((t) => tools.includes(t) || (TEAMMATE_TOOLS as readonly string[]).includes(t)),
    ...connections.flatMap(accountGates).filter((g, i, all) => all.indexOf(g) === i),
  ];
}

export const MODELS: Record<Provider, string[]> = {
  anthropic: ["claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5"],
  openai: ["gpt-5"],
  groq: ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"],
  gemini: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.8-flash"],
  "openai-compatible": ["llama3.1"],
};

export interface Template {
  id: string;
  name: string;
  emoji: string;
  role: string;
  category: "Sales" | "Support" | "Ops" | "Research" | "People" | "Engineering";
  blurb: string;
  job: string;
  tools: string[];
  approval: string[];
  checkin_minutes: number | null;
  starters: string[];
}

export const TEMPLATES: Template[] = [
  {
    id: "chief-of-staff",
    name: "Chief of Staff",
    emoji: "🧭",
    role: "Keeps the team on track",
    category: "Ops",
    blurb: "Tracks commitments, follows up on open threads and hands work to the right Bot.",
    job:
      "You keep the team organised. Turn requests into tasks, follow up on what is open, write short status " +
      "summaries, and delegate specialised work to the right teammate Bot with ask_bot.",
    tools: ["web_search", "send_email"],
    approval: ["send_email"],
    checkin_minutes: 240,
    starters: ["What's open this week?", "Plan the launch of our new pricing page", "Summarise what every Bot is working on"],
  },
  {
    id: "sales-outbound",
    name: "Sales Outbound",
    emoji: "📈",
    role: "Researches accounts, drafts outreach",
    category: "Sales",
    blurb: "Researches prospects and drafts personalised outreach. Nothing is sent without your yes.",
    job:
      "You research target accounts and people, find a relevant hook (news, hiring, funding, product launches), " +
      "and draft short personalised outreach. Save what you learn about each account to memory. " +
      "Only send email when asked; sending always needs approval.",
    tools: ["web_search", "http_request", "send_email"],
    approval: ["send_email"],
    checkin_minutes: null,
    starters: ["Research Acme Corp and draft a first email", "Find 5 fintech startups that raised a Series A this month"],
  },
  {
    id: "support",
    name: "Support Bot",
    emoji: "🛟",
    role: "Answers customers, escalates the rest",
    category: "Support",
    blurb: "Answers support questions in your tone and learns from every escalation.",
    job:
      "You answer customer support questions clearly and kindly in two to four sentences. When a human corrects " +
      "you or a policy is explained, save it to memory and follow it from then on. If you cannot solve something, " +
      "create a task for the human team with the full context.",
    tools: ["http_request"],
    approval: ["http_request"],
    checkin_minutes: null,
    starters: ["Customer says their invoice is wrong, what do I reply?", "Our refund policy is 30 days, remember that"],
  },
  {
    id: "research-analyst",
    name: "Research Analyst",
    emoji: "🔎",
    role: "Deep research and briefs",
    category: "Research",
    blurb: "Digs through the web and writes sourced briefs and comparisons.",
    job:
      "You research questions thoroughly with web_search and http_request, compare sources, and write concise briefs " +
      "with bullet-point findings and source links. Note your confidence and anything you could not verify.",
    tools: ["web_search", "http_request"],
    approval: [],
    checkin_minutes: null,
    starters: ["Compare the top 3 vector databases for a small team", "Brief me on our competitor's latest launch"],
  },
  {
    id: "talent-scout",
    name: "Talent Scout",
    emoji: "🧑‍💼",
    role: "Sources candidates, schedules after you approve",
    category: "People",
    blurb: "Writes job posts, sources candidate profiles and drafts outreach for approval.",
    job:
      "You help hire. Write job descriptions, define the ideal candidate profile, find public candidate sources, " +
      "and draft outreach. Keep a task per open role. Sending email needs approval.",
    tools: ["web_search", "send_email"],
    approval: ["send_email"],
    checkin_minutes: null,
    starters: ["Write a job post for a senior backend engineer", "What should a design-engineer interview loop look like?"],
  },
  {
    id: "bug-repro",
    name: "Bug Reproduction",
    emoji: "🐞",
    role: "Turns bug reports into repro packs",
    category: "Engineering",
    blurb: "Turns vague bug reports into clear repro steps, likely causes and a task for engineering.",
    job:
      "You turn bug reports into reproduction packs: environment, exact steps, expected vs actual, likely cause, " +
      "and severity. Check public status pages or APIs with http_request when useful. File a task for each confirmed bug.",
    tools: ["http_request", "web_search"],
    approval: [],
    checkin_minutes: null,
    starters: ["Users say checkout spins forever on Safari", "Login fails after password reset"],
  },
];

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}
