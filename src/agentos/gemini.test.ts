import assert from "node:assert/strict";
import { test } from "node:test";
import { keepGeminiSignatures } from "./gemini";

const URL = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
const ask = (ids: string[]) => ({ body: JSON.stringify({ messages: [{ role: "assistant", tool_calls: ids.map((id) => ({ id })) }] }) });

test("puts signatures back, and uses the stand-in for unknown calls", async () => {
  let sent = "";
  const f = keepGeminiSignatures(async (_u, init) => {
    sent = init!.body as string;
    return Response.json({ choices: [{ message: { role: "assistant", tool_calls: [{ id: "a", extra_content: { google: { thought_signature: "S" } } }, { id: "b" }] } }] });
  });
  const signatures = () => JSON.parse(sent).messages[0].tool_calls.map((c: { extra_content?: { google: { thought_signature: string } } }) => c.extra_content?.google.thought_signature);
  const res = await f(URL, ask(["old"]));
  assert.deepEqual(signatures(), ["skip_thought_signature_validator"]);
  assert.equal((await res.json()).choices.length, 1); // the answer is still readable
  await f(URL, ask(["a", "b"]));
  assert.deepEqual(signatures(), ["S", undefined]);
  await f("https://api.groq.com/openai/v1/chat/completions", ask(["a"]));
  assert.deepEqual(signatures(), [undefined]);
});
