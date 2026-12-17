// Small LLM plans allow a few thousand tokens a minute. AgentOS gives up on a rate limit after about 15
// seconds, so in the worker we wait as long as the provider asks before handing the answer back.
const MAX_WAIT_S = 65;
const TRIES = 5;

export function waitOutRateLimits(real: typeof fetch = globalThis.fetch): typeof fetch {
  return async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    for (let i = 1; ; i++) {
      const res = await real(input, init);
      if (res.status !== 429 || i >= TRIES || !url.endsWith("/chat/completions")) return res;
      // Groq and others say how long in a header, Gemini in the body.
      const text = await res.clone().text();
      if (/PerDay/.test(text)) return res; // Gemini's daily limit
      const asked = Number(res.headers.get("retry-after")) || Number(/"retryDelay":\s*"([\d.]+)s"/.exec(text)?.[1]);
      const seconds = asked > 0 ? asked : 10 * i;
      if (seconds > MAX_WAIT_S) return res; // a daily limit: waiting won't help
      console.log(`rate limited by ${new URL(url).host}, waiting ${seconds}s`);
      await new Promise<void>((resolve, reject) => {
        const stop = () => { clearTimeout(t); reject(init!.signal!.reason); };
        const t = setTimeout(() => { init?.signal?.removeEventListener("abort", stop); resolve(); }, seconds * 1000 + Math.random() * 1500);
        if (init?.signal?.aborted) stop();
        else init?.signal?.addEventListener("abort", stop, { once: true });
      });
    }
  };
}
