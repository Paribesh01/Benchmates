import { agentos } from "@/agentos/client";
import { handle, json } from "@/lib/http";

export const GET = handle(async () => {
  const rows = (await agentos().approvals.list("pending")) as Array<{
    id: string;
    run_id: string;
    tool_name: string;
    args: unknown;
    created_at: string;
    expires_at: string | null;
    agent_name: string | null;
    run_input: { botSlug?: string; threadId?: string } | null;
  }>;
  // Only approvals for Bot HQ runs.
  return json(
    rows
      .filter((r) => r.run_input?.botSlug)
      .map((r) => ({
        id: r.id,
        runId: r.run_id,
        tool: r.tool_name,
        args: r.args,
        createdAt: r.created_at,
        expiresAt: r.expires_at,
        botSlug: r.run_input!.botSlug,
        threadId: r.run_input!.threadId ?? null,
      })),
  );
});
