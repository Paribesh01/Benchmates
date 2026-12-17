import { Suspense } from "react";
import { BotForm } from "@/components/pages/BotForm";
import { PageHeader } from "@/components/ui";

export default function Hire() {
  return (
    <>
      <PageHeader title="Hire a Bot" />
      <div className="flex-1 overflow-y-auto">
        <Suspense>
          <BotForm />
        </Suspense>
      </div>
    </>
  );
}
