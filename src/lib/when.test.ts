import assert from "node:assert/strict";
import { test } from "node:test";
import { describeWhen, nextRun, parseWhen } from "./when";

const KTM = "Asia/Kathmandu"; // UTC+5:45
const NY = "America/New_York";
const at = (s: string) => new Date(s);
const iso = (d: Date | null) => d?.toISOString();

test("daily: today if still ahead, otherwise tomorrow", () => {
  const w = parseWhen({ repeat: "daily", time: "9:00" }, KTM);
  assert.equal(iso(nextRun(w, KTM, at("2026-12-17T02:00:00Z"))), "2026-12-17T03:15:00.000Z");
  assert.equal(iso(nextRun(w, KTM, at("2026-12-17T03:15:00Z"))), "2026-12-18T03:15:00.000Z");
});

test("daily keeps its wall-clock time across DST", () => {
  const w = parseWhen({ repeat: "daily", time: "09:00" }, NY);
  assert.equal(iso(nextRun(w, NY, at("2026-03-07T15:00:00Z"))), "2026-03-08T13:00:00.000Z");
  assert.equal(iso(nextRun(w, NY, at("2026-10-31T14:00:00Z"))), "2026-11-01T14:00:00.000Z");
  // 02:30 doesn't exist on this day, so it runs at 03:30.
  assert.equal(iso(nextRun({ repeat: "daily", time: "02:30" }, NY, at("2026-03-08T05:00:00Z"))), "2026-03-08T07:30:00.000Z");
});

test("weekdays and weekly", () => {
  const wd = parseWhen({ repeat: "weekdays", time: "08:00" }, "UTC");
  assert.equal(iso(nextRun(wd, "UTC", at("2026-12-18T09:00:00Z"))), "2026-12-21T08:00:00.000Z"); // Fri → Mon
  const fri = parseWhen({ repeat: "weekly", time: "17:00", days: ["Friday"] }, "UTC");
  assert.equal(iso(nextRun(fri, "UTC", at("2026-12-17T00:00:00Z"))), "2026-12-18T17:00:00.000Z");
  assert.throws(() => parseWhen({ repeat: "weekly", time: "17:00" }, "UTC"), /days/);
});

test("monthly on the 31st uses the last day of short months", () => {
  const w = parseWhen({ repeat: "monthly", time: "10:00", day_of_month: 31 }, "UTC");
  assert.equal(iso(nextRun(w, "UTC", at("2027-01-31T10:00:00Z"))), "2027-02-28T10:00:00.000Z");
});

test("interval skips runs missed while the worker was down", () => {
  const w = parseWhen({ repeat: "interval", every_minutes: 60 }, "UTC");
  assert.equal(iso(nextRun(w, "UTC", at("2026-12-17T13:20:00Z"), at("2026-12-17T10:00:00Z"))), "2026-12-17T14:00:00.000Z");
  assert.throws(() => parseWhen({ repeat: "interval", every_minutes: 1 }, "UTC"), /at least 5/);
});

test("once: in minutes, on a date, or the next time that hour comes", () => {
  const now = at("2026-12-17T10:00:00Z");
  const once = (i: object) => (parseWhen({ repeat: "once", ...i }, KTM, now) as { at: string }).at;
  assert.equal(once({ in_minutes: 10 }), "2026-12-17T10:10:00.000Z");
  assert.equal(once({ date: "2026-12-20", time: "09:00" }), "2026-12-20T03:15:00.000Z");
  assert.equal(once({ time: "09:00" }), "2026-12-18T03:15:00.000Z");
  assert.throws(() => once({ date: "2026-12-01", time: "09:00" }), /past/);
  assert.throws(() => once({ date: "2026-02-31", time: "09:00" }), /real date/);
});

test("labels", () => {
  assert.equal(describeWhen({ repeat: "daily", time: "09:00" }, KTM), "Every day at 09:00");
  assert.equal(describeWhen({ repeat: "interval", minutes: 10080 }, KTM), "Every week");
  assert.equal(describeWhen({ repeat: "interval", minutes: 240 }, KTM), "Every 4 hours");
});
