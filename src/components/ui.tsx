export function PageHeader({ title, subtitle, children }: { title: React.ReactNode; subtitle?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="h-16 shrink-0 border-b border-line bg-canvas px-6 flex items-center gap-3">
      <div className="min-w-0">
        <h1 className="text-base font-semibold truncate">{title}</h1>
      </div>
      {subtitle && <span className="text-sm text-muted truncate">{subtitle}</span>}
      <div className="ml-auto flex items-center gap-2">{children}</div>
    </header>
  );
}

export function Button({
  variant = "primary",
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "danger" | "ok" }) {
  const styles = {
    primary: "bg-accent text-canvas hover:brightness-110",
    ghost: "border border-line-2 bg-raised text-ink hover:bg-hover",
    danger: "border border-bad-line bg-bad-soft text-bad hover:brightness-125",
    ok: "bg-ink text-canvas font-semibold hover:bg-white",
  }[variant];
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-1.5 rounded-[9px] h-9 px-3.5 text-[13px] font-medium transition disabled:opacity-50 disabled:cursor-not-allowed ${styles} ${className}`}
    />
  );
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line-2 bg-panel px-6 py-10 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="mt-2 text-sm text-muted">{children}</div>}
    </div>
  );
}

export function ErrorNote({ error }: { error: string | null }) {
  if (!error) return null;
  return <p className="rounded-lg border border-bad-line bg-bad-soft px-3 py-2 text-sm text-bad">{error}</p>;
}

export const toolLabel: Record<string, string> = {
  web_search: "Web search",
  http_request: "HTTP request",
  send_email: "Send email",
  save_memory: "Save memory",
  search_memory: "Search memory",
  create_task: "Create task",
  list_tasks: "List tasks",
  update_task: "Update task",
  ask_bot: "Ask a teammate Bot",
  schedule_task: "Schedule",
  cancel_schedule: "Cancel a schedule",
  update_profile: "Update job",
  use_account: "Use a connected account",
  read_page: "Read a web page",
  offer_connect: "Connect an app",
  gmail_search: "Search Gmail",
  gmail_read: "Read a mail",
  gmail_draft: "Write a draft",
  gmail_send: "Send from Gmail",
  calendar_list: "Check the calendar",
  calendar_save: "Save a calendar event",
  calendar_delete: "Delete a calendar event",
};

/** A stable color per Bot, like the design's colored tiles. */
const PALETTE = ["#8b7cf6", "#2dd4bf", "#f5b544", "#f472b6", "#60a5fa", "#a3e635", "#fb923c", "#22d3ee"];
export function botColor(slug: string): string {
  let h = 0;
  for (const c of slug) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length]!;
}

export function Avatar({ slug, emoji, size = 32 }: { slug: string; emoji: string; size?: number }) {
  return (
    <span
      aria-hidden
      className="inline-grid place-items-center shrink-0"
      style={{ width: size, height: size, borderRadius: size * 0.31, background: botColor(slug), fontSize: size * 0.5 }}
    >
      {emoji}
    </span>
  );
}
