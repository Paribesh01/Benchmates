import { Suspense } from "react";
import { BotView } from "@/components/pages/BotView";

export default function Page() {
  return (
    <Suspense fallback={<div className="flex-1 grid place-items-center text-muted text-sm">Loading…</div>}>
      <BotView />
    </Suspense>
  );
}
