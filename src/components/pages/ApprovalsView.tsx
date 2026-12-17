"use client";
import Link from "next/link";
import type { Bot } from "@/lib/catalog";
import { refreshAll, timeAgo, useApi } from "@/lib/client";
import { ApprovalCard } from "../chat/ApprovalCard";
import { Empty, ErrorNote, PageHeader } from "../ui";

interface Row { id: string; tool: string; args: unknown; createdAt: string; botSlug: string; threadId: string | null }

export function ApprovalsView() {
  const { data, error, reload } = useApi<Row[]>("/api/approvals", 5000);
  const { data: bots } = useApi<Bot[]>("/api/bots");
  const bySlug = new Map(bots?.map((b) => [b.slug, b]));

  return (
    <>
      <PageHeader title="Approvals" subtitle="Actions your Bots want to take. Nothing happens until you decide." />
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-3xl mx-auto px-6 py-8 space-y-4">
          <ErrorNote error={error} />
          {data?.length === 0 && <Empty title="All clear">No Bot is waiting on you.</Empty>}
          {data?.map((a) => {
            const b = bySlug.get(a.botSlug);
            return (
              <ApprovalCard key={a.id} a={a} onDecided={() => { reload(); refreshAll(); }}>
                <p className="mt-1 text-xs text-muted">
                  {b ? `${b.emoji} ${b.name}` : a.botSlug} · {timeAgo(a.createdAt)}
                  {a.threadId && (
                    <> · <Link className="underline" href={`/bots/${a.botSlug}/${a.threadId}`}>open conversation</Link></>
                  )}
                </p>
              </ApprovalCard>
            );
          })}
        </div>
      </div>
    </>
  );
}
