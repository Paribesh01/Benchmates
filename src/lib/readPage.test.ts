import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToText, isPrivate, readPage } from "./readPage";

test("private addresses are refused", async () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.1.1", "169.254.169.254", "::1", "fd00::1", "::ffff:127.0.0.1"])
    assert.equal(isPrivate(ip), true, ip);
  for (const ip of ["1.1.1.1", "2606:4700:4700::1111"]) assert.equal(isPrivate(ip), false, ip);
  for (const url of ["http://localhost:4000/runs", "http://127.0.0.1:4000", "http://[::1]/", "http://2130706433/"])
    await assert.rejects(readPage(url), /private network/, url);
  await assert.rejects(readPage("file:///etc/passwd"), /only http/);
});

test("html becomes readable text with headline links", () => {
  const html = `<head><title>x</title></head><script>bad()</script><h1>Tom &amp; Co</h1><p>Hi<br>there</p>
    <a href="/news/1">A headline that is long enough to keep</a> <a href="/x">Home</a>`;
  assert.equal(
    htmlToText(html, new URL("https://e.com/")),
    "Tom & Co\nHi\nthere\nA headline that is long enough to keep (https://e.com/news/1) Home",
  );
});
