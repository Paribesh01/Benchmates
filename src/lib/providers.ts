// Server-only: which LLM providers have a key in .env (the worker reads the same file).
import { MODELS, type Provider } from "./catalog";

const KEYS: Record<Provider, string> = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  groq: "GROQ_API_KEY",
  gemini: "GEMINI_API_KEY",
  "openai-compatible": "OPENAI_COMPAT_BASE_URL",
};

export function configuredProviders(): Provider[] {
  return (Object.keys(KEYS) as Provider[]).filter((p) => Boolean(process.env[KEYS[p]]?.trim()));
}

/** The provider + model a new Bot gets when none is chosen. */
export function defaultModel(): { provider: Provider; model: string } {
  const provider = configuredProviders()[0] ?? "anthropic";
  return { provider, model: MODELS[provider][0]! };
}

/** Built-in tools only work with their service's key; without it the Bot isn't given the tool. */
const TOOL_KEYS: Record<string, string[]> = {
  web_search: ["TAVILY_API_KEY"],
  send_email: ["RESEND_API_KEY", "EMAIL_FROM"],
};

export function missingKeys(tool: string): string[] {
  return (TOOL_KEYS[tool] ?? []).filter((k) => !process.env[k]?.trim());
}
