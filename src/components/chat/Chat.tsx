"use client";
import { Fragment, useEffect, useRef, useState } from "react";
import { TEMPLATES, type Bot, type ConnectCardMeta } from "@/lib/catalog";
import { api, browserTimezone, useApi } from "@/lib/client";
import { Markdown } from "../Markdown";
import { Avatar, ErrorNote } from "../ui";
import { ApprovalCard, type PendingApproval } from "./ApprovalCard";
import { ConnectCard } from "./ConnectCard";
import { useRunActivity, type Activity } from "./activity";

interface Message {
  id: string;
  author: "user" | "bot";
  bot_slug: string | null;
  kind: "chat" | "handoff" | "request" | "scheduled" | "connect";
  meta: ConnectCardMeta | null;
  label: string | null;
  ikey: string | null;
  content: string;
  run_id: string | null;
  status: "done" | "running" | "waiting_approval" | "failed";
  created_at: string;
}
interface ChatData {
  messages: Message[];
  approvals: Array<PendingApproval & { run_id: string }>;
  more: boolean;
}

/** What a new Bot offers in the first chat. Picking one just sends it. */
const QUICK_STARTS = [
  { label: "Schedule a task", hint: "Every morning, every Friday…", text: "I want to schedule a task.", icon: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2" },
  { label: "Remind me about something", hint: "In an hour, tomorrow at 9…", text: "I want you to remind me about something.", icon: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4" },
  { label: "Research a topic", hint: "Read the web and brief me", text: "I want you to research a topic.", icon: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4" },
  { label: "Connect an account", hint: "Gmail, Calendar, GitHub and more", text: "I want to connect one of my apps. Which ones can I connect?", icon: "M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" },
];

export function Chat({ bot, onActivity }: { bot: Bot; onActivity: () => void }) {
  const [limit, setLimit] = useState(100);
  // Polls because routines and other Bots can write here at any time.
  const { data, error, reload } = useApi<ChatData>(`/api/bots/${bot.slug}/chat?limit=${limit}`, 4000);
  const { data: team } = useApi<Bot[]>("/api/bots", 30000);
  const [sending, setSending] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const live = data?.messages.filter((m) => m.run_id && (m.status === "running" || m.status === "waiting_approval")) ?? [];
  const liveIds = [...new Set(live.map((m) => m.run_id!))];
  const activity = useRunActivity(liveIds, () => { reload(); onActivity(); });

  // Connect cards sit under the reply of the run that showed them.
  const cards = data?.messages.filter((m) => m.kind === "connect") ?? [];
  const runs = new Set(data?.messages.map((m) => m.run_id));
  const rows = data?.messages.filter((m) => m.kind !== "connect" || !runs.has(m.meta!.run)) ?? [];
  const last = data?.messages.at(-1);
  const lastKey = last && `${last.id}:${last.status}`;
  useEffect(() => {
    const el = scroller.current;
    el?.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [lastKey, activity, sending]);

  async function send(text: string) {
    setSending(text);
    setSendError(null);
    try {
      await api(`/api/bots/${bot.slug}/chat`, { method: "POST", json: { text, timezone: browserTimezone() } });
      await reload();
      onActivity();
    } catch (e) {
      setSendError(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(null);
    }
  }

  async function retry(id: string) {
    setSendError(null);
    try {
      await api(`/api/bots/${bot.slug}/chat`, { method: "POST", json: { retry: id } });
      await reload();
    } catch (e) {
      setSendError(e instanceof Error ? e.message : String(e));
    }
  }

  const waiting = data?.approvals.length ?? 0;
  const status = waiting ? `${waiting} waiting for you` : live.length ? "Working…" : bot.role || "AI teammate";
  const fresh = data && !data.more && !sending && !data.messages.some((m) => m.author === "user");
  const starters = TEMPLATES.find((t) => t.id === bot.template)?.starters ?? [];
  return (
    <>
      <header className="h-16 shrink-0 px-6 flex items-center gap-3 border-b border-[#1c1f26]">
        <Avatar slug={bot.slug} emoji={bot.emoji} size={30} />
        <div className="min-w-0">
          <h1 className="text-base font-semibold truncate">{bot.name}</h1>
          <p className={`text-xs truncate ${waiting ? "text-pink" : live.length ? "text-warn" : "text-muted"}`}>{status}</p>
        </div>
      </header>
      <div ref={scroller} className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-[820px] mx-auto px-6 py-6 flex flex-col gap-[22px]">
          <ErrorNote error={error} />
          {data?.more && (
            <button onClick={() => setLimit((n) => n + 200)} className="self-center text-xs text-muted hover:text-ink">Show earlier messages</button>
          )}
          {data && rows.map((m, i) => (
            <Fragment key={m.id}>
              {day(m.created_at) !== (i > 0 ? day(rows[i - 1]!.created_at) : today()) && (
                <p className="self-center text-[11px] text-muted">{day(m.created_at) === today() ? "Today" : day(m.created_at)}</p>
              )}
              <MessageRow m={m} bot={bot} team={team ?? []} activity={m.run_id ? activity[m.run_id] : undefined}
                approvals={data.approvals.filter((a) => a.run_id === m.run_id)}
                onDecided={() => { reload(); onActivity(); }}
                cards={m.run_id ? cards.filter((c) => c.meta!.run === m.run_id) : []}
                onRetry={m === last && m.ikey?.startsWith("reply:") ? () => retry(m.id) : undefined} />
            </Fragment>
          ))}
          {sending && <UserBubble text={sending} pending />}
          {fresh && (
            <div className="ml-11 flex flex-col gap-2.5">
              <div className="grid sm:grid-cols-2 gap-2.5">
                {QUICK_STARTS.map((s) => (
                  <button key={s.label} onClick={() => send(s.text)}
                    className="flex items-center gap-3 rounded-xl border border-line bg-panel px-3.5 py-3 text-left hover:border-accent/50 hover:bg-raised">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-accent" aria-hidden><path d={s.icon} /></svg>
                    <span className="min-w-0">
                      <span className="block font-medium">{s.label}</span>
                      <span className="block text-xs text-muted">{s.hint}</span>
                    </span>
                  </button>
                ))}
              </div>
              {starters.map((s) => (
                <button key={s} onClick={() => send(s)} className="rounded-xl border border-line bg-panel px-3.5 py-2.5 text-left text-[13px] text-ink-2 hover:border-accent/50 hover:bg-raised">{s}</button>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="px-6 pt-3 pb-5">
        <div className="max-w-[820px] mx-auto space-y-2">
          <ErrorNote error={sendError} />
          <Composer disabled={sending !== null} placeholder={`Message ${bot.name}…`} onSend={send} />
        </div>
      </div>
    </>
  );
}

const day = (iso: string | Date) => new Date(iso).toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
const today = () => day(new Date());

const UserBubble = ({ text, pending }: { text: string; pending?: boolean }) => (
  <div className={`self-end max-w-[70%] rounded-[16px_16px_4px_16px] bg-bubble px-4 py-3 leading-relaxed whitespace-pre-wrap ${pending ? "opacity-60" : ""}`}>{text}</div>
);

const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

function MessageRow({ m, bot, team, activity, approvals, cards, onDecided, onRetry }: {
  m: Message; bot: Bot; team: Bot[]; activity?: Activity; approvals: PendingApproval[]; cards: Message[]; onDecided: () => void; onRetry?: () => void;
}) {
  if (m.author === "user") return <UserBubble text={m.content} />;
  const connect = (c: Message) => <ConnectCard key={c.id} id={c.id} meta={c.meta!} name={c.label ?? "App"} botName={bot.name} onConnected={onDecided} />;
  if (m.kind === "connect") return <div className="ml-11">{connect(m)}</div>;
  if (m.kind === "request") return <Request m={m} from={team.find((b) => b.slug === m.bot_slug)} />;
  if (m.kind === "handoff") return <Handoff m={m} target={team.find((b) => b.slug === m.bot_slug)} activity={activity} approvals={approvals} onDecided={onDecided} />;
  return (
    <div className="flex gap-3">
      <Avatar slug={bot.slug} emoji={bot.emoji} />
      <div className="min-w-0 flex-1 flex flex-col gap-2.5">
        <div className="flex items-baseline gap-2">
          <span className="font-semibold">{bot.name}</span>
          <span className="text-xs text-muted">{clock(m.created_at)}</span>
          {m.kind === "scheduled" && <span className="truncate rounded-md bg-accent-soft px-1.5 py-0.5 text-[11px] text-[#b4aaff]" title="Scheduled">⏰ {m.label}</span>}
        </div>
        {activity && activity.items.length > 0 && <ToolChips a={activity} done={m.status === "done" || m.status === "failed"} />}
        {m.status === "running" && !activity?.items.length && (
          <p className="inline-flex items-center gap-2 text-[13px] text-warn"><span className="dot-pulse size-[7px] rounded-full bg-warn" />Working</p>
        )}
        {approvals.map((a) => <ApprovalCard key={a.id} a={a} onDecided={onDecided} />)}
        {m.status === "waiting_approval" && approvals.length === 0 && <p className="text-[13px] text-pink">Waiting for an approval…</p>}
        {m.status === "done" && <Markdown text={m.content} className="leading-[1.55]" />}
        {m.status === "failed" && <Failed text={m.content} onRetry={onRetry} />}
        {m.status !== "running" && cards.map(connect)}
      </div>
    </div>
  );
}

const Failed = ({ text, onRetry }: { text: string; onRetry?: () => void }) => (
  <div className="flex items-center gap-3 rounded-xl border border-bad-line bg-bad-soft px-3.5 py-2.5 text-[13px] text-bad">
    <p className="min-w-0 flex-1 [overflow-wrap:anywhere]">Couldn&apos;t finish: {text}</p>
    {onRetry && <button onClick={onRetry} className="shrink-0 rounded-lg border border-bad-line px-2.5 py-1 font-medium hover:brightness-125">Try again</button>}
  </div>
);

/** Another Bot asked this one for something. The answer follows as a normal message. */
function Request({ m, from }: { m: Message; from?: Bot }) {
  return (
    <details className="ml-11 rounded-xl border border-line bg-panel">
      <summary className="flex cursor-pointer list-none items-center gap-2.5 px-3 py-2.5">
        <Avatar slug={m.bot_slug ?? "x"} emoji={from?.emoji ?? "🤖"} size={20} />
        <span className="flex-1 min-w-0 truncate"><b className="font-semibold">{from?.name ?? m.bot_slug}</b> asked: <span className="text-ink-2">{m.content}</span></span>
        <span className="text-xs text-muted">{clock(m.created_at)}</span>
      </summary>
      <p className="border-t border-line px-4 py-3 text-[13px] leading-[1.55] whitespace-pre-wrap">{m.content}</p>
    </details>
  );
}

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
          {activity && activity.items.length > 0 && <ToolChips a={activity} done={m.status === "done" || m.status === "failed"} />}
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

function ToolChips({ a, done }: { a: Activity; done: boolean }) {
  // Model steps only matter while they run; approval waits already show as a card.
  const items = a.items.filter((it, i) => !(done && it.state === "running") &&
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

function Composer({ onSend, disabled, placeholder }: { onSend: (t: string) => void; disabled?: boolean; placeholder: string }) {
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
