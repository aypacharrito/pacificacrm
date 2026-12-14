import {bearerMatches} from "../../../lib/request-guard";
import {logError} from "../../../lib/observability";
import {sweepWorkspaceRecordings} from "../../../lib/recording-retention-sweep";
import {listStoredWorkspaces} from "../../../lib/workspace-storage";

export const runtime="nodejs";
export const maxDuration=60;

function authorized(request:Request){
  const secret=(process.env.CRON_SECRET||"").trim();
  return bearerMatches(request.headers.get("authorization"),secret);
}

/** Daily: delete call recordings older than a week from Telnyx. */
export async function GET(request:Request){
  if(!authorized(request))return Response.json({error:process.env.CRON_SECRET?"Unauthorized":"CRON_SECRET is not configured"},{status:process.env.CRON_SECRET?401:503});
  const deadline=Date.now()+50_000;let deleted=0,failed=0,workspaces=0;
  try{
    for(const record of await listStoredWorkspaces()){
      if(Date.now()>deadline)break;
      const hasRecordings=record.workspace.callLogs.some(log=>Boolean((log as {recordingSid?:string}).recordingSid));if(!hasRecordings)continue;
      workspaces++;const result=await sweepWorkspaceRecordings(record.workspaceId);deleted+=result.deleted;failed+=result.failed;
    }
    return Response.json({ok:failed===0,workspaces,deleted,failed});
  }catch(error){logError("recording_retention_failed",error);return Response.json({error:error instanceof Error?error.message:"Recording cleanup failed"},{status:500})}
}
