import assert from "node:assert/strict";
import { test } from "node:test";
import { consentUrl, eventTimes, mailText, mime } from "./google";

const b64 = (s: string) => Buffer.from(s).toString("base64url");

test("mail text prefers plain text and falls back to html", () => {
  const html = { mimeType: "text/html", body: { data: b64("<p>Hi <b>you</b></p>") } };
  assert.equal(mailText({ mimeType: "multipart/alternative", parts: [{ mimeType: "text/plain", body: { data: b64("Hi there ✓") } }, html] }), "Hi there ✓");
  assert.equal(mailText({ mimeType: "multipart/mixed", parts: [html, { mimeType: "text/plain", filename: "a.txt", body: { data: b64("attached") } }] }), "Hi you");
});

test("mime can't be given extra headers, and keeps unicode", () => {
  const m = mime({ to: "a@b.c\r\nBcc: evil@x.y", subject: "Días ✓ 🎉 long enough to need two pieces", body: "Hello\nñ" });
  const [head, body] = m.split("\r\n\r\n") as [string, string];
  assert.ok(!/^Bcc:/m.test(head));
  const subject = [...head.matchAll(/=\?UTF-8\?B\?(.+?)\?=/g)].map((x) => Buffer.from(x[1]!, "base64").toString()).join("");
  assert.equal(subject, "Días ✓ 🎉 long enough to need two pieces");
  assert.equal(Buffer.from(body, "base64").toString(), "Hello\r\nñ");
});

test("event times", () => {
  assert.deepEqual(eventTimes("2026-12-18T23:30", null, "Asia/Kolkata"), {
    start: { dateTime: "2026-12-18T23:30:00", timeZone: "Asia/Kolkata" }, end: { dateTime: "2026-12-19T00:30:00", timeZone: "Asia/Kolkata" },
  });
  assert.deepEqual(eventTimes("2026-12-31", null, "UTC"), { start: { date: "2026-12-31" }, end: { date: "2027-01-01" } });
  assert.throws(() => eventTimes("tomorrow", null, "UTC"), /YYYY/);
  assert.throws(() => eventTimes("2026-12-18T10:00", "2026-12-18T09:00", "UTC"), /after start/);
});

test("consent link asks only for what was chosen", () => {
  const u = new URL(consentUrl({ id: "x", secret: "never-in-url" }, ["calendar"]).url);
  assert.match(u.searchParams.get("scope")!, /calendar\.events/);
  assert.doesNotMatch(u.href, /gmail|never-in-url/);
});
