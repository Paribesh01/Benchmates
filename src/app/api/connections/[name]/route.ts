import { removeConnection } from "@/lib/connections";
import { handle, json, type Ctx } from "@/lib/http";

export const DELETE = handle(async (_req: Request, { params }: Ctx<"name">) => {
  const { name } = await params;
  await removeConnection(name);
  return json({ ok: true });
});
