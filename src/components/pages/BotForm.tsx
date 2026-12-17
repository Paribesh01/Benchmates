"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { gateable, GATEABLE_TOOLS, MODELS, OPTIONAL_TOOLS, TEMPLATES, type Bot, type Connection, type Provider } from "@/lib/catalog";
import { api, refreshAll, useApi } from "@/lib/client";
import { Button, ErrorNote, toolLabel } from "../ui";

const CHECKINS = [
  { v: "", label: "Off: only works when asked" },
  { v: "60", label: "Every hour" },
  { v: "240", label: "Every 4 hours" },
  { v: "1440", label: "Once a day" },
  { v: "10080", label: "Once a week" },
];

/** Create a Bot (optionally from ?template=) or edit an existing one. */
export function BotForm({ bot, onSaved }: { bot?: Bot; onSaved?: (b: Bot) => void }) {
  const router = useRouter();
  const params = useSearchParams();
  const tpl = TEMPLATES.find((t) => t.id === params.get("template"));
  const init = bot ?? {
    name: tpl?.name ?? "",
    emoji: tpl?.emoji ?? "🤖",
    role: tpl?.role ?? "",
    job: tpl?.job ?? "",
    provider: "anthropic" as Provider,
    model: MODELS.anthropic[0]!,
    tools: tpl?.tools ?? ["web_search"],
    approval: tpl?.approval ?? ["send_email"],
    connections: [] as string[],
    checkin_minutes: tpl?.checkin_minutes ?? null,
  };
  const [f, setF] = useState({ ...init, checkin: init.checkin_minutes ? String(init.checkin_minutes) : "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { data: config } = useApi<{ providers: Provider[] }>("/api/config");
  const configured = config?.providers ?? [];
  const [providerTouched, setProviderTouched] = useState(false);
  // New Bots start on a provider that actually has a key, until the user picks one.
  const auto = !bot && !providerTouched && configured.length && !configured.includes(f.provider) ? configured[0]! : null;
  const provider = auto ?? f.provider;
  const model = auto ? MODELS[auto][0]! : f.model;
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));
  const { data: conn } = useApi<{ connections: Connection[] }>("/api/connections");
  const accounts = conn?.connections ?? [];
  const toggle = (k: "tools" | "approval" | "connections", id: string) =>
    set(k, f[k].includes(id) ? f[k].filter((x) => x !== id) : [...f[k], id]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = { ...f, provider, model, template: tpl?.id, checkin_minutes: f.checkin ? Number(f.checkin) : null };
      const saved = bot
        ? await api<Bot>(`/api/bots/${bot.slug}`, { method: "PATCH", json: body })
        : await api<Bot>("/api/bots", { method: "POST", json: body });
      refreshAll();
      if (onSaved) onSaved(saved);
      else router.push(`/bots/${saved.slug}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const label = "block text-sm font-medium mb-1.5";
  const input = "w-full rounded-lg border border-line bg-panel px-3 py-2 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/15";

  return (
    <form onSubmit={save} className={`${bot ? "" : "max-w-2xl mx-auto px-6 py-8"} space-y-6`}>
      {tpl && !bot && (
        <p className="rounded-lg bg-accent-soft px-3 py-2 text-sm text-accent">
          Starting from the <strong>{tpl.name}</strong> template. Change anything you like.
        </p>
      )}
      <div className="grid grid-cols-[5rem_1fr] gap-3">
        <div>
          <label className={label}>Icon</label>
          <input className={`${input} text-center text-lg`} value={f.emoji} onChange={(e) => set("emoji", e.target.value)} maxLength={8} />
        </div>
        <div>
          <label className={label}>Name</label>
          <input className={input} value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Invoice Bot" required />
        </div>
      </div>
      <div>
        <label className={label}>Role <span className="text-muted font-normal">(one line, shown to the team)</span></label>
        <input className={input} value={f.role} onChange={(e) => set("role", e.target.value)} placeholder="Matches invoices to POs" />
      </div>
      <div>
        <label className={label}>Job</label>
        <textarea className={`${input} min-h-36`} value={f.job} onChange={(e) => set("job", e.target.value)} required
          placeholder="Describe the job like you would to a new hire: what it owns, how it should work, what good looks like." />
      </div>

      <fieldset>
        <legend className={label}>Tools</legend>
        <p className="text-xs text-muted mb-2">Every Bot also has memory, a task list and can ask other Bots for help.</p>
        <div className="space-y-2">
          {OPTIONAL_TOOLS.map((t) => (
            <label key={t.id} className="flex items-start gap-2.5 rounded-lg border border-line bg-panel px-3 py-2 text-sm cursor-pointer">
              <input type="checkbox" className="mt-0.5 accent-indigo-600" checked={f.tools.includes(t.id)} onChange={() => toggle("tools", t.id)} />
              <span>
                <span className="font-medium">{t.label}</span>
                <span className="block text-xs text-muted">{t.help}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className={label}>Accounts</legend>
        <p className="text-xs text-muted mb-2">Connected accounts this Bot may use. Add more on the <a className="text-accent underline" href="/connections">Connections</a> page.</p>
        {accounts.length === 0 ? (
          <p className="text-sm text-muted">No accounts connected yet.</p>
        ) : (
          <div className="space-y-2">
            {accounts.map((a) => (
              <label key={a.name} className="flex items-center gap-2.5 rounded-lg border border-line bg-panel px-3 py-2 text-sm cursor-pointer">
                <input type="checkbox" className="accent-indigo-500" checked={f.connections.includes(a.name)} onChange={() => toggle("connections", a.name)} />
                <span className="font-medium">{a.label}</span>
                <span className="text-xs text-muted">{a.service} · {a.name}</span>
              </label>
            ))}
          </div>
        )}
      </fieldset>

      <fieldset>
        <legend className={label}>Ask me first before…</legend>
        <div className="flex flex-wrap gap-2">
          {[...GATEABLE_TOOLS, ...f.connections.map((c) => `${c}.*`)].map((t) => {
            const usable = gateable(f.tools, f.connections).includes(t);
            const on = usable && f.approval.includes(t);
            return (
            <label key={t} title={usable ? "" : "Enable this tool first"}
              className={`rounded-full border px-3 py-1 text-sm ${!usable ? "cursor-not-allowed border-line bg-panel text-muted/50 line-through" : on ? "cursor-pointer border-amber-300 bg-warn-soft text-warn" : "cursor-pointer border-line bg-panel text-muted"}`}>
              <input type="checkbox" className="sr-only" disabled={!usable} checked={on} onChange={() => toggle("approval", t)} />
              {toolLabel[t] ?? (t.endsWith(".*") ? `Any ${t.slice(0, -2)} action` : t)}
            </label>
            );
          })}
        </div>
      </fieldset>

      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <label className={label}>Takes initiative</label>
          <select className={input} value={f.checkin} onChange={(e) => set("checkin", e.target.value)}>
            {CHECKINS.map((c) => <option key={c.v} value={c.v}>{c.label}</option>)}
          </select>
        </div>
        <div>
          <label className={label}>Model</label>
          <div className="flex gap-2">
            <select className={`${input} w-36`} value={provider} onChange={(e) => {
              const p = e.target.value as Provider;
              setProviderTouched(true);
              setF((s) => ({ ...s, provider: p, model: MODELS[p][0]! }));
            }}>
              {(Object.keys(MODELS) as Provider[]).map((p) => (
                <option key={p} value={p}>{p}{config && !configured.includes(p) ? " (no key)" : ""}</option>
              ))}
            </select>
            <input className={input} list="models" value={model} onChange={(e) => { setProviderTouched(true); setF((s) => ({ ...s, provider, model: e.target.value })); }} />
            <datalist id="models">{MODELS[provider].map((m) => <option key={m} value={m} />)}</datalist>
          </div>
        </div>
      </div>

      {config && !configured.includes(provider) && (
        <p className="rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">
          No key for <strong>{provider}</strong> in .env, so this Bot can&apos;t reply until you add one and restart the worker.
        </p>
      )}
      <ErrorNote error={error} />
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : bot ? "Save changes" : "Hire Bot"}</Button>
      </div>
    </form>
  );
}
