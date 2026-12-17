import { handle, json } from "@/lib/http";
import { configuredProviders } from "@/lib/providers";

/** Which LLM providers have a key in .env (the worker uses the same file). */
export const GET = handle(async () => json({ providers: configuredProviders() }));
