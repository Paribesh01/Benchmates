import { AgentOS } from "@paribeshn/agentos";

const g = globalThis as unknown as { __agentos?: AgentOS };

/** AgentOS API client (reads AGENTOS_URL and AGENTOS_API_KEY). */
export function agentos(): AgentOS {
  g.__agentos ??= new AgentOS({
    baseUrl: process.env.AGENTOS_URL ?? "http://localhost:4000",
    apiKey: process.env.AGENTOS_API_KEY,
  });
  return g.__agentos;
}

/** Queue the Bot HQ worker listens to. Stock AgentOS workers don't have our tools. */
export const BOT_QUEUE = "bots";
