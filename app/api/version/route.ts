import {deployInfo} from "../../lib/hosted-runtime";
export const dynamic = "force-dynamic";
/** The release the site runs right now. Open windows compare it with the one their page came from, which they send.
 * Pages from before 2026-12-22 send nothing and would reload over a half-typed quote, so they keep hearing "v57",
 * the version they were built with, until they are reopened. */
export function GET(request: Request) {
  const guarded = new URL(request.url).searchParams.has("release");
  return Response.json({version: guarded ? deployInfo().release : "v57"}, {headers: {"Cache-Control": "private, no-store, max-age=0"}});
}
