import { Suspense } from "react";
import { TasksView } from "@/components/pages/TasksView";

export default function Page() {
  return (
    <Suspense>
      <TasksView />
    </Suspense>
  );
}
