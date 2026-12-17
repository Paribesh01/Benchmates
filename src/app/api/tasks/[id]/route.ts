import { q } from "@/lib/db";
import { handle, json, type Ctx } from "@/lib/http";

export const PATCH = handle(async (req: Request, { params }: Ctx<"id">) => {
  const { id } = await params;
  const { status } = (await req.json()) as { status?: string };
  if (status !== "open" && status !== "done") return json({ error: "status must be open or done" }, 400);
  const [t] = await q(`UPDATE bothq.tasks SET status = $2, updated_at = now() WHERE id = $1 RETURNING *`, [id, status]);
  return json(t ?? { error: "not found" }, t ? 200 : 404);
});

export const DELETE = handle(async (_req: Request, { params }: Ctx<"id">) => {
  const { id } = await params;
  await q(`DELETE FROM bothq.tasks WHERE id = $1`, [id]);
  return json({ ok: true });
});
