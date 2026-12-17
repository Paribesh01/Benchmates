import { Suspense } from "react";
import { HomeView } from "@/components/pages/HomeView";

export default function Page() {
  return (
    <Suspense>
      <HomeView />
    </Suspense>
  );
}
