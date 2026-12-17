// Server-only: Google sign-in and the Gmail / Calendar calls behind the google tools.
// Tokens and the OAuth client are sealed with BOTHQ_SECRET before they're stored.
import { createHash, randomBytes } from "node:crypto";
import { slugify, type Connection, type GoogleFeature } from "./catalog";
import { seal, unseal } from "./crypto";
import { q } from "./db";
import { htmlToText } from "./readPage";

const SCOPES: Record<GoogleFeature, string[]> = {
  gmail: ["https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/gmail.compose"],
  calendar: ["https://www.googleapis.com/auth/calendar.events"],
};

interface OAuthClient { id: string; secret: string }
interface Tokens { refresh: string; access: string; expires: number }

export const appUrl = () => (process.env.APP_URL?.trim() || "http://localhost:3000").replace(/\/$/, "");
export const redirectUri = () => `${appUrl()}/api/connections/google/callback`;

/** The OAuth client: from .env, or entered in the app. */
export async function googleClient(): Promise<OAuthClient | null> {
  const [id, secret] = [process.env.GOOGLE_CLIENT_ID?.trim(), process.env.GOOGLE_CLIENT_SECRET?.trim()];
  if (id && secret) return { id, secret };
  const [row] = await q<{ value: string }>(`SELECT value FROM bothq.settings WHERE key = 'google_client'`);
  return row ? unseal<OAuthClient>(row.value) : null;
}

