"use client";
import Link from "next/link";
import { api, refreshAll, timeAgo, useApi } from "@/lib/client";
import { Empty, ErrorNote, PageHeader } from "../ui";

interface Task {
  id: string; bot_slug: string; bot_name: string; bot_emoji: string;
  title: string; detail: string; status: string; due: string | null; created_at: string;
}

export function TasksView() {
  const { data, error, reload } = useApi<Task[]>("/api/tasks", 10000);
  const open = data?.filter((t) => t.status === "open") ?? [];
  const done = data?.filter((t) => t.status === "done") ?? [];

  async function toggle(t: Task) {
    await api(`/api/tasks/${t.id}`, { method: "PATCH", json: { status: t.status === "done" ? "open" : "done" } });
    reload();
    refreshAll();
  }

  const column = (title: string, rows: Task[]) => (
    <section>
      <h2 className="text-sm font-semibold uppercase tracking-wider text-muted mb-3">{title} · {rows.length}</h2>
      <ul className="space-y-2">
        {rows.map((t) => (
          <li key={t.id} className="rounded-xl border border-line bg-panel px-4 py-3">
            <div className="flex gap-3">
              <input type="checkbox" className="mt-1 accent-indigo-600" checked={t.status === "done"} onChange={() => toggle(t)} />
              <div className="min-w-0">
                <p className={`text-sm font-medium ${t.status === "done" ? "line-through text-muted" : ""}`}>{t.title}</p>
                {t.detail && <p className="mt-1 text-xs text-muted whitespace-pre-wrap line-clamp-4">{t.detail}</p>}
                <p className="mt-2 text-[11px] text-muted">
                  <Link href={`/bots/${t.bot_slug}`} className="hover:underline">{t.bot_emoji} {t.bot_name}</Link> · {timeAgo(t.created_at)}
                  {t.due && <span className="text-warn"> · due {t.due}</span>}
                </p>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );

  return (
    <>
      <PageHeader title="Tasks" subtitle="Everything your Bots are tracking" />
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-5xl mx-auto px-6 py-8">
          <ErrorNote error={error} />
          {data?.length === 0 ? (
            <Empty title="No tasks yet">Bots create tasks for follow-ups they own. Ask one to plan something.</Empty>
          ) : (
            <div className="grid md:grid-cols-2 gap-6">
              {column("Open", open)}
              {column("Done", done)}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
