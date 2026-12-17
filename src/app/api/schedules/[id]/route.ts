import { handle, json, type Ctx } from "@/lib/http";
import { cancelSchedule } from "@/lib/schedules";

export const DELETE = handle(async (_req: Request, { params }: Ctx<"id">) => {
  const s = await cancelSchedule((await params).id);
  return json(s ?? { error: "not found" }, s ? 200 : 404);
});
