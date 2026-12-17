import { connection, NextResponse } from "next/server";

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

/** Wrap a route handler: always dynamic; thrown errors become JSON { error } responses. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    await connection(); // outside the try: Next uses this to stop prerendering
    try {
      return await fn(...args);
    } catch (err) {
      const e = err as Error & { code?: string; errors?: Error[] };
      const message = e?.message || e?.errors?.[0]?.message || e?.code || String(err);
      console.error("[api]", message);
      const hint = /ECONNREFUSED|fetch failed|ECONNRESET/.test(message)
        ? " (is AgentOS running? see README: docker compose up)"
        : "";
      return json({ error: message + hint }, 500);
    }
  };
}

export type Ctx<P extends string> = { params: Promise<Record<P, string>> };
