import { q } from "@/lib/db";
import { handle, json } from "@/lib/http";

/** Every active reminder and routine, soonest first. */
export const GET = handle(async () =>
  json(await q(`SELECT * FROM bothq.schedules WHERE status = 'active' ORDER BY next_at`)),
);
