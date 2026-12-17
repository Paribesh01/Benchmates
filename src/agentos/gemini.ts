// Gemini wants the "thought signature" of each tool call back on the next request, and refuses the
// request without it. AgentOS doesn't keep it, so the worker remembers it by tool call id and puts it back.
const URL_PART = "generativelanguage.googleapis.com";
const MAX = 2000;

// Google's own stand-in for a lost signature, e.g. when an approval comes after a worker restart.
const UNKNOWN = { google: { thought_signature: "skip_thought_signature_validator" } };

interface ToolCall { id: string; extra_content?: unknown }
interface Message { role: string; tool_calls?: ToolCall[] }

export function keepGeminiSignatures(real: typeof fetch): typeof fetch {
  const seen = new Map<string, unknown>();
  return async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.includes(URL_PART) || !url.endsWith("/chat/completions") || typeof init?.body !== "string") return real(input, init);

    const body = JSON.parse(init.body) as { messages: Message[] };
    // Of several calls made at once only the first is signed; a stored undefined means "had none".
    for (const m of body.messages)
      m.tool_calls?.forEach((c, i) => {
        const extra = seen.has(c.id) ? seen.get(c.id) : i === 0 ? UNKNOWN : undefined;
        if (extra) c.extra_content = extra;
      });
    const res = await real(input, { ...init, body: JSON.stringify(body) });
    if (res.ok) {
      const data = (await res.clone().json().catch(() => null)) as { choices?: Array<{ message?: Message }> } | null;
      for (const c of data?.choices?.[0]?.message?.tool_calls ?? []) seen.set(c.id, c.extra_content);
      for (const id of seen.keys()) {
        if (seen.size <= MAX) break;
        seen.delete(id);
      }
    }
    return res;
  };
}
