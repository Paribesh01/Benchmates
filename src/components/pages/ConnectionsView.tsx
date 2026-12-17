"use client";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { SERVICES, type Connection, type Service } from "@/lib/catalog";
import { api, refreshAll, timeAgo, useApi } from "@/lib/client";
import { ConnectForm, GoogleSetup } from "../ConnectForms";
import { Button, ErrorNote, PageHeader } from "../ui";

export function ConnectionsView() {
  const { data, error, reload } = useApi<{ connections: Connection[]; google: boolean; redirectUri: string }>("/api/connections");
  const params = useSearchParams();
  const [open, setOpen] = useState<Service["id"] | null>(null);
  const notice = params.get("connected") ? `Connected ${params.get("connected")}.` : null;
  const oauthError = params.get("error");

  async function disconnect(c: Connection) {
    if (!confirm(`Disconnect ${c.label}? Bots using it lose access.`)) return;
    await api(`/api/connections/${c.name}`, { method: "DELETE" });
    reload();
    refreshAll();
  }

  return (
    <>
      <PageHeader title="Connections" subtitle="Accounts your Bots can use. Credentials stay encrypted on your server." />
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-4xl mx-auto px-6 py-8 space-y-8">
          {notice && <p className="rounded-lg bg-ok-soft px-3 py-2 text-sm text-ok">{notice} Ask a bot to use it in its chat, or turn it on in the bot&apos;s Settings.</p>}
          <ErrorNote error={error ?? oauthError} />

          <section>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted mb-3">Connected</h2>
            {data?.connections.length === 0 && <p className="text-sm text-muted">Nothing connected yet.</p>}
            <ul className="space-y-2">
              {data?.connections.map((c) => {
                const svc = SERVICES.find((s) => s.id === c.service);
                return (
                  <li key={c.name} className="flex items-center gap-3 rounded-xl border border-line bg-panel px-4 py-3">
                    <span className="text-2xl">{svc?.icon}</span>
                    <div className="min-w-0">
                      <p className="font-medium">{c.label} <span className="text-xs text-muted font-normal">· {c.name}</span></p>
                      <p className="text-xs text-muted">
                        {c.meta.tools ? `${c.meta.tools.length} tools · ` : c.meta.features ? `${c.meta.features.map((f) => (f === "gmail" ? "Gmail" : "Calendar")).join(" and ")} · ` : ""}
                        {c.bots?.length ? `used by ${c.bots.join(", ")}` : "not given to any Bot yet"} · {timeAgo(c.created_at)}
                      </p>
                      {c.status === "error" && <p className="text-xs text-bad">{c.error}</p>}
                    </div>
                    <Button variant="danger" className="ml-auto" onClick={() => disconnect(c)}>Disconnect</Button>
                  </li>
                );
              })}
            </ul>
          </section>

          <section>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted mb-3">Add an account</h2>
            <div className="grid sm:grid-cols-2 gap-3">
              {SERVICES.map((s) => (
                <div key={s.id} className="rounded-xl border border-line bg-panel p-5">
                  <div className="flex items-center gap-3">
                    <span className="grid place-items-center size-10 rounded-xl bg-canvas text-xl">{s.icon}</span>
                    <p className="font-semibold">{s.name}</p>
                  </div>
                  <p className="mt-2 text-sm text-muted">{s.blurb}</p>
                  {s.id === "google" ? (
                    data && !data.google ? (
                      open === "google"
                        ? <GoogleSetup redirectUri={data.redirectUri} onDone={() => { setOpen(null); reload(); }} />
                        : <Button className="mt-4" onClick={() => setOpen("google")}>Set up</Button>
                    ) : (
                      // A plain form: a full page load to the route that redirects to Google's consent screen.
                      <form action="/api/connections/google/start" method="get">
                        <Button type="submit" className="mt-4">Sign in with Google</Button>
                      </form>
                    )
                  ) : open === s.id ? (
                    <ConnectForm service={s} onDone={() => { setOpen(null); reload(); refreshAll(); }} onCancel={() => setOpen(null)} />
                  ) : (
                    <Button className="mt-4" onClick={() => setOpen(s.id)}>Connect</Button>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
