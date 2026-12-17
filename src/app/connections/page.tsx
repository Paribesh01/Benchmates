import { Suspense } from "react";
import { ConnectionsView } from "@/components/pages/ConnectionsView";

export default function Page() {
  return (
    <Suspense>
      <ConnectionsView />
    </Suspense>
  );
}
