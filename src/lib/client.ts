"use client";
import { useCallback, useEffect, useState } from "react";

export async function api<T = unknown>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  return data as T;
}

/** Tell every mounted view to reload (sidebar counts, lists...). */
export function refreshAll() {
  window.dispatchEvent(new Event("bothq:refresh"));
}

/** GET a JSON endpoint; reloads on refreshAll() and every `pollMs` when given. */
export function useApi<T>(url: string | null, pollMs?: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!url) return;
    try {
      setData(await api<T>(url));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [url]);
  useEffect(() => {
    const first = setTimeout(load, 0);
    const on = () => load();
    window.addEventListener("bothq:refresh", on);
    const t = pollMs ? setInterval(load, pollMs) : undefined;
    return () => {
      clearTimeout(first);
      window.removeEventListener("bothq:refresh", on);
      if (t) clearInterval(t);
    };
  }, [load, pollMs]);
  return { data, error, reload: load, setData };
}

export function timeAgo(iso: string): string {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

export const browserTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
