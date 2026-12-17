import { Suspense } from "react";
import { NewBotView } from "@/components/pages/NewBotView";

export default function Page() {
  return (
    <Suspense>
      <NewBotView />
    </Suspense>
  );
}
