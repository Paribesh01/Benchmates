export function PageHeader({ title, subtitle, children }: { title: React.ReactNode; subtitle?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="h-14 shrink-0 border-b border-line bg-panel px-6 flex items-center gap-3">
      <div className="min-w-0">
        <h1 className="font-semibold tracking-tight truncate">{title}</h1>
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
    primary: "bg-accent text-white hover:bg-indigo-700",
    ghost: "border border-line bg-panel hover:bg-canvas",
    danger: "border border-line bg-panel text-bad hover:bg-red-50",
    ok: "bg-ok text-white hover:bg-green-800",
  }[variant];
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${styles} ${className}`}
    />
  );
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line bg-panel px-6 py-10 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="mt-2 text-sm text-muted">{children}</div>}
    </div>
  );
}

export function ErrorNote({ error }: { error: string | null }) {
  if (!error) return null;
  return <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-bad">{error}</p>;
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
};
