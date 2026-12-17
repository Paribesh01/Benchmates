import { Suspense } from "react";
import { ApprovalsView } from "@/components/pages/ApprovalsView";

export default function Page() {
  return (
    <Suspense>
      <ApprovalsView />
    </Suspense>
  );
}
