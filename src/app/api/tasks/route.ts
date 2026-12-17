import { q } from "@/lib/db";
import { handle, json } from "@/lib/http";

export const GET = handle(async () => {
  return json(
    await q(
      `SELECT t.*, b.name AS bot_name, b.emoji AS bot_emoji FROM bothq.tasks t JOIN bothq.bots b ON b.slug = t.bot_slug
        ORDER BY t.status, t.created_at DESC LIMIT 300`,
    ),
  );
});
