import {aiClient,aiModel,aiReasoning} from "./ai-provider";
import {logError,logEvent} from "./observability";
import {readStoredWorkspace,saveWorkspaceChanges,updateStoredWorkspace} from "./workspace-storage";
import {callReviewEmail,callReviewInstructions,callReviewSchema,parseCallReview,type CallReview} from "./call-recording-retention";
import {outboundEmailStatus,sendOutboundEmail} from "./outbound-email";
import {recordingPlaybackPath} from "./recording-playback";
import {telnyxRecordingAudio} from "./telnyx";

type Log=Record<string,unknown>;

async function emailReview(workspaceId:string,log:Log,lead:Log|undefined,review:CallReview,transcript:string,timeZone:string,callId:string){
  const status=await outboundEmailStatus(workspaceId);if(!status.configured||!status.from)return;
  const {subject,text}=callReviewEmail({name:String(lead?.name||log.name||""),phone:String(lead?.phone||log.phone||""),startedAt:String(log.startedAt||new Date().toISOString()),timeZone,review,transcript});
  await sendOutboundEmail({workspaceId,to:status.from,subject,text,fromName:"Pacifica",idempotencyKey:`call-review:${callId}`});
  logEvent("call_review_emailed",{workspaceId,callIdLast6:callId.slice(-6)});
}

/** Puts a saved recording on the call log (adding a log when the browser hasn't saved one yet). */
export async function saveCallRecording(input:{workspaceId:string;leadId:number;callId:string;recordingId:string;status:string;phone?:string}){
  const recordingUrl=input.status==="completed"?recordingPlaybackPath(input.recordingId):"";
  let saved=false;
  await updateStoredWorkspace(input.workspaceId,current=>{
    let matched=false;
    const callLogs=current.callLogs.map(raw=>{const log=raw as Log;if(log.callSid!==input.callId)return log;matched=true;return {...log,recordingSid:input.recordingId,recordingStatus:input.status,...(recordingUrl?{recordingUrl}:{})}});
    if(!matched){
      const lead=current.leads.find(raw=>Number((raw as Log).id)===input.leadId) as Log|undefined;
      callLogs.unshift({id:`recording-${input.callId}`,callSid:input.callId,name:String(lead?.name||"Recorded call"),phone:String(lead?.phone||input.phone||""),startedAt:new Date().toISOString(),duration:0,outcome:"Recording received",status:"Recording received",campaign:"Pacifica",source:"Telnyx recording",recordingSid:input.recordingId,recordingStatus:input.status,...(recordingUrl?{recordingUrl}:{})});
    }
    saved=true;
    return {...current,callLogs:callLogs.slice(0,1000)};
  });
  return saved;
}

/** Transcribes a finished recording, reviews it against the agent's notes and emails the review. */
export async function addCallIntelligence(workspaceId:string,leadId:number,callId:string,recordingId:string){
  if(!process.env.OPENAI_API_KEY)return;const workspace=await readStoredWorkspace(workspaceId);if(!workspace?.profile.callAiSummaryEnabled)return;
  const client=aiClient();const audio=await telnyxRecordingAudio(recordingId);const bytes=await audio.arrayBuffer();
  const transcript=await client.audio.transcriptions.create({file:new File([bytes],`${recordingId}.mp3`,{type:"audio/mpeg"}),model:process.env.OPENAI_TRANSCRIBE_MODEL||"gpt-4o-mini-transcribe"});const text=transcript.text.trim().slice(0,30000);if(!text)return;
  const lead=workspace.leads.find(raw=>Number((raw as Log).id)===leadId) as Log|undefined;
  const notes=String(lead?.notes||"").slice(0,8000);
  const summaryResponse=await client.responses.create({model:aiModel(),...aiReasoning(aiModel()),store:false,input:[{role:"system",content:callReviewInstructions},{role:"user",content:JSON.stringify({agentNotes:notes||"(no notes yet)",transcript:text})}],text:{format:{type:"json_schema",name:"call_review",strict:true,schema:callReviewSchema}},max_output_tokens:3000});
  const summary=summaryResponse.output_text.slice(0,10000);const current=await readStoredWorkspace(workspaceId);if(!current)return;
  const callLogs=current.callLogs.map(raw=>{const log=raw as Log;return log.callSid===callId?{...log,transcript:text,aiSummary:summary}:log});
  const leads=current.leads.map(raw=>{const item=raw as Log;return Number(item.id)===leadId?{...item,lastCallTranscript:text,lastCallSummary:summary}:item});
  await saveWorkspaceChanges(workspaceId,current,{...current,callLogs,leads});logEvent("call_intelligence_complete",{workspaceId,leadId,callIdLast6:callId.slice(-6),recordingIdLast6:recordingId.slice(-6)});
  const review=parseCallReview(summary);const log=(current.callLogs.find(raw=>(raw as Log).callSid===callId)||{}) as Log;
  if(review)await emailReview(workspaceId,log,lead,review,text,current.profile.automationTimezone,callId).catch(error=>logError("call_review_email_failed",error,{workspaceId}));
}
