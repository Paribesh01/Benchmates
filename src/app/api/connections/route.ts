import { SERVICES } from "@/lib/catalog";
import { connectMcp, listConnections } from "@/lib/connections";
import { handle, json } from "@/lib/http";

export const GET = handle(async () =>
  json({ connections: await listConnections(), google: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) }),
);

/** Connect a token-based service: { service, fields }. Google uses /api/connections/google/start. */
export const POST = handle(async (req: Request) => {
  const { service, fields } = (await req.json()) as { service?: string; fields?: Record<string, string> };
  const svc = SERVICES.find((s) => s.id === service);
  if (!svc || svc.id === "google") return json({ error: "unknown service" }, 400);
  try {
    return json(await connectMcp(svc.id, fields ?? {}), 201);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});
