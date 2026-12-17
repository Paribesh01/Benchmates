import { q } from "@/lib/db";
import { handle, json, type Ctx } from "@/lib/http";

/** Teach a Bot something directly: { content }. */
export const POST = handle(async (req: Request, { params }: Ctx<"slug">) => {
  const { slug } = await params;
  const { content } = (await req.json()) as { content?: string };
  if (!content?.trim()) return json({ error: "content is required" }, 400);
  const [m] = await q(`INSERT INTO bothq.memories (bot_slug, content) VALUES ($1, $2) RETURNING *`, [slug, content.trim().slice(0, 1000)]);
  return json(m, 201);
});
