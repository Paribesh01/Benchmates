import { gateable, MODELS, OPTIONAL_TOOLS, type Provider } from "./catalog";

const PROVIDERS = Object.keys(MODELS) as Provider[];
const TOOL_IDS = new Set(OPTIONAL_TOOLS.map((t) => t.id));

export function cleanBotInput(body: Record<string, unknown>) {
  const str = (k: string, max = 4000) => (typeof body[k] === "string" ? (body[k] as string).trim().slice(0, max) : "");
  const provider = PROVIDERS.includes(body.provider as Provider) ? (body.provider as Provider) : "anthropic";
  const tools = Array.isArray(body.tools) ? (body.tools as string[]).filter((t) => TOOL_IDS.has(t)) : [];
  const allowed = gateable(tools);
  const approval = Array.isArray(body.approval) ? (body.approval as string[]).filter((t) => allowed.includes(t)) : [];
  const minutes = Number(body.checkin_minutes);
  return {
    name: str("name", 60),
    emoji: str("emoji", 8) || "🤖",
    role: str("role", 120),
    job: str("job"),
    provider,
    model: str("model", 100) || MODELS[provider][0]!,
    tools,
    approval,
    template: str("template", 60) || null,
    checkin_minutes: Number.isFinite(minutes) && minutes >= 5 ? Math.round(minutes) : null,
  };
}
