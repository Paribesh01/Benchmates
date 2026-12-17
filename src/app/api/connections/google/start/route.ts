import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { GoogleFeature } from "@/lib/catalog";
import { seal } from "@/lib/crypto";
import { appUrl, consentUrl, googleClient } from "@/lib/google";
import { handle } from "@/lib/http";

/** Send the browser to Google: ?for=gmail|calendar (default both), &card=<chat card to finish>. */
export const GET = handle(async (req: Request) => {
  const params = new URL(req.url).searchParams;
  const wanted = params.get("for");
  const features: GoogleFeature[] = wanted === "gmail" || wanted === "calendar" ? [wanted] : ["gmail", "calendar"];
  const client = await googleClient();
  if (!client) return NextResponse.redirect(`${appUrl()}/connections?error=${encodeURIComponent("Add the Google client first.")}`);
  const { url, state, verifier } = consentUrl(client, features);
  const card = params.get("card");
  (await cookies()).set("google_signin", seal({ state, verifier, features, card: card && /^[0-9a-f-]{36}$/.test(card) ? card : null }), {
    httpOnly: true, sameSite: "lax", secure: appUrl().startsWith("https:"), maxAge: 900, path: "/api/connections/google",
  });
  return NextResponse.redirect(url);
});
