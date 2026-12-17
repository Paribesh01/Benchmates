"use client";
import { useState } from "react";
import { accountGates, gateable, GATEABLE_TOOLS, MODELS, OPTIONAL_TOOLS, type Bot, type Connection, type Provider } from "@/lib/catalog";
import { api, useApi } from "@/lib/client";
import { Button, ErrorNote, toolLabel } from "../ui";

/** A Bot's settings: the parts that stay in the user's hands, plus its name and job. */
export function BotForm({ bot, onSaved }: { bot: Bot; onSaved: (b: Bot) => void }) {
  const [f, setF] = useState({ ...bot });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { data: config } = useApi<{ providers: Provider[] }>("/api/config");
  const configured = config?.providers ?? [];
  const { provider, model } = f;
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));
  const { data: conn } = useApi<{ connections: Connection[] }>("/api/connections");
  const accounts = conn?.connections ?? [];
  // Giving an account turns its "ask me first" on; untick that below to relax it.
  const toggleAccount = (name: string) =>
    setF((s) => s.connections.includes(name)
      ? { ...s, connections: s.connections.filter((c) => c !== name) }
      : { ...s, connections: [...s.connections, name], approval: [...new Set([...s.approval, ...accountGates(name)])] });
  const toggle = (k: "tools" | "approval", id: string) =>
    set(k, f[k].includes(id) ? f[k].filter((x) => x !== id) : [...f[k], id]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onSaved(await api<Bot>(`/api/bots/${bot.slug}`, { method: "PATCH", json: f }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const label = "block text-sm font-medium mb-1.5";
  const input = "w-full rounded-lg border border-line bg-panel px-3 py-2 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/15";

  return (
    <form onSubmit={save} className="space-y-6">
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
        <textarea className={`${input} min-h-36`} value={f.job} onChange={(e) => set("job", e.target.value)}
          placeholder="Describe the job like you would to a new hire: what it owns, how it should work, what good looks like." />
      </div>

      <fieldset>
        <legend className={label}>Tools</legend>
        <p className="text-xs text-muted mb-2">Every Bot also has memory, tasks, routines, reading web pages and asking other Bots.</p>
        <div className="space-y-2">
          {OPTIONAL_TOOLS.map((t) => (
            <label key={t.id} className="flex items-start gap-2.5 rounded-lg border border-line bg-panel px-3 py-2 text-sm cursor-pointer">
              <input type="checkbox" className="mt-0.5" checked={f.tools.includes(t.id)} onChange={() => toggle("tools", t.id)} />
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
                <input type="checkbox" checked={f.connections.includes(a.name)} onChange={() => toggleAccount(a.name)} />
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
          {[...new Set([...GATEABLE_TOOLS, ...f.connections.flatMap(accountGates)])].map((t) => {
            const usable = gateable(f.tools, f.connections).includes(t);
            const on = usable && f.approval.includes(t);
            return (
            <label key={t} title={usable ? "" : "Enable this tool first"}
              className={`relative rounded-full border px-3 py-1 text-sm ${!usable ? "cursor-not-allowed border-line bg-panel text-muted/50 line-through" : on ? "cursor-pointer border-warn/40 bg-warn-soft text-warn" : "cursor-pointer border-line bg-panel text-muted"}`}>
              <input type="checkbox" className="sr-only" disabled={!usable} checked={on} onChange={() => toggle("approval", t)} />
              {toolLabel[t] ?? (t.endsWith(".*") ? `Any ${t.slice(0, -2)} action` : t)}
            </label>
            );
          })}
        </div>
      </fieldset>

        <div>
          <label className={label}>Model</label>
          <div className="flex gap-2">
            <select className={`${input} w-36`} value={provider} onChange={(e) => {
              const p = e.target.value as Provider;
              setF((s) => ({ ...s, provider: p, model: MODELS[p][0]! }));
            }}>
              {(Object.keys(MODELS) as Provider[]).map((p) => (
                <option key={p} value={p}>{p}{config && !configured.includes(p) ? " (no key)" : ""}</option>
              ))}
            </select>
            <input className={input} list="models" value={model} onChange={(e) => set("model", e.target.value)} />
            <datalist id="models">{MODELS[provider].map((m) => <option key={m} value={m} />)}</datalist>
          </div>
        </div>

      {config && !configured.includes(provider) && (
        <p className="rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">
          No key for <strong>{provider}</strong> in .env, so this Bot can&apos;t reply until you add one and restart the worker.
        </p>
      )}
      <ErrorNote error={error} />
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save changes"}</Button>
      </div>
    </form>
  );
}
