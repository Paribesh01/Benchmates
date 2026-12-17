import { saveGoogleClient } from "@/lib/google";
import { handle, json } from "@/lib/http";

/** Save the Google OAuth client: { id, secret }. It's stored sealed and never sent back. */
export const POST = handle(async (req: Request) => {
  const { id, secret } = (await req.json()) as { id?: string; secret?: string };
  try {
    await saveGoogleClient(id?.trim() ?? "", secret?.trim() ?? "");
    return json({ ok: true });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});