export async function saveGoogleClient(id: string, secret: string): Promise<void> {
  if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(id)) throw new Error("The client ID should end in .apps.googleusercontent.com");
  if (!secret || /\s/.test(secret)) throw new Error("Paste the client secret too");
  await q(
    `INSERT INTO bothq.settings (key, value) VALUES ('google_client', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [seal({ id, secret })],
  );
}

/** Where to send the user, and what to keep in a cookie to check the answer against. */
export function consentUrl(client: OAuthClient, features: GoogleFeature[]) {
  const state = randomBytes(24).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: client.id,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: ["openid", "email", ...features.flatMap((f) => SCOPES[f])].join(" "),
    access_type: "offline", // a refresh token, so routines work while you're away
    prompt: "consent select_account",
    include_granted_scopes: "true",
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  }).toString();
  return { url: url.href, state, verifier };
}

async function tokenRequest(params: Record<string, string>) {
  const client = await googleClient();
  if (!client) throw new Error("The Google client is missing. Set it up on the Connections page.");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({ client_id: client.id, client_secret: client.secret, ...params }),
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; id_token?: string; error?: string; error_description?: string;
  };
  if (!res.ok || !data.access_token)
    throw Object.assign(new Error(`Google said: ${data.error_description ?? data.error ?? res.status}`), { code: data.error });
  return { ...data, access_token: data.access_token, expires: Date.now() + (data.expires_in ?? 3600) * 1000 };
}

/** Finish the sign-in: store (or extend) the account's connection. */
export async function finishGoogle(code: string, verifier: string, wanted: GoogleFeature[]): Promise<Connection> {
  const t = await tokenRequest({ grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirectUri() });
  const granted = new Set((t.scope ?? "").split(" "));
  const features = (Object.keys(SCOPES) as GoogleFeature[]).filter((f) => SCOPES[f].every((s) => granted.has(s)));
  const missing = wanted.filter((f) => !features.includes(f));
  if (missing.length) throw new Error(`Access to ${missing.join(" and ")} wasn't ticked on Google's page. Try again and tick every box.`);
  // The ID token came straight from Google over TLS, so its claims can be read without checking the signature.
  const email = (JSON.parse(Buffer.from(t.id_token?.split(".")[1] ?? "", "base64url").toString() || "{}") as { email?: string }).email;
  if (!email) throw new Error("Google didn't say which account this is");

  const [old] = await q<{ name: string; secret: string | null }>(
    `SELECT name, secret FROM bothq.connections WHERE service = 'google' AND label = $1`, [email],
  );
  const refresh = t.refresh_token ?? (old?.secret ? unseal<Tokens>(old.secret).refresh : undefined);
  if (!refresh) throw new Error("Google didn't allow ongoing access. Remove this app at myaccount.google.com/permissions and try again.");
  const secret = seal({ refresh, access: t.access_token, expires: t.expires } satisfies Tokens);
  if (old) {
    const [row] = await q<Connection>(
      `UPDATE bothq.connections SET secret = $2, meta = $3, status = 'connected', error = NULL WHERE name = $1 RETURNING *`,
      [old.name, secret, { features }],
    );
    return row!;
  }
  const base = `google-${slugify(email.split("@")[0]!) || "account"}`.slice(0, 44);
  const taken = new Set((await q<{ name: string }>(`SELECT name FROM bothq.connections`)).map((r) => r.name));
  let name = base;
  for (let i = 2; taken.has(name); i++) name = `${base}-${i}`;
  const [row] = await q<Connection>(
    `INSERT INTO bothq.connections (name, service, label, secret, meta) VALUES ($1, 'google', $2, $3, $4) RETURNING *`,
    [name, email, secret, { features }],
  );
  return row!;
}

/** Tell Google to forget the access too. */
export async function revokeGoogle(secret: string): Promise<void> {
  await fetch("https://oauth2.googleapis.com/revoke", {
    method: "POST",
    body: new URLSearchParams({ token: unseal<Tokens>(secret).refresh }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
}

async function accessToken(name: string): Promise<string> {
  const [row] = await q<{ secret: string; label: string }>(`SELECT secret, label FROM bothq.connections WHERE name = $1 AND service = 'google'`, [name]);
  if (!row) throw new Error("that Google account is no longer connected");
  const t = unseal<Tokens>(row.secret);
  if (t.expires > Date.now() + 60_000) return t.access;
  try {
    const fresh = await tokenRequest({ grant_type: "refresh_token", refresh_token: t.refresh });
    const next: Tokens = { refresh: fresh.refresh_token ?? t.refresh, access: fresh.access_token, expires: fresh.expires };
    await q(`UPDATE bothq.connections SET secret = $2, status = 'connected', error = NULL WHERE name = $1`, [name, seal(next)]);
    return next.access;
  } catch (err) {
    if ((err as { code?: string }).code !== "invalid_grant") throw err;
    await q(`UPDATE bothq.connections SET status = 'error', error = 'Access expired. Connect it again.' WHERE name = $1`, [name]);
    throw new Error(`Google access for ${row.label} has expired. Show the Connect card again with offer_connect.`);
  }
}

async function call<T>(name: string, url: string, init: { method?: string; json?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const timeout = AbortSignal.timeout(30_000);
  const res = await fetch(url, {
    method: init.method ?? "GET",
    headers: { authorization: `Bearer ${await accessToken(name)}`, ...(init.json !== undefined && { "content-type": "application/json" }) },
    body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
    signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
  });
  const text = await res.text();
  if (!res.ok) {
    const message = (() => { try { return (JSON.parse(text) as { error?: { message?: string } }).error?.message; } catch { return undefined; } })();
    throw Object.assign(new Error(`Google: ${message ?? `HTTP ${res.status}`}`), { status: res.status });
  }
  return (text ? JSON.parse(text) : null) as T;
}

// ---- Gmail

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
interface Part { mimeType?: string; filename?: string; headers?: Array<{ name: string; value: string }>; body?: { data?: string }; parts?: Part[] }
interface Mail { id: string; threadId: string; snippet?: string; payload?: Part }

const header = (m: Mail, name: string) => m.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";

/** The readable text of a mail: plain text if there is any, otherwise its HTML as text. */
export function mailText(p: Part | undefined): string {
  const all: Part[] = [];
  const walk = (x?: Part) => { if (x) { all.push(x); x.parts?.forEach(walk); } };
  walk(p);
  const body = (type: string) =>
    all.filter((x) => x.mimeType === type && !x.filename && x.body?.data).map((x) => Buffer.from(x.body!.data!, "base64url").toString("utf8")).join("\n");
  return body("text/plain").trim() || htmlToText(body("text/html"), new URL("https://mail.google.com/"));
}

export async function searchMail(name: string, query: string, max: number, signal?: AbortSignal) {
  const params = new URLSearchParams({ q: query, maxResults: String(Math.min(15, Math.max(1, max))) });
  const { messages = [] } = await call<{ messages?: Array<{ id: string }> }>(name, `${GMAIL}/messages?${params}`, { signal });
  return Promise.all(messages.map(async ({ id }) => {
    const m = await call<Mail>(name, `${GMAIL}/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`, { signal });
    return { id, from: header(m, "From"), subject: header(m, "Subject"), date: header(m, "Date"), snippet: (m.snippet ?? "").slice(0, 160) };
  }));
}

export async function readMail(name: string, id: string, signal?: AbortSignal) {
  const m = await call<Mail>(name, `${GMAIL}/messages/${encodeURIComponent(id)}?format=full`, { signal });
  const text = mailText(m.payload);
  return {
    id, from: header(m, "From"), to: header(m, "To"), subject: header(m, "Subject"), date: header(m, "Date"),
    text: text.slice(0, 6000), ...(text.length > 6000 && { truncated: true }),
  };
}

export interface MailDraft { to: string; subject: string; body: string; reply_to_id?: string | null }

const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ").trim();
const encodeHeader = (s: string) =>
  /^[\x20-\x7e]*$/.test(s)
    ? s
    : (s.match(/[\s\S]{1,14}/gu) ?? []).map((c) => `=?UTF-8?B?${Buffer.from(c).toString("base64")}?=`).join("\r\n ");

export function mime(m: { to: string; subject: string; body: string; inReplyTo?: string; references?: string }): string {
  return [
    `To: ${oneLine(m.to)}`,
    `Subject: ${encodeHeader(oneLine(m.subject))}`,
    ...(m.inReplyTo ? [`In-Reply-To: ${oneLine(m.inReplyTo)}`, `References: ${oneLine(`${m.references ?? ""} ${m.inReplyTo}`)}`] : []),
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(m.body.replace(/\r?\n/g, "\r\n")).toString("base64").replace(/(.{76})/g, "$1\r\n"),
  ].join("\r\n");
}

async function compose(name: string, d: MailDraft, signal?: AbortSignal) {
  const [to, subject] = [d.to.trim(), d.subject.trim()];
  let thread: { threadId: string; inReplyTo: string; references: string } | undefined;
  if (d.reply_to_id) {
    const m = await call<Mail>(name, `${GMAIL}/messages/${encodeURIComponent(d.reply_to_id)}?format=metadata`, { signal });
    thread = { threadId: m.threadId, inReplyTo: header(m, "Message-ID"), references: header(m, "References") };
  }
  if (!/@/.test(to)) throw new Error("to must be an email address");
  return { to, subject, message: { raw: Buffer.from(mime({ to, subject, body: d.body, ...thread })).toString("base64url"), threadId: thread?.threadId } };
}

export async function draftMail(name: string, d: MailDraft, signal?: AbortSignal) {
  const c = await compose(name, d, signal);
  await call(name, `${GMAIL}/drafts`, { method: "POST", json: { message: c.message }, signal });
  return { drafted: true, to: c.to, subject: c.subject, where: "Gmail, Drafts folder. Not sent." };
}

export async function sendMail(name: string, d: MailDraft, signal?: AbortSignal) {
  const c = await compose(name, d, signal);
  const r = await call<{ id: string }>(name, `${GMAIL}/messages/send`, { method: "POST", json: c.message, signal });
  return { sent: true, id: r.id, to: c.to, subject: c.subject };
}

// ---- Calendar

const EVENTS = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
interface When { date?: string; dateTime?: string; timeZone?: string }
interface CalEvent { id: string; summary?: string; start?: When; end?: When; location?: string; htmlLink?: string; attendees?: Array<{ email: string; responseStatus?: string }> }

const brief = (e: CalEvent) => ({
  id: e.id, title: e.summary ?? "(no title)", start: e.start?.dateTime ?? e.start?.date, end: e.end?.dateTime ?? e.end?.date,
  ...(e.location && { location: e.location }), ...(e.attendees?.length && { attendees: e.attendees.slice(0, 10).map((a) => a.email) }), link: e.htmlLink,
});

export async function listEvents(name: string, i: { from: Date; to: Date; query?: string | null }, tz: string, signal?: AbortSignal) {
  const params = new URLSearchParams({
    timeMin: i.from.toISOString(), timeMax: i.to.toISOString(), timeZone: tz, singleEvents: "true", orderBy: "startTime", maxResults: "25",
    ...(i.query && { q: i.query }),
  });
  const { items = [] } = await call<{ items?: CalEvent[] }>(name, `${EVENTS}?${params}`, { signal });
  return items.map(brief);
}

export interface EventInput {
  event_id?: string | null; title?: string | null; start?: string | null; end?: string | null;
  location?: string | null; description?: string | null; attendees?: string[] | null;
}

/** "2026-12-18T09:00" in the user's timezone, or "2026-12-18" for all day. */
export function eventTimes(start: string | null | undefined, end: string | null | undefined, tz: string): { start?: When; end?: When } {
  if (!start) {
    if (end) throw new Error("give start together with end");
    return {};
  }
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const wall = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
  const plus = (iso: string, ms: number) => new Date(Date.parse(`${iso}Z`) + ms).toISOString();
  if (day.test(start)) {
    if (end && !day.test(end)) throw new Error('end must be "YYYY-MM-DD" like start');
    const last = end && end > start ? end : start; // Google's end day is exclusive
    return { start: { date: start }, end: { date: plus(`${last}T00:00`, 86_400_000).slice(0, 10) } };
  }
  if (!wall.test(start) || (end && !wall.test(end))) throw new Error('times must look like "YYYY-MM-DDTHH:MM"');
  const s = start.slice(0, 16);
  const e = end ? end.slice(0, 16) : plus(s, 3_600_000).slice(0, 16);
  if (e <= s) throw new Error("end must be after start");
  return { start: { dateTime: `${s}:00`, timeZone: tz }, end: { dateTime: `${e}:00`, timeZone: tz } };
}

export async function saveEvent(name: string, i: EventInput, tz: string, key: string, signal?: AbortSignal) {
  const body = {
    ...(i.title && { summary: i.title }), ...(i.location && { location: i.location }), ...(i.description && { description: i.description }),
    ...(i.attendees?.length && { attendees: i.attendees.map((email) => ({ email })) }), ...eventTimes(i.start, i.end, tz),
  };
  if (i.event_id)
    return { updated: brief(await call<CalEvent>(name, `${EVENTS}/${encodeURIComponent(i.event_id)}?sendUpdates=all`, { method: "PATCH", json: body, signal })) };
  if (!i.title || !i.start) throw new Error("a new event needs a title and a start");
  const id = createHash("sha256").update(key).digest("hex").slice(0, 40); // the same call twice makes one event
  try {
    return { created: brief(await call<CalEvent>(name, `${EVENTS}?sendUpdates=all`, { method: "POST", json: { id, ...body }, signal })) };
  } catch (err) {
    if ((err as { status?: number }).status !== 409) throw err;
    return { created: brief(await call<CalEvent>(name, `${EVENTS}/${id}`, { signal })) };
  }
}

export async function deleteEvent(name: string, id: string, signal?: AbortSignal) {
  await call(name, `${EVENTS}/${encodeURIComponent(id)}?sendUpdates=all`, { method: "DELETE", signal });
  return { deleted: id };
}
