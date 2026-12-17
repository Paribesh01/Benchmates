import { handle, json } from "@/lib/http";

const KEYS = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  groq: "GROQ_API_KEY",
  gemini: "GEMINI_API_KEY",
  "openai-compatible": "OPENAI_COMPAT_BASE_URL",
} as const;

/** Which LLM providers have a key in .env (the worker uses the same file). */
export const GET = handle(async () => {
  const providers = Object.entries(KEYS)
    .filter(([, env]) => Boolean(process.env[env]?.trim()))
    .map(([p]) => p);
  return json({ providers });
});
