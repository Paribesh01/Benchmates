"use client";
import { useEffect, useRef, useState } from "react";
import type { Bot } from "@/lib/catalog";
import { api, useApi } from "@/lib/client";
import { Markdown } from "../Markdown";
import { Avatar, ErrorNote } from "../ui";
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
  const { data: team } = useApi<Bot[]>("/api/bots", 30000);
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

  const waiting = data?.approvals.length ?? 0;
  const status = waiting ? `${waiting} waiting for you` : live.length ? "Working…" : bot.role || "AI teammate";
  return (
    <>
      <header className="h-16 shrink-0 px-6 flex items-center gap-3 border-b border-[#1c1f26]">
        <Avatar slug={bot.slug} emoji={bot.emoji} size={30} />
        <div className="min-w-0">
          <h1 className="text-base font-semibold truncate">{data?.thread.kind === "checkins" ? `${bot.name} · check-ins` : data?.thread.title ?? "…"}</h1>
          <p className={`text-xs truncate ${waiting ? "text-pink" : live.length ? "text-warn" : "text-muted"}`}>{bot.name} · {status}</p>
        </div>
      </header>
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-[820px] mx-auto px-6 py-6 flex flex-col gap-[22px]">
          <ErrorNote error={error} />
          {data?.messages.map((m) => (
            <MessageRow key={m.id} m={m} bot={bot} team={team ?? []} activity={m.run_id ? activity[m.run_id] : undefined}
              approvals={data.approvals.filter((a) => a.run_id === m.run_id)}
              onDecided={() => { reload(); onActivity(); }} />
          ))}
          <div ref={bottom} />
        </div>
      </div>
      <div className="px-6 pt-3 pb-5">
        <div className="max-w-[820px] mx-auto space-y-2">
          <ErrorNote error={sendError} />
          <Composer disabled={sending} placeholder={`Message ${bot.name}…`} onSend={send} />
        </div>
      </div>
    </>
  );
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

function MessageRow({ m, bot, team, activity, approvals, onDecided }: {
  m: Message; bot: Bot; team: Bot[]; activity?: Activity; approvals: PendingApproval[]; onDecided: () => void;
}) {
  if (m.author === "user") {
    return (
      <div className="self-end max-w-[70%] rounded-[16px_16px_4px_16px] bg-bubble px-4 py-3 leading-relaxed whitespace-pre-wrap">{m.content}</div>
    );
  }
  if (m.kind === "handoff") return <Handoff m={m} target={team.find((b) => b.slug === m.bot_slug)} activity={activity} approvals={approvals} onDecided={onDecided} />;
  return (
    <div className="flex gap-3">
      <Avatar slug={bot.slug} emoji={bot.emoji} />
      <div className="min-w-0 flex-1 flex flex-col gap-2.5">
        <div className="flex items-baseline gap-2">
          <span className="font-semibold">{bot.name}</span>
          <span className="text-xs text-muted">{clock(m.created_at)}</span>
          {m.kind === "checkin" && <span className="rounded-md bg-accent-soft px-1.5 py-0.5 text-[11px] text-[#b4aaff]">check-in</span>}
        </div>
        {activity && activity.items.length > 0 && <ToolChips a={activity} />}
        {m.status === "running" && !activity?.items.length && (
          <p className="inline-flex items-center gap-2 text-[13px] text-warn"><span className="dot-pulse size-[7px] rounded-full bg-warn" />Working</p>
        )}
        {approvals.map((a) => <ApprovalCard key={a.id} a={a} onDecided={onDecided} />)}
        {m.status === "waiting_approval" && approvals.length === 0 && <p className="text-[13px] text-pink">Waiting for an approval…</p>}
        {m.status === "done" && <Markdown text={m.content} className="leading-[1.55]" />}
        {m.status === "failed" && <Failed text={m.content} />}
      </div>
    </div>
  );
}

