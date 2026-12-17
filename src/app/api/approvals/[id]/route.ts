import { agentos } from "@/agentos/client";
import { handle, json, type Ctx } from "@/lib/http";

/** { decision: "approve" | "reject", reason?, args? } */
export const POST = handle(async (req: Request, { params }: Ctx<"id">) => {
  const { id } = await params;
  const body = (await req.json()) as { decision?: string; reason?: string; args?: unknown };
  if (body.decision !== "approve" && body.decision !== "reject") return json({ error: "decision must be approve or reject" }, 400);
  const result = await agentos().approvals.decide(id, {
    decision: body.decision,
    reason: body.reason || undefined,
    args: body.decision === "approve" ? body.args : undefined,
  });
  return json(result);
});
