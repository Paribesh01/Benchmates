import Link from "next/link";
import { PageHeader } from "@/components/ui";
import { TEMPLATES } from "@/lib/catalog";

export default function Marketplace() {
  const categories = [...new Set(TEMPLATES.map((t) => t.category))];
  return (
    <>
      <PageHeader title="Marketplace" subtitle="Prebuilt Bots for common jobs. Hire one and tune it to your team." />
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-5xl mx-auto px-6 py-8 space-y-8">
          {categories.map((c) => (
            <section key={c}>
              <h2 className="text-sm font-semibold uppercase tracking-wider text-muted mb-3">{c}</h2>
              <div className="grid sm:grid-cols-2 gap-3">
                {TEMPLATES.filter((t) => t.category === c).map((t) => (
                  <div key={t.id} className="rounded-xl border border-line bg-panel p-5 flex flex-col">
                    <div className="flex items-center gap-3">
                      <span className="grid place-items-center size-11 rounded-xl bg-canvas text-2xl">{t.emoji}</span>
                      <div>
                        <p className="font-semibold">{t.name}</p>
                        <p className="text-xs text-muted">{t.role}</p>
                      </div>
                    </div>
                    <p className="mt-3 text-sm text-muted flex-1">{t.blurb}</p>
                    <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                      {t.tools.map((tool) => (
                        <span key={tool} className="rounded-full bg-canvas px-2 py-0.5 text-muted">{tool.replace("_", " ")}</span>
                      ))}
                      {t.approval.map((a) => (
                        <span key={a} className="rounded-full bg-warn-soft px-2 py-0.5 text-warn">asks before {a.replace("_", " ")}</span>
                      ))}
                      {t.checkin_minutes && <span className="rounded-full bg-accent-soft px-2 py-0.5 text-accent">takes initiative</span>}
                    </div>
                    <Link href={`/hire?template=${t.id}`} className="mt-4 self-start rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-canvas hover:brightness-110">
                      Hire
                    </Link>
                  </div>
                ))}
              </div>
            </section>
          ))}
          <section className="rounded-xl border border-dashed border-line bg-panel p-5 flex items-center gap-4">
            <span className="text-2xl">🛠️</span>
            <div>
              <p className="font-medium">Need a different job done?</p>
              <p className="text-sm text-muted">Tell the Bot Builder what you need, like you&apos;d brief a recruiter.</p>
            </div>
            <div className="ml-auto flex gap-2">
              <Link href="/bots/builder" className="rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-canvas hover:brightness-110">
                Describe it in chat
              </Link>
              <Link href="/hire" className="rounded-lg border border-line px-3 py-1.5 text-sm font-medium hover:bg-canvas">
                Use the form
              </Link>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
