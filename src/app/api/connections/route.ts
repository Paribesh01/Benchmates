import { cardConnected } from "@/agentos/runner";
import { SERVICES } from "@/lib/catalog";
import { connectMcp, listConnections } from "@/lib/connections";
import { googleClient, redirectUri } from "@/lib/google";
import { handle, json } from "@/lib/http";

export const GET = handle(async () =>
  json({ connections: await listConnections(), google: Boolean(await googleClient()), redirectUri: redirectUri() }),
);

/** Connect a token-based service: { service, fields, card? }. Google uses /api/connections/google/start. */
export const POST = handle(async (req: Request) => {
  const { service, fields, card } = (await req.json()) as { service?: string; fields?: Record<string, string>; card?: string };
  const svc = SERVICES.find((s) => s.id === service);
  if (!svc || svc.id === "google") return json({ error: "unknown service" }, 400);
  try {
    const account = await connectMcp(svc.id, fields ?? {});
    if (card) await cardConnected(card, account);
    return json(account, 201);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});
