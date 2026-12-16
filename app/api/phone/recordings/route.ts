import {isHostedRuntime} from "../../../lib/hosted-runtime";
import {recordingPlaybackPath} from "../../../lib/recording-playback";
import {getPacificaAccess} from "../../../lib/clerk-access";
import {isClerkConfigured} from "../../../lib/clerk-config";
import {TelnyxError,startTelnyxRecording,stopTelnyxRecording,telnyxLiveCall,telnyxRecordingAudio,telnyxRecordingsForCall,validCallControlId,validRecordingId} from "../../../lib/telnyx";
import {readStoredWorkspace,saveWorkspaceChanges} from "../../../lib/workspace-storage";
import {callBelongsToWorkspace,recordingOwnership,rememberRecordingOwner} from "../../../lib/recording-ownership";

export const runtime="nodejs";

async function access(){const result=isClerkConfigured()?await getPacificaAccess():{allowed:!isHostedRuntime(),userId:"local",email:"local"};return result.allowed?result:null}

/** Only a live call that Telnyx reported on this workspace's own browser login can be recorded. */
async function ownedCall(workspaceId:string,callId:string){
  const live=await telnyxLiveCall(callId);
  if(!live)throw new TelnyxError("This call isn't ready to record yet. Try again in a few seconds.",409);
  if(live.workspaceId!==workspaceId)throw new TelnyxError("This call does not belong to the signed-in workspace",403);
  if(live.endedAt)throw new TelnyxError("This call has already ended.",409);
  return live;
}

export async function POST(request:Request){
  const workspace=await access();if(!workspace)return Response.json({error:"Workspace access required"},{status:403});
  try{
    const body=await request.json() as {action?:"start"|"stop"|"sync";callSid?:string;recordingSids?:string[];leadId?:number;consentConfirmed?:boolean};
    if(body.action==="sync"){
      // Recordings appear on their own through Telnyx's call events; this fills in any the browser missed.
      const stored=await readStoredWorkspace(workspace.userId);if(!stored)return Response.json({ok:true,callLogs:[]});
      const waiting=stored.callLogs.map(raw=>raw as Record<string,unknown>).filter(log=>log.recordingStatus==="in-progress"&&!validRecordingId(String(log.recordingSid||""))&&validCallControlId(String(log.callSid||""))).slice(0,10);
      if(!waiting.length)return Response.json({ok:true,callLogs:stored.callLogs});
      const found=new Map<string,string>();
      for(const log of waiting){
        // The call log comes from the browser: only look up recordings for calls Telnyx reported on this workspace.
        const callSid=String(log.callSid);if(!await callBelongsToWorkspace(callSid,workspace.userId))continue;
        const id=String((await telnyxRecordingsForCall(callSid).catch(()=>[]))[0]?.id||"");
        if(id){await rememberRecordingOwner(id,workspace.userId).catch(()=>undefined);found.set(callSid,id)}
      }
      if(!found.size)return Response.json({ok:true,callLogs:stored.callLogs});
      const callLogs=stored.callLogs.map(raw=>{const log=raw as Record<string,unknown>;const id=found.get(String(log.callSid||""));return id?{...log,recordingSid:id,recordingStatus:"completed",recordingUrl:recordingPlaybackPath(id)}:log});
      await saveWorkspaceChanges(workspace.userId,stored,{...stored,callLogs});return Response.json({ok:true,callLogs});
    }
    const callId=validCallControlId(String(body.callSid||""));if(!callId)return Response.json({error:"Start recording during a live call."},{status:400});
    await ownedCall(workspace.userId,callId);
    if(body.action==="stop"){await stopTelnyxRecording(callId);return Response.json({ok:true,status:"stopped"})}
    if(body.consentConfirmed!==true)return Response.json({error:"Confirm that every participant received the legally required recording disclosure"},{status:400});
    const leadId=Math.max(0,Number(body.leadId)||0);
    await startTelnyxRecording(callId,{workspaceId:workspace.userId,leadId});
    // Telnyx gives the recording its ID when it is saved; until then the call itself identifies it.
    return Response.json({ok:true,recordingSid:callId,status:"in-progress"});
  }catch(error){
    const status=error instanceof TelnyxError&&error.status>=400&&error.status<500?error.status:500;
    return Response.json({error:error instanceof Error?error.message:"Recording request failed"},{status});
  }
}

export async function GET(request:Request){
  const workspace=await access();if(!workspace)return Response.json({error:"Workspace access required"},{status:403});
  try{
    const id=validRecordingId(new URL(request.url).searchParams.get("id")||"");if(!id)return Response.json({error:"Recording ID is invalid"},{status:400});
    const stored=await readStoredWorkspace(workspace.userId);
    const log=stored?.callLogs.find(raw=>recordingPlaybackPath((raw as {recordingSid?:string}).recordingSid,(raw as {recordingUrl?:string}).recordingUrl)===recordingPlaybackPath(id)) as {recordingDeletedAt?:string}|undefined;
    if(!log)return Response.json({error:"Recording not found in this workspace"},{status:404});
    if(log.recordingDeletedAt)return Response.json({error:"This recording was deleted after 7 days. The transcript is still on the contact."},{status:410});
    // A recording ID on a call log is browser-saved data; only Telnyx's own events prove which workspace owns it.
    const ownership=await recordingOwnership(id,workspace.userId);
    if(ownership==="unknown")return Response.json({error:"Telnyx couldn't confirm this recording right now. Try again shortly."},{status:503});
    if(ownership!=="owned")return Response.json({error:"Recording not found in this workspace"},{status:404});
    const audio=await telnyxRecordingAudio(id);
    return new Response(audio.body,{headers:{"Content-Type":"audio/mpeg","Cache-Control":"private, max-age=300","Content-Disposition":`inline; filename="${id}.mp3"`,"X-Content-Type-Options":"nosniff","Content-Security-Policy":"sandbox; default-src 'none'"}});
  }catch(error){
    console.error("[phone/recordings] audio unavailable",error instanceof Error?error.message:"unknown");
    return Response.json({error:"Recording audio is unavailable"},{status:502});
  }
}
