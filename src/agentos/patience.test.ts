import assert from "node:assert/strict";
import { test } from "node:test";
import { waitOutRateLimits } from "./patience";

const LLM = "https://llm.test/v1/chat/completions";
const limited = (after: string) => new Response("{}", { status: 429, headers: { "retry-after": after } });

test("waits as asked, then returns the answer; other calls and long limits pass through", async () => {
  let calls = 0;
  const f = waitOutRateLimits(async () => (++calls === 1 ? limited("0.01") : new Response("ok")));
  assert.equal(await (await f(LLM, {})).text(), "ok");
  assert.equal(calls, 2);
  let n = 0;
  const gemini = waitOutRateLimits(async () => (++n === 1 ? new Response('{"retryDelay": "0.01s"}', { status: 429 }) : new Response("ok")));
  assert.equal(await (await gemini(LLM)).text(), "ok");
  const daily = async () => new Response('{"quotaId": "GenerateRequestsPerDayPerProject", "retryDelay": "5s"}', { status: 429 });
  assert.equal((await waitOutRateLimits(daily)(LLM)).status, 429);
  assert.equal((await waitOutRateLimits(async () => limited("3600"))(LLM)).status, 429);
  assert.equal((await waitOutRateLimits(async () => limited("0.01"))("https://other.test/")).status, 429);
});

test("stops waiting when the run is stopped", async () => {
  const stop = new AbortController();
  const p = waitOutRateLimits(async () => limited("30"))(LLM, { signal: stop.signal });
  setTimeout(() => stop.abort(new Error("stopped")), 20);
  await assert.rejects(p, /stopped/);
});
