"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, refreshAll, timeAgo } from "@/lib/client";
import { describeWhen, formatAt, shortAt } from "@/lib/when";
import { BotForm } from "../pages/BotForm";
import type { BotDetail } from "../pages/BotView";
import { Button } from "../ui";

type Tab = "memory" | "tasks" | "routines" | "settings";

export function BotPanel({ detail, reload }: { detail: BotDetail; reload: () => void }) {
  const [tab, setTab] = useState<Tab>("memory");
  const [teach, setTeach] = useState("");
  const router = useRouter();
  const { bot, memories, tasks, schedules } = detail;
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
  async function cancel(id: string, title: string) {
    if (!confirm(`Stop "${title}"?`)) return;
    await api(`/api/schedules/${id}`, { method: "DELETE" });
    reload();
    refreshAll();
  }
  async function fire() {
    if (!confirm(`Remove ${bot.name}? Its chat, memory, tasks and routines are deleted.`)) return;
    await api(`/api/bots/${bot.slug}`, { method: "DELETE" });
    refreshAll();
    router.push("/");
  }

  const tabBtn = (t: Tab, label: string) => (
    <button onClick={() => setTab(t)}
      className={`flex-1 h-8 rounded-lg text-[12.5px] ${tab === t ? "bg-hover text-ink font-medium" : "text-muted hover:text-ink"}`}>
      {label}
    </button>
  );

  return (
    <aside aria-label={`${bot.name} details`} className="w-78 shrink-0 border-l border-[#1c1f26] bg-side flex flex-col min-h-0">
      <div className="px-[18px] pt-5 grid grid-cols-2 gap-2">
        <Stat label="Memories" value={memories.length} />
        <Stat label="Open tasks" value={open.length} />
        <Stat label="Routines" value={schedules.length} />
        <Stat label="Next up" value={schedules[0] ? shortAt(schedules[0].next_at!, schedules[0].timezone) : "–"} />
      </div>
      <div className="mx-[18px] mt-5 flex gap-1 rounded-[10px] border border-line bg-panel p-1">
        {tabBtn("memory", "Memory")}
        {tabBtn("tasks", "Tasks")}
        {tabBtn("routines", "Routines")}
        {tabBtn("settings", "Settings")}
      </div>
      <div className="flex-1 overflow-y-auto px-[18px] py-4">
        {tab === "memory" && (
          <div className="space-y-3">
            <form onSubmit={addMemory} className="space-y-2">
              <textarea value={teach} onChange={(e) => setTeach(e.target.value)} rows={2}
                placeholder={`Teach ${bot.name} something, e.g. "Renewals default to annual billing"`}
                className="w-full rounded-[10px] border border-line bg-panel px-3 py-2 text-[13px] outline-none placeholder:text-muted focus:border-accent" />
              <Button type="submit" variant="ghost" disabled={!teach.trim()}>Save to memory</Button>
            </form>
            {memories.length === 0 && <p className="text-sm text-muted">Nothing saved yet. {bot.name} saves what it learns as you work together.</p>}
            <ul className="space-y-2">
              {memories.map((m) => (
                <li key={m.id} className="group rounded-[10px] border border-line bg-panel px-3 py-2.5 text-[13px] leading-[1.45] text-ink-2">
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
              <li key={t.id} className="rounded-[10px] border border-line bg-panel px-3 py-2.5">
                <label className="flex gap-2 text-sm">
                  <input type="checkbox" className="mt-0.5" checked={t.status === "done"}
                    onChange={() => setTask(t.id, t.status === "done" ? "open" : "done")} />
                  <span className={t.status === "done" ? "line-through text-muted" : ""}>{t.title}</span>
                </label>
                {t.detail && <p className="mt-1 pl-6 text-xs text-muted whitespace-pre-wrap">{t.detail}</p>}
                {t.due && <p className="mt-1 pl-6 text-[11px] text-warn">due {t.due}</p>}
              </li>
            ))}
          </ul>
        )}

        {tab === "routines" && (
          <ul className="space-y-2">
            {schedules.length === 0 && <p className="text-sm text-muted">Nothing scheduled. Ask in the chat, like &ldquo;every morning at 9, send me a summary of AI news&rdquo;.</p>}
            {schedules.map((s) => (
              <li key={s.id} className="rounded-[10px] border border-line bg-panel px-3 py-2.5 text-[13px]">
                <div className="flex items-baseline gap-2">
                  <p className="flex-1 min-w-0 font-medium">{s.title}</p>
                  <button onClick={() => cancel(s.id, s.title)} aria-label={`Stop ${s.title}`} className="text-[11px] text-muted hover:text-bad">Stop</button>
                </div>
                <p className="mt-0.5 text-xs text-accent">{describeWhen(s.spec, s.timezone)}</p>
                <p className="mt-1.5 text-xs text-muted">{s.instruction}</p>
                {s.spec.repeat !== "once" && <p className="mt-1.5 text-[11px] text-muted">Next: {formatAt(s.next_at!, s.timezone)}</p>}
              </li>
            ))}
          </ul>
        )}

        {tab === "settings" && (
          <div className="space-y-5">
            <p className="text-xs text-muted">You can change its job and routines by just telling {bot.name} in the chat.</p>
            <BotForm key={JSON.stringify(bot)} bot={bot} onSaved={() => { reload(); refreshAll(); }} />
            <div className="border-t border-line pt-4">
              <Button variant="danger" onClick={fire}>Remove {bot.name}</Button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-line bg-panel p-3">
      <div className="text-xs text-muted">{label}</div>
      <div className="mt-1 text-lg font-semibold truncate">{value}</div>
    </div>
  );
}
