import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { cardConnected, cardFailed } from "@/agentos/runner";
import type { GoogleFeature } from "@/lib/catalog";
import { unseal } from "@/lib/crypto";
import { appUrl, finishGoogle } from "@/lib/google";
import { handle } from "@/lib/http";

interface SignIn { state: string; verifier: string; features: GoogleFeature[]; card: string | null }

/** Google sends the user back here; they land in the chat (or on Connections) they started from. */
export const GET = handle(async (req: Request) => {
  const params = new URL(req.url).searchParams;
  const jar = await cookies();
  const cookie = jar.get("google_signin")?.value;
  jar.delete({ name: "google_signin", path: "/api/connections/google" });
  const go = (path: string) => NextResponse.redirect(`${appUrl()}${path}`);

  let signIn: SignIn | null = null;
  try {
    signIn = cookie ? unseal<SignIn>(cookie) : null;
  } catch {} // a damaged cookie is the same as none
  if (!signIn || signIn.state !== params.get("state"))
    return go(`/connections?error=${encodeURIComponent("That sign-in expired or wasn't started here. Try again.")}`);

  try {
    if (params.get("error") === "access_denied") throw new Error("You cancelled the sign-in, so nothing was connected.");
    const code = params.get("code");
    if (!code) throw new Error(`Google said: ${params.get("error") ?? "no code"}`);
    const account = await finishGoogle(code, signIn.verifier, signIn.features);
    const bot = signIn.card && (await cardConnected(signIn.card, account));
    return go(bot ? `/bots/${bot}` : `/connections?connected=${encodeURIComponent(account.label)}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const bot = signIn.card && (await cardFailed(signIn.card, message));
    return go(bot ? `/bots/${bot}` : `/connections?error=${encodeURIComponent(message)}`);
  }
});
