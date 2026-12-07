import {clerkClient} from "@clerk/nextjs/server";
import {claimHandoff} from "../../../lib/desktop-handoff";
import {logError} from "../../../lib/observability";

export const runtime = "nodejs";
const headers = {"Cache-Control": "no-store"};

// Called by the Windows app (not a page) with the one-time code from pacifica:// and its own verifier.
export async function POST(request: Request) {
  let body: {code?: unknown; verifier?: unknown};
  try { body = await request.json(); } catch { return Response.json({error: "Invalid request."}, {status: 400, headers}); }
  try {
    const userId = await claimHandoff(String(body.code || ""), String(body.verifier || ""));
    if (!userId) return Response.json({error: "This sign-in link expired. Start again from the app."}, {status: 400, headers});
    const client = await clerkClient();
    const {token} = await client.signInTokens.createSignInToken({userId, expiresInSeconds: 120});
    return Response.json({ticket: token}, {headers});
  } catch (error) {
    logError("desktop_sign_in_failed", error, {name: error instanceof Error ? error.name : typeof error});
    return Response.json({error: "Sign-in could not finish. Try again."}, {status: 503, headers});
  }
}