const Failed = ({ text }: { text: string }) => (
  <p className="rounded-xl border border-bad-line bg-bad-soft px-3.5 py-2.5 text-[13px] text-bad">Couldn&apos;t finish: {text}</p>
);

/** A handoff to another Bot: a compact card, like the design's "Handed to …" rows. */
function Handoff({ m, target, activity, approvals, onDecided }: {
  m: Message; target?: Bot; activity?: Activity; approvals: PendingApproval[]; onDecided: () => void;
}) {
  const name = target?.name ?? m.bot_slug ?? "a teammate";
  const state =
    m.status === "done" ? <span className="inline-flex items-center gap-1.5 text-xs text-ok"><Check />Done</span>
    : m.status === "failed" ? <span className="text-xs text-bad">Failed</span>
    : m.status === "waiting_approval" ? <span className="text-xs text-pink">Needs approval</span>
    : <span className="inline-flex items-center gap-1.5 text-xs text-warn"><span className="dot-pulse size-[7px] rounded-full bg-warn" />Working</span>;
  return (
    <div className="ml-11 flex flex-col gap-2">
      <details className="group rounded-xl border border-line bg-panel" open={m.status !== "done"}>
        <summary className="flex cursor-pointer list-none items-center gap-2.5 px-3 py-2.5">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8a919c" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          <Avatar slug={m.bot_slug ?? "x"} emoji={target?.emoji ?? "🤖"} size={20} />
          <span className="flex-1 min-w-0 truncate">Handed to <b className="font-semibold">{name}</b></span>
          {state}
        </summary>
        <div className="border-t border-line px-4 py-3 flex flex-col gap-2.5">
          {activity && activity.items.length > 0 && <ToolChips a={activity} />}
          {approvals.map((a) => <ApprovalCard key={a.id} a={a} onDecided={onDecided} />)}
          {m.status === "done" && <Markdown text={m.content} className="text-[13px] leading-[1.55]" />}
          {m.status === "failed" && <Failed text={m.content} />}
          {m.status === "running" && !activity?.items.length && <p className="text-[13px] text-muted">{name} is on it…</p>}
        </div>
      </details>
    </div>
  );
}

const Check = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12l5 5L20 7" /></svg>
);

function ToolChips({ a }: { a: Activity }) {
  // Model steps only matter while they run; approval waits already show as a card.
  const items = a.items.filter((it, i) =>
    !it.label.startsWith("Waiting for your approval") && (it.label !== "Thinking" || (it.state === "running" && i === a.items.length - 1)));
  if (!items.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-[#a9b0bb]">
      {items.map((it) => (
        <span key={it.seq}
          className={`inline-flex items-center gap-1.5 rounded-[7px] border px-2.5 py-1 ${it.highlight ? "border-ok-line bg-ok-soft text-ok" : it.state === "failed" ? "border-bad-line bg-bad-soft text-bad" : "border-line bg-panel"}`}>
          {it.state === "running" ? <span className="dot-pulse size-1.5 rounded-full bg-warn" /> : it.state === "failed" ? "✕" : null}
          {it.label}
        </span>
      ))}
    </div>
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
    <div className="flex items-end gap-2.5 rounded-2xl border border-[#23272f] bg-panel py-2.5 pr-2.5 pl-4 focus-within:border-accent/50">
      <label className="sr-only" htmlFor="composer">{placeholder}</label>
      <textarea id="composer" value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} rows={2}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }}
        className="flex-1 min-w-0 resize-none bg-transparent py-1.5 leading-normal outline-none placeholder:text-muted" />
      <button onClick={submit} disabled={disabled || !text.trim()} aria-label="Send"
        className="size-10 shrink-0 rounded-[10px] bg-accent text-canvas grid place-items-center disabled:opacity-40">
        {disabled ? <span className="dot-pulse size-2 rounded-full bg-canvas" /> : (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 19V5M6 11l6-6 6 6" /></svg>
        )}
      </button>
    </div>
  );
}
