"use client";
import { useState } from "react";
import { api } from "@/lib/client";
import { Button, toolLabel } from "../ui";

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

  return (
    <div className="my-2 rounded-xl border border-amber-200 bg-warn-soft p-4">
      <p className="text-sm font-medium text-warn">⏸ Wants to: {toolLabel[tool] ?? tool}</p>
      {children}
      {editing ? (
        <textarea value={args} onChange={(e) => setArgs(e.target.value)} rows={8}
          className="mt-2 w-full rounded-lg border border-amber-200 bg-white p-2 font-mono text-xs outline-none" />
      ) : (
        <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-white/70 p-2 font-mono text-xs whitespace-pre-wrap">{args}</pre>
      )}
      <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Note for the Bot (optional, e.g. why you rejected)"
        className="mt-2 w-full rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-sm outline-none" />
      {error && <p className="mt-2 text-xs text-bad">{error}</p>}
      <div className="mt-3 flex gap-2">
        <Button variant="ok" disabled={busy} onClick={() => decide("approve")}>{editing ? "Approve with edits" : "Approve"}</Button>
        <Button variant="ghost" disabled={busy} onClick={() => setEditing((v) => !v)}>{editing ? "Cancel edit" : "Edit"}</Button>
        <Button variant="danger" disabled={busy} onClick={() => decide("reject")}>Reject</Button>
      </div>
    </div>
  );
}
