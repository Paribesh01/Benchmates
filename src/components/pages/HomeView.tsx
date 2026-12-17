"use client";
import Link from "next/link";
import type { Bot } from "@/lib/catalog";
import { TEMPLATES } from "@/lib/catalog";
import { useApi } from "@/lib/client";
import { ErrorNote, PageHeader } from "../ui";

type BotRow = Bot & { open_tasks: number; memories: number };

export function HomeView() {
  const { data: bots, error } = useApi<BotRow[]>("/api/bots");
  const { data: approvals } = useApi<unknown[]>("/api/approvals", 5000);

  return (
    <>
      <PageHeader title="Home" />
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-5xl mx-auto px-6 py-10 space-y-10">
          <section>
            <h2 className="text-3xl font-semibold tracking-tight">AI teammates that get work done.</h2>
            <p className="mt-2 text-muted max-w-2xl">
              Each Bot has its own job, remembers what your team teaches it, keeps a task list, hands work to other
              Bots, and checks in on its own. Anything risky waits for your yes.
            </p>
            <div className="mt-5 flex gap-2">
              <Link href="/bots/builder" className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">
                ✨ Create a Bot by chatting
              </Link>
              <Link href="/marketplace" className="rounded-lg border border-line bg-panel px-4 py-2 text-sm font-medium hover:bg-canvas">
                Browse Bots
              </Link>
            </div>
          </section>

          <ErrorNote error={error} />

          {(approvals?.length ?? 0) > 0 && (
            <Link href="/approvals" className="flex items-center gap-3 rounded-xl border border-amber-200 bg-warn-soft px-4 py-3 text-sm">
              <span className="text-lg">⏸</span>
              <span>
                <strong>{approvals!.length}</strong> action{approvals!.length > 1 ? "s are" : " is"} waiting for your approval.
              </span>
              <span className="ml-auto font-medium text-warn">Review →</span>
            </Link>
          )}

          <section>
            <h3 className="text-sm font-semibold uppercase tracking-wider text-muted mb-3">Your team</h3>
            {bots && bots.length > 0 ? (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {bots.map((b) => (
                  <Link key={b.slug} href={`/bots/${b.slug}`} className="group rounded-xl border border-line bg-panel p-4 hover:border-accent/40 hover:shadow-sm transition">
                    <div className="flex items-center gap-3">
                      <span className="grid place-items-center size-10 rounded-xl bg-canvas text-xl">{b.emoji}</span>
                      <div className="min-w-0">
                        <p className="font-medium truncate">{b.name}</p>
                        <p className="text-xs text-muted truncate">{b.role || "AI teammate"}</p>
                      </div>
                    </div>
                    <div className="mt-4 flex gap-4 text-xs text-muted">
                      <span>{b.open_tasks} open tasks</span>
                      <span>{b.memories} memories</span>
                      {b.checkin_minutes && <span>checks in every {fmtMinutes(b.checkin_minutes)}</span>}
                    </div>
                  </Link>
                ))}
              </div>
            ) : bots ? (
              <div className="grid sm:grid-cols-3 gap-3">
                {TEMPLATES.slice(0, 3).map((t) => (
                  <Link key={t.id} href={`/hire?template=${t.id}`} className="rounded-xl border border-dashed border-line bg-panel p-4 hover:border-accent/50">
                    <span className="text-2xl">{t.emoji}</span>
                    <p className="mt-2 font-medium">Hire {t.name}</p>
                    <p className="mt-1 text-xs text-muted">{t.blurb}</p>
                  </Link>
                ))}
              </div>
            ) : null}
          </section>
        </div>
      </div>
    </>
  );
}

export function fmtMinutes(m: number): string {
  if (m % 10080 === 0) return m === 10080 ? "week" : `${m / 10080}w`;
  if (m % 1440 === 0) return `${m / 1440}d`;
  if (m % 60 === 0) return `${m / 60}h`;
  return `${m}m`;
}
