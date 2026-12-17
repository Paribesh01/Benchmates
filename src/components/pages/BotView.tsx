"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { TEMPLATES, type Bot } from "@/lib/catalog";
import { api, refreshAll, timeAgo, useApi } from "@/lib/client";
import { Chat, Composer } from "../chat/Chat";
import { BotPanel } from "../chat/BotPanel";
import { ErrorNote } from "../ui";

export interface BotDetail {
  bot: Bot;
  threads: Array<{ id: string; title: string; kind: string; updated_at: string }>;
  memories: Array<{ id: string; content: string; created_at: string }>;
  tasks: Array<{ id: string; title: string; detail: string; status: string; due: string | null; created_at: string }>;
}

export function BotView() {
  const { slug, threadId } = useParams<{ slug: string; threadId?: string }>();
  const router = useRouter();
  const { data, error, reload } = useApi<BotDetail>(`/api/bots/${slug}`, 10000);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  if (error) return <div className="p-6"><ErrorNote error={error} /></div>;
  if (!data) return <div className="flex-1 grid place-items-center text-muted text-sm">Loading…</div>;
  const { bot } = data;
  const starters = bot.system
    ? [
        "I need a Bot that chases unpaid invoices every week",
        "Hire someone to watch competitor launches and brief me",
        "Make a Bot that answers customer questions using our FAQ",
      ]
    : TEMPLATES.find((t) => t.id === bot.template)?.starters ?? [];

  async function startThread(text: string) {
    setSending(true);
    setSendError(null);
    try {
      const r = await api<{ threadId: string }>(`/api/bots/${slug}/threads`, { method: "POST", json: { text } });
      router.push(`/bots/${slug}/${r.threadId}`);
      reload();
    } catch (e) {
      setSendError(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex h-full min-h-0">
      {/* threads */}
      <div className="w-60 shrink-0 border-r border-line bg-panel flex flex-col">
        <div className="h-14 px-4 flex items-center gap-2 border-b border-line">
          <span className="text-xl">{bot.emoji}</span>
          <div className="min-w-0">
            <p className="font-semibold leading-tight truncate">{bot.name}</p>
            <p className="text-[11px] text-muted truncate">{bot.role || "AI teammate"}</p>
          </div>
        </div>
        <div className="p-2">
          <Link href={`/bots/${slug}`} className={`block rounded-md px-2.5 py-1.5 text-sm font-medium ${!threadId ? "bg-accent-soft text-accent" : "hover:bg-canvas"}`}>
            {bot.system ? "+ Hire another Bot" : "+ New conversation"}
          </Link>
        </div>
        <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-0.5">
          {data.threads.map((t) => (
            <Link key={t.id} href={`/bots/${slug}/${t.id}`}
              className={`block rounded-md px-2.5 py-1.5 ${t.id === threadId ? "bg-canvas" : "hover:bg-canvas/70"}`}>
              <p className="text-sm truncate">{t.kind === "checkins" ? "⏰ Check-ins" : t.title}</p>
              <p className="text-[11px] text-muted">{timeAgo(t.updated_at)}</p>
            </Link>
          ))}
        </div>
      </div>

      {/* conversation */}
      <div className="flex-1 min-w-0 flex flex-col bg-canvas">
        {threadId ? (
          <Chat key={threadId} threadId={threadId} bot={bot} onActivity={() => { reload(); refreshAll(); }} />
        ) : (
          <>
            <div className="flex-1 overflow-y-auto grid place-items-center px-6">
              <div className="max-w-xl w-full text-center">
                <div className="mx-auto grid place-items-center size-16 rounded-2xl bg-panel border border-line text-3xl">{bot.emoji}</div>
                <h2 className="mt-4 text-xl font-semibold">{bot.system ? "Who do you want to hire?" : `Give ${bot.name} some work`}</h2>
                <p className="mt-1 text-sm text-muted">
                  {bot.system
                    ? "Describe the teammate you need in your own words. The Builder asks a couple of questions and sets the Bot up for you."
                    : "Ask a question, hand over a task, or teach it how your team does things."}
                </p>
                {starters.length > 0 && (
                  <div className="mt-6 grid gap-2">
                    {starters.map((s) => (
                      <button key={s} disabled={sending} onClick={() => startThread(s)}
                        className="rounded-lg border border-line bg-panel px-4 py-2.5 text-left text-sm hover:border-accent/40">
                        {s}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="px-6 pb-5">
              <ErrorNote error={sendError} />
              <Composer disabled={sending} placeholder={bot.system ? "Describe the Bot you need…" : `Message ${bot.name}…`} onSend={startThread} />
            </div>
          </>
        )}
      </div>

      {!bot.system && <BotPanel detail={data} reload={reload} />}
    </div>
  );
}
