// When a routine runs: pure date maths shared by the worker (next run) and the browser (labels).

export const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
export type Day = (typeof DAYS)[number];

export type When =
  | { repeat: "once"; at: string }
  | { repeat: "daily"; time: string }
  | { repeat: "weekly"; time: string; days: Day[] }
  | { repeat: "monthly"; time: string; day: number }
  | { repeat: "interval"; minutes: number };

export const MIN_INTERVAL = 5;

/** What a Bot passes to schedule_task; only some fields matter for each kind of repeat. */
export interface WhenInput {
  repeat: "once" | "daily" | "weekdays" | "weekly" | "monthly" | "interval";
  time?: string | null;
  date?: string | null;
  in_minutes?: number | null;
  days?: string[] | null;
  day_of_month?: number | null;
  every_minutes?: number | null;
}

export function validTimezone(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** The wall clock in a timezone. */
export function localParts(at: Date, tz: string) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(at).map((x) => [x.type, Number(x.value)]),
  ) as Record<"year" | "month" | "day" | "hour" | "minute" | "second", number>;
  return p;
}

function offsetMs(at: number, tz: string): number {
  const p = localParts(new Date(at), tz);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(at / 1000) * 1000;
}

/** The moment a wall-clock time happens in a timezone (a time skipped by DST moves forward). */
export function zonedTime(y: number, m: number, d: number, hh: number, mm: number, tz: string): Date {
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  const before = wall - offsetMs(wall - 86_400_000, tz); // offset in force before any change that day
  const after = wall - offsetMs(wall + 86_400_000, tz);
  if (before + offsetMs(before, tz) === wall) return new Date(before);
  if (after + offsetMs(after, tz) === wall) return new Date(after);
  return new Date(before);
}

function parseTime(t: string | null | undefined): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t?.trim() ?? "");
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new Error('time is required as 24-hour "HH:MM", e.g. "09:00"');
  return `${m[1]!.padStart(2, "0")}:${m[2]}`;
}

/** Turn a Bot's input into a When. Throws a message the Bot can act on. */
export function parseWhen(i: WhenInput, tz: string, now = new Date()): When {
  switch (i.repeat) {
    case "once": {
      if (i.in_minutes) {
        if (i.in_minutes < 0) throw new Error("in_minutes must be positive");
        return { repeat: "once", at: new Date(now.getTime() + i.in_minutes * 60_000).toISOString() };
      }
      const time = parseTime(i.time);
      if (!i.date) return { repeat: "once", at: nextRun({ repeat: "daily", time }, tz, now)!.toISOString() };
      const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(i.date.trim());
      const [y, mo, day] = d ? d.slice(1).map(Number) as [number, number, number] : [0, 0, 0];
      if (!d || mo < 1 || mo > 12 || day < 1 || day > daysIn(y, mo)) throw new Error('date must be a real date as "YYYY-MM-DD"');
      const [hh, mm] = time.split(":").map(Number) as [number, number];
      const at = zonedTime(y, mo, day, hh, mm, tz);
      if (at <= now) throw new Error("that time is already in the past");
      return { repeat: "once", at: at.toISOString() };
    }
    case "daily":
      return { repeat: "daily", time: parseTime(i.time) };
    case "weekdays":
      return { repeat: "weekly", time: parseTime(i.time), days: ["mon", "tue", "wed", "thu", "fri"] };
    case "weekly": {
      const given = new Set((i.days ?? []).map((d) => d.trim().toLowerCase().slice(0, 3)));
      const days = DAYS.filter((d) => given.has(d));
      if (!days.length) throw new Error('days is required for weekly, e.g. ["mon"]');
      return { repeat: "weekly", time: parseTime(i.time), days };
    }
    case "monthly": {
      const day = i.day_of_month ?? 0;
      if (!Number.isInteger(day) || day < 1 || day > 31) throw new Error("day_of_month must be 1-31");
      return { repeat: "monthly", time: parseTime(i.time), day };
    }
    case "interval": {
      const minutes = Math.round(i.every_minutes ?? 0);
      if (minutes < MIN_INTERVAL) throw new Error(`every_minutes must be at least ${MIN_INTERVAL}`);
      return { repeat: "interval", minutes };
    }
  }
}

const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** The first run strictly after `after`, or null when there is none. `previous` anchors intervals. */
export function nextRun(w: When, tz: string, after: Date, previous?: Date): Date | null {
  if (w.repeat === "once") {
    const at = new Date(w.at);
    return at > after ? at : null;
  }
  if (w.repeat === "interval") {
    const step = w.minutes * 60_000;
    const from = (previous ?? after).getTime();
    const missed = Math.max(0, Math.floor((after.getTime() - from) / step));
    return new Date(from + (missed + 1) * step);
  }
  const [hh, mm] = w.time.split(":").map(Number) as [number, number];
  const p = localParts(after, tz);
  for (let i = 0; i <= 62; i++) {
    const day = new Date(Date.UTC(p.year, p.month - 1, p.day + i));
    const [y, m, d] = [day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate()];
    if (w.repeat === "weekly" && !w.days.includes(DAYS[day.getUTCDay()]!)) continue;
    if (w.repeat === "monthly" && d !== Math.min(w.day, daysIn(y, m))) continue; // the 31st → last day
    const at = zonedTime(y, m, d, hh, mm, tz);
    if (at > after) return at;
  }
  return null;
}

/** "Every day at 09:00", for people and for the Bot's own context. */
export function describeWhen(w: When, tz: string): string {
  const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
  switch (w.repeat) {
    case "once":
      return `Once, ${formatAt(w.at, tz)}`;
    case "daily":
      return `Every day at ${w.time}`;
    case "weekly":
      return w.days.join() === "mon,tue,wed,thu,fri"
        ? `Weekdays at ${w.time}`
        : `Every ${w.days.map(cap).join(", ")} at ${w.time}`;
    case "monthly":
      return `Day ${w.day} of every month at ${w.time}`;
    case "interval": {
      for (const [size, unit] of [[10080, "week"], [1440, "day"], [60, "hour"], [1, "minute"]] as const)
        if (w.minutes % size === 0) return w.minutes === size ? `Every ${unit}` : `Every ${w.minutes / size} ${unit}s`;
      return `Every ${w.minutes} minutes`;
    }
  }
}

export function formatAt(at: string | Date, tz: string): string {
  return new Date(at).toLocaleString("en-US", {
    timeZone: tz, weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
}

/** "Fri 09:00", or "Jan 4" when it's over a week away. */
export function shortAt(at: string | Date, tz: string): string {
  const soon = new Date(at).getTime() - Date.now() < 7 * 86_400_000;
  return new Date(at).toLocaleString("en-US", soon
    ? { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }
    : { timeZone: tz, month: "short", day: "numeric" });
}
