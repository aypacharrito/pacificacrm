import {deployInfo} from "../../lib/hosted-runtime";
export const dynamic = "force-dynamic";
/** The release the site runs right now. Open windows compare it with the one their page came from. */
export function GET() {
  return Response.json({version: deployInfo().release}, {headers: {"Cache-Control": "private, no-store, max-age=0"}});
}
