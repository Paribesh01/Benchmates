"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { TEMPLATES, type Bot } from "@/lib/catalog";
import { api, browserTimezone, refreshAll } from "@/lib/client";
import { Avatar, Button, ErrorNote, PageHeader } from "../ui";

/** The + page: a name, a description, and you're in the chat. ?template= fills both in. */
export function NewBotView() {
  const id = useSearchParams().get("template");
  return <NewBotDialog key={id} template={TEMPLATES.find((t) => t.id === id)} />;
}

function NewBotDialog({ template }: { template?: (typeof TEMPLATES)[number] }) {
  const router = useRouter();
  const [name, setName] = useState(template?.name ?? "");
  const [description, setDescription] = useState(template?.job ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const bot = await api<Bot>("/api/bots", {
        method: "POST",
        json: { name, description, template: template?.id, timezone: browserTimezone() },
      });
      refreshAll();
      router.push(`/bots/${bot.slug}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  const field = "w-full rounded-[10px] border border-line-2 bg-canvas px-3.5 py-2.5 text-sm outline-none placeholder:text-muted focus:border-accent";
  return (
    <>
      <PageHeader title="New bot" />
      <div className="flex-1 overflow-y-auto grid place-items-center px-6 py-10">
        <form onSubmit={create} aria-labelledby="new-bot" className="w-full max-w-[460px] rounded-2xl border border-line-2 bg-panel p-7 shadow-2xl shadow-black/40">
          <Avatar slug={name || "new"} emoji={template?.emoji ?? "🤖"} size={48} />
          <h2 id="new-bot" className="mt-4 font-display text-2xl font-semibold tracking-tight">Create a new bot</h2>
          <p className="mt-1 text-[13px] text-muted">Just the basics. You shape the rest by chatting with it.</p>
          <div className="mt-6 space-y-4">
            <div>
              <label htmlFor="bot-name" className="mb-1.5 block text-[13px] font-medium">Name</label>
              <input id="bot-name" className={field} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required autoFocus placeholder="e.g. Scout" />
            </div>
            <div>
              <label htmlFor="bot-description" className="mb-1.5 block text-[13px] font-medium">Description</label>
              <textarea id="bot-description" className={`${field} resize-none`} rows={4} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={4000} required
                placeholder="What should it help you with? e.g. Keeps me up to date on AI news" />
            </div>
            <ErrorNote error={error} />
          </div>
          <div className="mt-6 flex justify-end gap-2">
            <Link href="/" className="inline-flex h-9 items-center rounded-[9px] px-3.5 text-[13px] text-muted hover:text-ink">Cancel</Link>
            <Button type="submit" disabled={busy || !name.trim() || !description.trim()}>{busy ? "Creating…" : "Create and chat"}</Button>
          </div>
        </form>
      </div>
    </>
  );
}
