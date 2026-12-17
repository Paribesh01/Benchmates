import { q } from "@/lib/db";
import { handle, json, type Ctx } from "@/lib/http";

export const DELETE = handle(async (_req: Request, { params }: Ctx<"id">) => {
  const { id } = await params;
  await q(`DELETE FROM bothq.memories WHERE id = $1`, [id]);
  return json({ ok: true });
});
