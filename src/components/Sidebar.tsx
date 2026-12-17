"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Bot } from "@/lib/catalog";
import { useApi } from "@/lib/client";

type BotRow = Bot & { open_tasks: number };

export function Sidebar() {
  const path = usePathname();
  const { data: bots, error } = useApi<BotRow[]>("/api/bots", 15000);
  const { data: approvals } = useApi<unknown[]>("/api/approvals", 5000);
  const pending = approvals?.length ?? 0;

  const item = (href: string, label: React.ReactNode, active: boolean) => (
    <Link
      key={href}
      href={href}
      className={`flex items-center gap-2 rounded-md px-2.5 py-1.5 text-sm transition-colors ${
        active ? "bg-side-2 text-white" : "text-side-ink hover:bg-side-2/60 hover:text-white"
      }`}
    >
      {label}
    </Link>
  );

  return (
    <aside className="w-64 shrink-0 bg-side text-side-ink flex flex-col h-full">
      <Link href="/" className="flex items-center gap-2 px-4 h-14 border-b border-white/5">
        <span className="grid place-items-center size-7 rounded-lg bg-accent text-white text-sm font-semibold">B</span>
        <span className="font-semibold text-white tracking-tight">Bot HQ</span>
      </Link>

      <nav className="p-2 space-y-0.5">
        <Link
          href="/bots/builder"
          className={`mb-2 flex items-center gap-2 rounded-md px-2.5 py-2 text-sm font-medium transition-colors ${
            path?.startsWith("/bots/builder") ? "bg-accent text-white" : "bg-accent/90 text-white hover:bg-accent"
          }`}
        >
          <span className="w-5 text-center">✨</span>New Bot
        </Link>
        {item("/", <><span className="w-5 text-center">⌂</span>Home</>, path === "/")}
        {item(
          "/approvals",
          <>
            <span className="w-5 text-center">✓</span>Approvals
            {pending > 0 && (
              <span className="ml-auto rounded-full bg-amber-500 text-black text-[11px] font-semibold px-1.5 min-w-5 text-center">
                {pending}
              </span>
            )}
          </>,
          path === "/approvals",
        )}
        {item("/tasks", <><span className="w-5 text-center">☰</span>Tasks</>, path === "/tasks")}
        {item("/marketplace", <><span className="w-5 text-center">✦</span>Marketplace</>, path === "/marketplace")}
        {item("/connections", <><span className="w-5 text-center">⇄</span>Connections</>, path === "/connections")}
      </nav>

      <div className="px-4 pt-4 pb-1 flex items-center justify-between text-[11px] uppercase tracking-wider text-white/40">
        Your Bots
        <Link href="/marketplace" className="text-white/50 hover:text-white text-base leading-none" title="Hire a Bot">
          +
        </Link>
      </div>
      <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
        {error && <p className="px-2.5 text-xs text-red-300">{error}</p>}
        {bots?.map((b) =>
          item(
            `/bots/${b.slug}`,
            <>
              <span className="w-5 text-center">{b.emoji}</span>
              <span className="truncate">{b.name}</span>
              {b.open_tasks > 0 && <span className="ml-auto text-[11px] text-white/40">{b.open_tasks}</span>}
            </>,
            path?.startsWith(`/bots/${b.slug}`) ?? false,
          ),
        )}
        {bots?.length === 0 && (
          <Link href="/marketplace" className="block mx-1 mt-1 rounded-md border border-dashed border-white/15 px-3 py-3 text-xs text-white/60 hover:text-white">
            No Bots yet. Hire your first one →
          </Link>
        )}
      </div>
      <div className="px-4 py-3 border-t border-white/5 text-[11px] text-white/35">Runs on AgentOS · durable, approvable</div>
    </aside>
  );
}
