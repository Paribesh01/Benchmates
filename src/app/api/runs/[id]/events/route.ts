import { agentos } from "@/agentos/client";
import type { Ctx } from "@/lib/http";

/** Live run events (Server-Sent Events), proxied from AgentOS so the API key stays on the server. */
export async function GET(req: Request, { params }: Ctx<"id">) {
  const { id } = await params;
  const enc = new TextEncoder();
  const body = new ReadableStream({
    async start(controller) {
      const send = (data: unknown) => controller.enqueue(enc.encode(`data: ${JSON.stringify(data)}\n\n`));
      try {
        for await (const ev of agentos().runs.stream(id)) {
          if (req.signal.aborted) break;
          send({ seq: ev.seq, type: ev.type, payload: ev.payload });
        }
        send({ type: "end" });
      } catch (err) {
        send({ type: "error", payload: { message: err instanceof Error ? err.message : String(err) } });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(body, {
    headers: { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", connection: "keep-alive" },
  });
}
