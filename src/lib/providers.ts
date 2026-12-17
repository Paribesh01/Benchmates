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
