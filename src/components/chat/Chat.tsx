"use client";
import { useEffect, useRef, useState } from "react";
import type { Bot } from "@/lib/catalog";
import { api, useApi } from "@/lib/client";
import { Markdown } from "../Markdown";
import { ErrorNote } from "../ui";
import { ApprovalCard, type PendingApproval } from "./ApprovalCard";
import { useRunActivity, type Activity } from "./activity";

interface Message {
  id: string;
  author: "user" | "bot";
  bot_slug: string | null;
  kind: "chat" | "handoff" | "checkin";
  content: string;
  run_id: string | null;
  status: "done" | "running" | "waiting_approval" | "failed";
  created_at: string;
}
interface ThreadData {
  thread: { id: string; title: string; kind: string };
  messages: Message[];
  approvals: Array<PendingApproval & { run_id: string }>;
}

export function Chat({ threadId, bot, onActivity }: { threadId: string; bot: Bot; onActivity: () => void }) {
  const { data, error, reload } = useApi<ThreadData>(`/api/threads/${threadId}`);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const live = data?.messages.filter((m) => m.run_id && (m.status === "running" || m.status === "waiting_approval")) ?? [];
  const liveIds = live.map((m) => m.run_id!);
  const activity = useRunActivity(liveIds, () => { reload(); onActivity(); });

  // Fallback poll while something is in flight (stream drops, handoffs started by the worker...).
  useEffect(() => {
    if (!live.length) return;
    const t = setInterval(reload, 4000);
    return () => clearInterval(t);
  }, [live.length, reload]);

  const count = data?.messages.length ?? 0;
  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [count, activity]);

  async function send(text: string) {
    setSending(true);
    setSendError(null);
    try {
      await api(`/api/threads/${threadId}`, { method: "POST", json: { text } });
      await reload();
      onActivity();
    } catch (e) {
      setSendError(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <div className="h-14 shrink-0 px-6 flex items-center border-b border-line bg-panel">
        <p className="font-medium truncate">{data?.thread.kind === "checkins" ? "⏰ Check-ins" : data?.thread.title ?? "…"}</p>
      </div>
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-3xl mx-auto px-6 py-6 space-y-5">
          <ErrorNote error={error} />
          {data?.messages.map((m) => (
            <MessageRow key={m.id} m={m} bot={bot} activity={m.run_id ? activity[m.run_id] : undefined}
              approvals={data.approvals.filter((a) => a.run_id === m.run_id)}
              onDecided={() => { reload(); onActivity(); }} />
          ))}
          <div ref={bottom} />
        </div>
      </div>
      <div className="px-6 pb-5">
        <div className="max-w-3xl mx-auto space-y-2">
          <ErrorNote error={sendError} />
          <Composer disabled={sending} placeholder={`Reply to ${bot.name}…`} onSend={send} />
        </div>
      </div>
    </>
  );
}

function MessageRow({ m, bot, activity, approvals, onDecided }: {
  m: Message; bot: Bot; activity?: Activity; approvals: PendingApproval[]; onDecided: () => void;
}) {
  if (m.author === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[80%] rounded-2xl rounded-br-md bg-accent px-4 py-2.5 text-sm text-white whitespace-pre-wrap">{m.content}</div>
      </div>
    );
  }
  const isHandoff = m.kind === "handoff";
  const who = isHandoff ? m.bot_slug : bot.name;
  return (
    <div className={`flex gap-3 ${isHandoff ? "pl-11" : ""}`}>
      {!isHandoff && <div className="grid place-items-center size-8 shrink-0 rounded-lg bg-panel border border-line text-base">{bot.emoji}</div>}
      <div className={`min-w-0 flex-1 ${isHandoff ? "rounded-xl border border-dashed border-line bg-panel/60 px-4 py-3" : ""}`}>
        <p className="text-xs text-muted mb-1">
          {isHandoff ? <>🤝 Handed off to <strong className="text-ink">{who}</strong></> : <strong className="text-ink">{who}</strong>}
          {m.kind === "checkin" && <span className="ml-2 rounded bg-accent-soft px-1.5 py-0.5 text-accent">check-in</span>}
        </p>
        {activity && activity.items.length > 0 && <Timeline a={activity} />}
        {m.status === "running" && !activity?.items.length && (
          <p className="text-sm text-muted"><span className="dot-pulse">●</span> working…</p>
        )}
        {approvals.map((a) => <ApprovalCard key={a.id} a={a} onDecided={onDecided} />)}
        {m.status === "waiting_approval" && approvals.length === 0 && (
          <p className="text-sm text-warn">⏸ Waiting for an approval…</p>
        )}
        {m.status === "done" && <Markdown text={m.content} className="text-sm leading-relaxed" />}
        {m.status === "failed" && (
          <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-bad">Couldn&apos;t finish: {m.content}</p>
        )}
      </div>
    </div>
  );
}

function Timeline({ a }: { a: Activity }) {
  return (
    <ul className="mb-2 space-y-1">
      {a.items.map((it) => (
        <li key={it.seq} className="flex items-center gap-2 text-xs text-muted">
          <span className={it.state === "running" ? "dot-pulse text-accent" : it.state === "failed" ? "text-bad" : "text-ok"}>
            {it.state === "running" ? "●" : it.state === "failed" ? "✕" : "✓"}
          </span>
          <span className={it.highlight ? "rounded bg-ok-soft px-1.5 py-0.5 text-ok" : ""}>{it.label}</span>
        </li>
      ))}
    </ul>
  );
}

export function Composer({ onSend, disabled, placeholder }: { onSend: (t: string) => void; disabled?: boolean; placeholder: string }) {
  const [text, setText] = useState("");
  const submit = () => {
    const t = text.trim();
    if (!t || disabled) return;
    onSend(t);
    setText("");
  };
  return (
    <div className="rounded-2xl border border-line bg-panel shadow-sm focus-within:border-accent/50">
      <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} rows={2}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }}
        className="w-full resize-none bg-transparent px-4 pt-3 text-sm outline-none" />
      <div className="flex items-center justify-between px-3 pb-2">
        <span className="text-[11px] text-muted">Enter to send · Shift+Enter for a new line</span>
        <button onClick={submit} disabled={disabled || !text.trim()}
          className="rounded-lg bg-accent px-3 py-1 text-sm font-medium text-white disabled:opacity-40">
          {disabled ? "Sending…" : "Send"}
        </button>
      </div>
    </div>
  );
}
