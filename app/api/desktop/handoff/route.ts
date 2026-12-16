import {auth} from "@clerk/nextjs/server";
import {challengePattern, mintHandoff} from "../../../lib/desktop-handoff";
import {crossSiteWrite} from "../../../lib/request-guard";
import {logError} from "../../../lib/observability";

export const runtime = "nodejs";
const headers = {"Cache-Control": "no-store"};

/**
 * Mints the one-time code for the Windows app only after the signed-in person presses "Sign in to the app" on the
 * Pacifica page. Opening a sign-in link alone (for example one a stranger sent) no longer creates a code.
 */
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || crossSiteWrite("POST", request.url, origin, request.headers.get("sec-fetch-site")))
    return Response.json({error: "Confirm the sign-in on the Pacifica page."}, {status: 403, headers});
  let challenge = "";
  try { challenge = String(((await request.json()) as {challenge?: unknown})?.challenge || ""); } catch { /* checked below */ }
  if (!challengePattern.test(challenge)) return Response.json({error: "This sign-in link is incomplete. Start again from the app."}, {status: 400, headers});
  const {userId} = await auth();
  if (!userId) return Response.json({error: "Sign in to Pacifica first."}, {status: 401, headers});
  try {
    return Response.json({code: await mintHandoff(userId, challenge)}, {headers});
  } catch (error) {
    logError("desktop_handoff_failed", error, {name: error instanceof Error ? error.name : typeof error});
    return Response.json({error: "Sign-in could not start. Try again."}, {status: 503, headers});
  }
}
