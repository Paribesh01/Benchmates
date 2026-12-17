"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Bot } from "@/lib/catalog";
import { useApi } from "@/lib/client";
import { fmtMinutes } from "./pages/HomeView";
import { Avatar } from "./ui";

type BotRow = Bot & { open_tasks: number; working: number };

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="flex flex-col gap-1">
    <p className="mb-1 px-2 text-[11px] font-medium uppercase tracking-[0.06em] text-muted">{title}</p>
    {children}
  </div>
);

function Icon({ d }: { d: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

export function Sidebar() {
  const path = usePathname();
  const { data: bots, error } = useApi<BotRow[]>("/api/bots", 5000);
  const { data: approvals } = useApi<Array<{ botSlug: string }>>("/api/approvals", 5000);
  const pending = approvals?.length ?? 0;
  const waiting = (slug: string) => approvals?.filter((a) => a.botSlug === slug).length ?? 0;
  const routines = bots?.filter((b) => b.checkin_minutes) ?? [];

  const row = (href: string, active: boolean, children: React.ReactNode) => (
    <Link key={href} href={href} aria-current={active ? "page" : undefined}
      className={`flex items-center gap-2.5 rounded-[10px] p-2 transition-colors ${active ? "bg-side-2 text-white" : "text-ink hover:bg-side-2/60"}`}>
      {children}
    </Link>
  );
  const nav = (href: string, label: string, d: string, extra?: React.ReactNode) =>
    row(href, path === href, (
      <>
        <span className="w-8 grid place-items-center text-muted"><Icon d={d} /></span>
        <span className="text-side-ink">{label}</span>
        {extra}
      </>
    ));

  return (
    <nav aria-label="Bots and workspace" className="w-66 shrink-0 h-full bg-side border-r border-[#1c1f26] px-3 py-4 flex flex-col gap-5 overflow-y-auto text-sm">
      <div className="flex items-center justify-between px-1.5 py-1">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="size-7 rounded-lg bg-ink grid place-items-center">
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden>
              <path d="M4 12a8 8 0 1 0 8-8" fill="none" stroke="#0a0b0e" strokeWidth="3" strokeLinecap="round" />
              <circle cx="12" cy="12" r="2.6" fill="#0a0b0e" />
            </svg>
          </span>
          <span className="font-display text-lg font-semibold tracking-tight">Cadre</span>
        </Link>
        <Link href="/bots/builder" aria-label="New bot" title="Create a Bot by chatting"
          className="size-8 rounded-lg border border-line-2 bg-raised grid place-items-center hover:bg-hover">
          <Icon d="M12 5v14M5 12h14" />
        </Link>
      </div>

      <Section title="Primary">
        {row("/bots/builder", path?.startsWith("/bots/builder") ?? false, (
          <>
            <span className="size-8 rounded-[10px] bg-accent grid place-items-center shrink-0">
              <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden>
                <path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7-6.2-3.7-6.2 3.7 1.6-7L1.9 9.2l7.1-.6z" fill="#0a0b0e" />
              </svg>
            </span>
            <span className="flex flex-col min-w-0">
              <span className="font-medium">Bot Builder</span>
              <span className="text-xs text-muted">Hire a teammate by chatting</span>
            </span>
          </>
        ))}
      </Section>

      <Section title="Bots">
        {error && <p className="px-2 text-xs text-bad">{error}</p>}
        {bots?.map((b) => {
          const w = waiting(b.slug);
          return row(`/bots/${b.slug}`, path?.startsWith(`/bots/${b.slug}`) ?? false, (
            <>
              <Avatar slug={b.slug} emoji={b.emoji} />
              <span className="flex flex-col flex-1 min-w-0">
                <span className="font-medium truncate">{b.name}</span>
                <span className="text-xs text-muted truncate">{b.role || "AI teammate"}</span>
              </span>
              {w > 0 ? (
                <span className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-pink text-canvas text-[11px] font-semibold grid place-items-center" title={`${w} waiting for approval`}>{w}</span>
              ) : b.working > 0 ? (
                <span className="dot-pulse size-2 rounded-full bg-warn" title="Working" />
              ) : (
                <span className="size-2 rounded-full bg-ok" title="Idle" />
              )}
            </>
          ));
        })}
        {bots?.length === 0 && (
          <Link href="/bots/builder" className="mx-1 rounded-[10px] border border-dashed border-line-2 px-3 py-3 text-xs text-muted hover:text-ink">
            No Bots yet. Describe your first one →
          </Link>
        )}
      </Section>

      <Section title="Workspace">
        {nav("/", "Home", "M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z")}
        {nav("/approvals", "Approvals", "M6 10V7a6 6 0 0 1 12 0v3M4 10h16v11H4z",
          pending > 0 ? <span className="ml-auto min-w-[18px] h-[18px] px-1.5 rounded-full bg-pink text-canvas text-[11px] font-semibold grid place-items-center">{pending}</span> : null)}
        {nav("/tasks", "Tasks", "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01")}
        {nav("/marketplace", "Marketplace", "M4 7h16l-1 13H5zM9 7a3 3 0 0 1 6 0")}
        {nav("/connections", "Connections", "M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1")}
      </Section>

      {routines.length > 0 && (
        <Section title="Routines">
          {routines.map((b) => row(`/bots/${b.slug}#routine`, false, (
            <>
              <span className="w-8 grid place-items-center text-muted"><Icon d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2" /></span>
              <span className="flex flex-col min-w-0">
                <span className="text-side-ink truncate">{b.name} check-in</span>
                <span className="text-xs text-muted">Every {fmtMinutes(b.checkin_minutes!)}</span>
              </span>
            </>
          )))}
        </Section>
      )}

      <div className="mt-auto flex items-center gap-2.5 border-t border-[#1c1f26] p-2 pt-3.5">
        <span className="size-[30px] rounded-full bg-[#2a2e38] grid place-items-center text-xs font-semibold">You</span>
        <span className="flex flex-col">
          <span className="font-medium">Personal workspace</span>
          <span className="text-xs text-muted">Runs on AgentOS</span>
        </span>
      </div>
    </nav>
  );
}
