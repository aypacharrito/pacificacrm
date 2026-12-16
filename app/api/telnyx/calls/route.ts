import {after} from "next/server";
import {logError,logEvent} from "../../../lib/observability";
import {addCallIntelligence,saveCallRecording} from "../../../lib/call-intelligence";
import {sweepWorkspaceRecordings} from "../../../lib/recording-retention-sweep";
import {rememberRecordingOwner} from "../../../lib/recording-ownership";
import {applyCallDetection} from "../../../lib/call-detection";
import {reconcileVoiceStatus} from "../../../lib/voice-call-results";
import {updateStoredWorkspace} from "../../../lib/workspace-storage";
import {decodeClientState,recordTelnyxCall,saveTelnyxLiveCall,telnyxDetectionStatus,telnyxLiveCall,telnyxRecordingsForCall,telnyxWorkspaceForConnection,trustedTelnyxWebhook,validCallControlId,validRecordingId} from "../../../lib/telnyx";

export const runtime="nodejs";
export const maxDuration=60;

type CallPayload={
  call_control_id?:string;
  connection_id?:string;
  direction?:string;
  from?:string;
  to?:string;
  start_time?:string;
  occurred_at?:string;
  hangup_cause?:string;
  client_state?:string;
  recording_id?:string;
  recording_urls?:{mp3?:string};
};
type CallEvent={data?:{event_type?:string;occurred_at?:string;payload?:CallPayload}};

/** Ava's calls carry {p:"ai-call",r:runId}; tie the run to its Telnyx call so results match up. */
function aiRun(clientState:unknown){
  const state=decodeClientState(clientState);
  return state.p==="ai-call"&&typeof state.r==="string"&&/^[a-f0-9-]{36}$/i.test(state.r)?state.r:"";
}

async function bindAiRun(workspaceId:string,runId:string,callControlId:string){
  await updateStoredWorkspace(workspaceId,current=>current.voicePilot?.id===runId&&current.voicePilot.state!=="ended"?{...current,voicePilot:{...current.voicePilot,state:"calling",callSid:callControlId}}:current);
}

/** Same bookkeeping the dialer gets for Ava's calls: how the call ended goes on the call log and the run, never on the contact. */
async function settleAiRun(workspaceId:string,runId:string,callControlId:string,phone:string,startedAt:string,status:string,duration:number){
  await updateStoredWorkspace(workspaceId,current=>{
    const detected={...current,...applyCallDetection(current,{callSid:callControlId,parentCallSid:"",phone,startedAt,status,answeredBy:"",sequence:3,duration}),leads:current.leads};
    return reconcileVoiceStatus(detected,runId,callControlId,phone);
  });
}

/**
 * Call events for each workspace's browser login (Call Control notifications).
 * Pacifica never parks or steers calls from here; it only remembers which
 * workspace owns a live call, how it ended, and saves finished recordings.
 */
export async function POST(request:Request){
  const raw=await request.text();
  if(!await trustedTelnyxWebhook(request,raw,"calls"))return Response.json({error:"Unauthorized"},{status:403});
  let event:CallEvent;
  try{event=JSON.parse(raw) as CallEvent}catch{return Response.json({received:true,ignored:true})}
  const type=String(event.data?.event_type||"");
  const payload=event.data?.payload||{};
  const callControlId=validCallControlId(String(payload.call_control_id||""));
  if(!callControlId)return Response.json({received:true,ignored:true});
  try{
    if(type==="call.initiated"){
      const workspaceId=await telnyxWorkspaceForConnection(String(payload.connection_id||""));
      if(!workspaceId)return Response.json({received:true,ignored:true});
      await saveTelnyxLiveCall({callControlId,workspaceId,direction:payload.direction==="incoming"?"incoming":"outgoing",from:String(payload.from||""),to:String(payload.to||""),startedAt:String(payload.start_time||event.data?.occurred_at||new Date().toISOString())});
      const runId=aiRun(payload.client_state);
      if(runId)await bindAiRun(workspaceId,runId,callControlId);
      return Response.json({received:true});
    }
    const live=await telnyxLiveCall(callControlId);
    if(type==="call.answered"&&live){
      await saveTelnyxLiveCall({...live,answeredAt:String(event.data?.occurred_at||new Date().toISOString())});
      return Response.json({received:true});
    }
    if(type==="call.hangup"&&live){
      const cause=String(payload.hangup_cause||"");
      const detectionStatus=telnyxDetectionStatus(cause,Boolean(live.answeredAt));
      const endedAt=String(event.data?.occurred_at||new Date().toISOString());
      await saveTelnyxLiveCall({...live,endedAt,hangupCause:cause,detectionStatus});
      const runId=aiRun(payload.client_state);
      if(runId){
        const duration=live.answeredAt?Math.max(0,Math.round((Date.parse(endedAt)-Date.parse(live.answeredAt))/1000))||0:0;
        await settleAiRun(live.workspaceId,runId,callControlId,live.to,live.startedAt,detectionStatus,duration);
      }
      // Outgoing calls go in the call history Cove's net reads (incoming ones are saved by the voice route's dial result).
      if(live.direction==="outgoing"){
        const duration=live.answeredAt?Math.max(0,Math.round((Date.parse(endedAt)-Date.parse(live.answeredAt))/1000))||0:0;
        await recordTelnyxCall(live.workspaceId,{sid:callControlId,from:live.from,to:live.to,status:detectionStatus||"completed",direction:"outbound-dial",startedAt:Date.parse(live.startedAt)||Date.now(),durationSeconds:duration}).catch(error=>logError("call_history_failed",error,{workspaceId:live.workspaceId}));
      }
      return Response.json({received:true});
    }
    if(type==="call.recording.saved"){
      const state=decodeClientState(payload.client_state);
      const workspaceId=String(state.w||live?.workspaceId||"").replace(/[^a-zA-Z0-9_-]/g,"").slice(0,160);
      if(!workspaceId||(live&&live.workspaceId!==workspaceId))return Response.json({received:true,ignored:true});
      const leadId=Math.max(0,Number(state.l)||0);
      let recordingId=validRecordingId(String(payload.recording_id||""));
      if(!recordingId)recordingId=validRecordingId(String((await telnyxRecordingsForCall(callControlId))[0]?.id||""));
      if(!recordingId){logEvent("recording_id_missing",{workspaceId,callIdLast6:callControlId.slice(-6)});return Response.json({received:true,ignored:true})}
      // Playback and deletion check this owner record, never the browser-saved call log (see recording-ownership).
      await rememberRecordingOwner(recordingId,workspaceId);
      await saveCallRecording({workspaceId,leadId,callId:callControlId,recordingId,status:"completed",phone:live?.direction==="incoming"?live.from:live?.to});
      if(live)await saveTelnyxLiveCall({...live,recordingId});
      after(async()=>{
        await addCallIntelligence(workspaceId,leadId,callControlId,recordingId).catch(error=>logError("call_intelligence_failed",error,{workspaceId,leadId}));
        await sweepWorkspaceRecordings(workspaceId).catch(error=>logError("recording_retention_failed",error,{workspaceId}));
      });
      return Response.json({received:true});
    }
    return Response.json({received:true,ignored:true});
  }catch(error){
    logError("telnyx_call_event_failed",error,{type});
    return Response.json({error:"Call event failed"},{status:500});
  }
}
