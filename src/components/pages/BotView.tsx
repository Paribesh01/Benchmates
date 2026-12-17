"use client";
import { useParams } from "next/navigation";
import type { Bot, Schedule } from "@/lib/catalog";
import { refreshAll, useApi } from "@/lib/client";
import { Chat } from "../chat/Chat";
import { BotPanel } from "../chat/BotPanel";
import { ErrorNote } from "../ui";

export interface BotDetail {
  bot: Bot;
  memories: Array<{ id: string; content: string; created_at: string }>;
  tasks: Array<{ id: string; title: string; detail: string; status: string; due: string | null; created_at: string }>;
  schedules: Schedule[];
}

/** One Bot: its one ongoing chat, and what it knows and plans on the side. */
export function BotView() {
  const { slug } = useParams<{ slug: string }>();
  const { data, error, reload } = useApi<BotDetail>(`/api/bots/${slug}`, 10000);

  if (error) return <div className="p-6"><ErrorNote error={error} /></div>;
  if (!data || data.bot.slug !== slug) return <div className="flex-1 grid place-items-center text-muted text-sm">Loading…</div>;
  return (
    <div className="flex h-full min-h-0">
      <div className="flex-1 min-w-0 flex flex-col bg-canvas">
        <Chat key={slug} bot={data.bot} onActivity={refreshAll} />
      </div>
      <BotPanel key={slug} detail={data} reload={reload} />
    </div>
  );
}
