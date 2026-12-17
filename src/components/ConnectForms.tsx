"use client";
import { useState } from "react";
import type { Service } from "@/lib/catalog";
import { api } from "@/lib/client";
import { Button, ErrorNote } from "./ui";

const field = "w-full rounded-lg border border-line-2 bg-canvas px-3 py-2 text-sm outline-none placeholder:text-muted focus:border-accent";

function useSubmit(send: () => Promise<unknown>, onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await send();
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, submit };
}

/** Connect a service with a key. The key goes to the server, never to a Bot or the model. */
export function ConnectForm({ service, card, initial, onDone, onCancel }: {
  service: Service; card?: string; initial?: Record<string, string>; onDone: () => void; onCancel: () => void;
}) {
  const [fields, setFields] = useState<Record<string, string>>(initial ?? {});
  const { busy, error, submit } = useSubmit(
    () => api("/api/connections", { method: "POST", json: { service: service.id, fields, card } }), onDone,
  );
  return (
    <form onSubmit={submit} className="mt-4 space-y-3">
      {service.fields.map((f) => (
        <label key={f.key} className="block">
          <span className="mb-1 block text-xs font-medium">{f.label}{f.optional && <span className="text-muted font-normal"> (optional)</span>}</span>
          <input type={f.secret ? "password" : "text"} autoComplete="off" placeholder={f.placeholder} required={!f.optional}
            value={fields[f.key] ?? ""} onChange={(e) => setFields((s) => ({ ...s, [f.key]: e.target.value }))} className={field} />
          {f.help && <span className="mt-1 block text-[11px] text-muted">{f.help}</span>}
        </label>
      ))}
      <ErrorNote error={error} />
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>{busy ? "Checking…" : "Connect"}</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

/** One-time setup: Google only lets apps it knows ask for Gmail or Calendar. */
export function GoogleSetup({ redirectUri, onDone }: { redirectUri: string; onDone: () => void }) {
  const [id, setId] = useState("");
  const [secret, setSecret] = useState("");
  const { busy, error, submit } = useSubmit(() => api("/api/connections/google/client", { method: "POST", json: { id, secret } }), onDone);
  const link = (href: string, text: string) => <a href={href} target="_blank" rel="noreferrer" className="text-accent underline">{text}</a>;
  return (
    <form onSubmit={submit} className="mt-4 space-y-3 text-[13px]">
      <p className="text-ink-2">One-time setup: Google needs to know this app before it can ask for access.</p>
      <ol className="list-decimal space-y-1.5 pl-5 text-muted">
        <li>In a Google Cloud project, turn on the {link("https://console.cloud.google.com/apis/library/gmail.googleapis.com", "Gmail API")} and the {link("https://console.cloud.google.com/apis/library/calendar-json.googleapis.com", "Calendar API")}.</li>
        <li>Fill in the {link("https://console.cloud.google.com/auth/overview", "consent screen")} and add yourself as a test user.</li>
        <li>Create a {link("https://console.cloud.google.com/auth/clients", "client")} of type Web application with this redirect URI:
          <code className="mt-1 block select-all rounded-md border border-line bg-canvas px-2 py-1 font-mono text-[11px] text-ink-2 [overflow-wrap:anywhere]">{redirectUri}</code></li>
      </ol>
      <label className="block"><span className="mb-1 block text-xs font-medium">Client ID</span>
        <input className={field} value={id} onChange={(e) => setId(e.target.value)} required autoComplete="off" placeholder="….apps.googleusercontent.com" /></label>
      <label className="block"><span className="mb-1 block text-xs font-medium">Client secret</span>
        <input className={field} type="password" value={secret} onChange={(e) => setSecret(e.target.value)} required autoComplete="off" placeholder="GOCSPX-…" /></label>
      <ErrorNote error={error} />
      <Button type="submit" disabled={busy || !id.trim() || !secret.trim()}>{busy ? "Saving…" : "Save and continue"}</Button>
    </form>
  );
}
