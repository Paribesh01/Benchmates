"use client";
import { useState } from "react";
import { api } from "@/lib/client";
import { toolLabel } from "../ui";

export interface PendingApproval {
  id: string;
  tool_name?: string;
  tool?: string;
  args: unknown;
}

/** Approve / edit / reject one gated action. */
export function ApprovalCard({ a, onDecided, children }: { a: PendingApproval; onDecided: () => void; children?: React.ReactNode }) {
  const tool = a.tool_name ?? a.tool ?? "action";
  const [args, setArgs] = useState(JSON.stringify(a.args, null, 2));
  const [editing, setEditing] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(decision: "approve" | "reject") {
    setBusy(true);
    setError(null);
    try {
      let edited: unknown;
      if (decision === "approve" && editing) edited = JSON.parse(args);
      await api(`/api/approvals/${a.id}`, { method: "POST", json: { decision, reason, args: edited } });
      onDecided();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  // Show the args the way a person reads them: one labelled field per line, long text as a body.
  const obj = a.args && typeof a.args === "object" && !Array.isArray(a.args) ? (a.args as Record<string, unknown>) : null;
  const fields = obj ? Object.entries(obj) : [];
  const body = fields.find(([, v]) => typeof v === "string" && v.length > 80);
  return (
    <div className="rounded-[14px] border border-gate-line bg-gate overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-[#2a2232] px-4 py-3">
        <span className="inline-flex items-center gap-2 font-semibold">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#f472b6" strokeWidth="2" strokeLinecap="round" aria-hidden><rect x="4" y="10" width="16" height="10" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>
          Needs approval · {toolLabel[tool] ?? tool.replace("__", " · ")}
        </span>
        {body && <span className="text-xs text-muted">{String(body[1]).length} chars</span>}
      </div>
      {children}
      <div className="px-4 py-3.5">
        {editing ? (
          <textarea value={args} onChange={(e) => setArgs(e.target.value)} rows={8} aria-label="Edit the action"
            className="w-full rounded-lg border border-line-2 bg-canvas p-2.5 font-mono text-xs outline-none focus:border-accent" />
        ) : obj ? (
          <dl className="flex flex-col gap-1.5">
            {fields.filter((f) => f !== body).map(([k, v]) => (
              <div key={k} className="flex gap-2 text-[13px]">
                <dt className="w-20 shrink-0 text-muted">{k}</dt>
                <dd className="min-w-0 break-words">{typeof v === "string" ? v : JSON.stringify(v)}</dd>
              </div>
            ))}
            {body && <dd className="mt-1.5 leading-[1.55] whitespace-pre-line">{String(body[1])}</dd>}
          </dl>
        ) : (
          <pre className="max-h-64 overflow-auto font-mono text-xs whitespace-pre-wrap">{args}</pre>
        )}
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Note for the Bot (optional, e.g. why you rejected)"
          className="mt-3 w-full rounded-lg border border-line-2 bg-canvas px-3 py-2 text-[13px] outline-none placeholder:text-muted focus:border-accent" />
        {error && <p className="mt-2 text-xs text-bad">{error}</p>}
        <div className="mt-3.5 flex flex-wrap gap-2">
          <button disabled={busy} onClick={() => decide("approve")}
            className="h-10 rounded-[10px] bg-ink px-[18px] text-sm font-semibold text-canvas hover:bg-white disabled:opacity-50">
            {editing ? "Approve with edits" : "Approve"}
          </button>
          <button disabled={busy} onClick={() => setEditing((v) => !v)}
            className="h-10 rounded-[10px] border border-[#2e3340] px-4 text-sm hover:bg-hover disabled:opacity-50">
            {editing ? "Cancel edit" : "Edit"}
          </button>
          <button disabled={busy} onClick={() => decide("reject")}
            className="h-10 rounded-[10px] border border-[#2e3340] px-4 text-sm text-bad hover:bg-bad-soft disabled:opacity-50">
            Reject
          </button>
        </div>
      </div>
    </div>
  );
}
