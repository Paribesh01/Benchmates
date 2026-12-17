"use client";
import { useEffect, useRef, useState } from "react";
import { CONNECTABLE, SERVICES, type ConnectCardMeta } from "@/lib/catalog";
import { useApi } from "@/lib/client";
import { ConnectForm, GoogleSetup } from "../ConnectForms";
import { ErrorNote } from "../ui";

const LinkIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" />
  </svg>
);

/** The box a Bot shows when it needs an app: connect it without leaving the chat. */
export function ConnectCard({ id, meta, name, botName, onConnected }: {
  id: string; meta: ConnectCardMeta; name: string; botName: string; onConnected: () => void;
}) {
  const app = CONNECTABLE.find((c) => c.id === meta.app)!;
  const google = app.service === "google";
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    if (open) box.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [open]);
  const { data, reload } = useApi<{ google: boolean; redirectUri: string }>(google && !meta.connected ? "/api/connections" : null);
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- an API route that redirects to Google
  const signIn = () => window.location.assign(`/api/connections/google/start?for=${app.id}&card=${id}`);

  return (
    <section ref={box} aria-label={`Connect ${name}`} className={`max-w-[520px] rounded-[14px] border bg-panel p-4 ${meta.connected ? "border-ok-line" : "border-line-2"}`}>
      <div className="flex items-center gap-3">
        <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-canvas text-xl">{app.icon}</span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold truncate">{name}</p>
          <p className="text-xs text-muted">{meta.connected ? <span className="[overflow-wrap:anywhere]">{meta.label}</span> : app.blurb}</p>
        </div>
        {meta.connected ? (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-ok-soft px-2.5 py-1.5 text-xs font-medium text-ok">✓ Connected</span>
        ) : !open && (
          <button onClick={() => (google && data?.google ? signIn() : setOpen(true))} disabled={google && !data}
            className="inline-flex h-10 shrink-0 items-center gap-2 rounded-[10px] bg-ink px-4 text-sm font-semibold text-canvas hover:bg-white disabled:opacity-50">
            <LinkIcon />Connect
          </button>
        )}
      </div>
      {!meta.connected && meta.error && <div className="mt-3"><ErrorNote error={meta.error} /></div>}
      {!meta.connected && open && (google ? (
        data && <GoogleSetup redirectUri={data.redirectUri} onDone={() => { reload(); signIn(); }} />
      ) : (
        <ConnectForm service={SERVICES.find((s) => s.id === app.service)!} card={id} initial={meta.fields} onDone={onConnected} onCancel={() => setOpen(false)} />
      ))}
      {!meta.connected && open && <p className="mt-3 text-[11px] text-muted">Stored encrypted on your server. {botName} and the AI model never see it.</p>}
    </section>
  );
}
