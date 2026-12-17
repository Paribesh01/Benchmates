"use client";
import { useEffect, useRef, useState } from "react";
import { toolLabel } from "../ui";

export interface Activity {
  items: Array<{ seq: number; label: string; state: "running" | "done" | "failed"; highlight?: boolean }>;
}

function labelFor(name: string): { label: string; highlight?: boolean } | null {
  if (name.startsWith("llm:")) return { label: "Thinking" };
  if (name.startsWith("tool:")) {
    const tool = name.slice(5);
    if (tool === "save_memory") return { label: "Saved to memory", highlight: true };
    if (tool === "create_task") return { label: "Added a task", highlight: true };
    if (tool === "schedule_task") return { label: "Updated my schedule", highlight: true };
    if (tool === "update_profile") return { label: "Updated my job", highlight: true };
    return { label: toolLabel[tool] ?? tool };
  }
  return null; // internal steps (load-agent, resolve-tools, approvals)
}

/** Follow the live event streams of several runs; calls onFinish when one ends or parks for approval. */
export function useRunActivity(runIds: string[], onFinish: () => void): Record<string, Activity> {
  const [state, setState] = useState<Record<string, Activity>>({});
  const sources = useRef(new Map<string, EventSource>());
  const finish = useRef(onFinish);
  useEffect(() => {
    finish.current = onFinish;
  });
  const key = runIds.join(",");

  useEffect(() => {
    const wanted = new Set(key ? key.split(",") : []);
    for (const [id, es] of sources.current) if (!wanted.has(id)) { es.close(); sources.current.delete(id); }
    for (const id of wanted) {
      if (sources.current.has(id)) continue;
      const es = new EventSource(`/api/runs/${id}/events`);
      const names = new Map<number, string>();
      sources.current.set(id, es);
      es.onmessage = (msg) => {
        const ev = JSON.parse(msg.data) as { type: string; payload: Record<string, unknown> };
        const p = ev.payload ?? {};
        setState((s) => {
          const items = [...(s[id]?.items ?? [])];
          const upd = (seq: number, st: "done" | "failed") => {
            const i = items.findIndex((x) => x.seq === seq);
            if (i >= 0) items[i] = { ...items[i]!, state: st };
          };
          if (ev.type === "step_started") {
            const seq = p.seq as number;
            names.set(seq, p.name as string);
            const l = labelFor(p.name as string);
            if (l && !items.some((x) => x.seq === seq)) items.push({ seq, state: "running", ...l });
          } else if (ev.type === "step_completed") upd(p.seq as number, "done");
          else if (ev.type === "step_failed") upd(p.seq as number, "failed");
          else if (ev.type === "approval_requested") {
            items.push({ seq: 100000 + (p.seq as number), label: `Waiting for your approval: ${toolLabel[p.toolName as string] ?? p.toolName}`, state: "running" });
          } else if (ev.type === "approval_granted" || ev.type === "approval_rejected") {
            const i = items.findIndex((x) => x.seq >= 100000 && x.state === "running");
            if (i >= 0) items[i] = { ...items[i]!, state: ev.type === "approval_granted" ? "done" : "failed",
              label: ev.type === "approval_granted" ? "Approved" : "Rejected" };
          }
          return { ...s, [id]: { items } };
        });
        if (ev.type === "approval_requested") finish.current();
        if (ev.type.startsWith("run_") && ev.type !== "run_created" && ev.type !== "run_retried" || ev.type === "end") {
          es.close();
          sources.current.delete(id);
          finish.current();
        }
      };
      es.onerror = () => { es.close(); sources.current.delete(id); };
    }
  }, [key]);

  useEffect(() => () => { for (const es of sources.current.values()) es.close(); }, []);
  return state;
}
