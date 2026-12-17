"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, refreshAll, timeAgo } from "@/lib/client";
import { BotForm } from "../pages/BotForm";
import type { BotDetail } from "../pages/BotView";
import { fmtMinutes } from "../pages/HomeView";
import { Button, toolLabel } from "../ui";

type Tab = "memory" | "tasks" | "settings";

export function BotPanel({ detail, reload }: { detail: BotDetail; reload: () => void }) {
  const [tab, setTab] = useState<Tab>("memory");
  const [teach, setTeach] = useState("");
  const router = useRouter();
  const { bot, memories, tasks } = detail;
  const open = tasks.filter((t) => t.status === "open");

  async function addMemory(e: React.FormEvent) {
    e.preventDefault();
    if (!teach.trim()) return;
    await api(`/api/bots/${bot.slug}/memories`, { method: "POST", json: { content: teach } });
    setTeach("");
    reload();
  }
  async function forget(id: string) {
    await api(`/api/memories/${id}`, { method: "DELETE" });
    reload();
  }
  async function setTask(id: string, status: string) {
    await api(`/api/tasks/${id}`, { method: "PATCH", json: { status } });
    reload();
    refreshAll();
  }
  async function fire() {
    if (!confirm(`Remove ${bot.name}? Its conversations, memory and tasks are deleted.`)) return;
    await api(`/api/bots/${bot.slug}`, { method: "DELETE" });
    refreshAll();
    router.push("/");
  }

  const tabBtn = (t: Tab, label: string) => (
    <button onClick={() => setTab(t)}
      className={`px-3 h-14 text-sm border-b-2 -mb-px ${tab === t ? "border-accent text-ink font-medium" : "border-transparent text-muted hover:text-ink"}`}>
      {label}
    </button>
  );

  return (
    <aside className="w-80 shrink-0 border-l border-line bg-panel flex flex-col min-h-0">
      <div className="flex border-b border-line px-2">
        {tabBtn("memory", `Memory · ${memories.length}`)}
        {tabBtn("tasks", `Tasks · ${open.length}`)}
        {tabBtn("settings", "Settings")}
      </div>
      <div className="flex-1 overflow-y-auto p-4">
        {tab === "memory" && (
          <div className="space-y-3">
            <form onSubmit={addMemory} className="space-y-2">
              <textarea value={teach} onChange={(e) => setTeach(e.target.value)} rows={2}
                placeholder={`Teach ${bot.name} something, e.g. "Renewals default to annual billing"`}
                className="w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-accent" />
              <Button type="submit" variant="ghost" disabled={!teach.trim()}>Save to memory</Button>
            </form>
            {memories.length === 0 && <p className="text-sm text-muted">Nothing saved yet. {bot.name} saves what it learns as you work together.</p>}
            <ul className="space-y-2">
              {memories.map((m) => (
                <li key={m.id} className="group rounded-lg border border-line px-3 py-2 text-sm">
                  <p>{m.content}</p>
                  <div className="mt-1 flex text-[11px] text-muted">
                    {timeAgo(m.created_at)}
                    <button onClick={() => forget(m.id)} className="ml-auto opacity-0 group-hover:opacity-100 hover:text-bad">Forget</button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {tab === "tasks" && (
          <ul className="space-y-2">
            {tasks.length === 0 && <p className="text-sm text-muted">No tasks yet. Bots add tasks for follow-ups they own.</p>}
            {tasks.map((t) => (
              <li key={t.id} className="rounded-lg border border-line px-3 py-2">
                <label className="flex gap-2 text-sm">
                  <input type="checkbox" className="mt-0.5 accent-indigo-600" checked={t.status === "done"}
                    onChange={() => setTask(t.id, t.status === "done" ? "open" : "done")} />
                  <span className={t.status === "done" ? "line-through text-muted" : ""}>{t.title}</span>
                </label>
                {t.detail && <p className="mt-1 pl-6 text-xs text-muted whitespace-pre-wrap">{t.detail}</p>}
                {t.due && <p className="mt-1 pl-6 text-[11px] text-warn">due {t.due}</p>}
              </li>
            ))}
          </ul>
        )}

        {tab === "settings" && (
          <div className="space-y-5">
            <div className="rounded-lg bg-canvas p-3 text-xs text-muted space-y-1">
              <p><strong className="text-ink">Model:</strong> {bot.provider} / {bot.model}</p>
              <p><strong className="text-ink">Tools:</strong> {[...bot.tools].map((t) => toolLabel[t] ?? t).join(", ") || "teammate tools only"}</p>
              <p><strong className="text-ink">Asks first before:</strong> {bot.approval.map((t) => toolLabel[t] ?? t).join(", ") || "nothing"}</p>
              <p><strong className="text-ink">Initiative:</strong> {bot.checkin_minutes ? `checks in every ${fmtMinutes(bot.checkin_minutes)}` : "off"}</p>
            </div>
            <BotForm key={bot.slug + bot.checkin_gen + bot.job.length} bot={bot} onSaved={() => reload()} />
            <div className="border-t border-line pt-4">
              <Button variant="danger" onClick={fire}>Remove {bot.name}</Button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
