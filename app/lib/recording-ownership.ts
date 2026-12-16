/**
 * Which workspace owns a Telnyx call recording.
 *
 * Every Pacifica workspace records through the same Telnyx account, so a recording ID alone says nothing about who may
 * hear or delete it. Call logs live in the workspace record, which the browser saves back, so a `recordingSid` on a call
 * log is client-controlled. Playback and the 7-day retention sweep therefore check this server-side record instead:
 * it is written only from Telnyx's own signed call events (or after confirming the call belonged to the workspace).
 */
import {telephonyGet,telephonySet} from "./phone-assignments";
import {telnyxCallHistory,telnyxLiveCall,telnyxRecording,validRecordingId} from "./telnyx";

const ownerKey=(recordingId:string)=>`telnyx:recording-owner:${recordingId}`;
const cleanWorkspace=(workspaceId:string)=>workspaceId.replace(/[^a-zA-Z0-9_-]/g,"").slice(0,160);
/** Kept well past the 7-day retention window, so a slow sweep can still prove ownership before deleting. */
const OWNER_TTL_SECONDS=45*86_400;
/**
 * Recordings saved before ownership was recorded have no owner entry. Those that Telnyx created before this moment are
 * accepted for 30 days (retention removes them after 7); everything newer must have an owner entry.
 */
export const RECORDING_OWNERSHIP_SINCE=Date.parse("2026-12-18T00:00:00Z");

export type OwnershipDeps={
  get:(key:string)=>Promise<unknown>;
  set:(key:string,value:string,seconds:number)=>Promise<unknown>;
  liveCall:(callControlId:string)=>Promise<{workspaceId:string}|null>;
  history:(workspaceId:string)=>Promise<Array<{sid:string}>>;
  recording:(recordingId:string)=>Promise<{call_control_id?:string;created_at?:string;recording_started_at?:string}>;
};
const live:OwnershipDeps={get:telephonyGet,set:telephonySet,liveCall:telnyxLiveCall,history:telnyxCallHistory,recording:telnyxRecording};

export async function rememberRecordingOwner(recordingId:string,workspaceId:string,deps:OwnershipDeps=live){
  const id=validRecordingId(recordingId),owner=cleanWorkspace(workspaceId);
  if(!id||!owner)return;
  await deps.set(ownerKey(id),owner,OWNER_TTL_SECONDS);
}

/** True when the call (by Telnyx call control ID) is one Telnyx reported on this workspace. */
export async function callBelongsToWorkspace(callControlId:string,workspaceId:string,deps:OwnershipDeps=live){
  const owner=cleanWorkspace(workspaceId);if(!owner||!callControlId)return false;
  const call=await deps.liveCall(callControlId).catch(()=>null);
  if(call)return call.workspaceId===owner;
  const history=await deps.history(owner).catch(()=>[]);
  return history.some(item=>item.sid===callControlId);
}

export type RecordingOwnership="owned"|"other"|"unknown";

/**
 * "owned": this workspace may play and delete it. "other": it belongs to someone else (or doesn't exist): never touch
 * it. "unknown": Telnyx couldn't be asked right now; try again later.
 */
export async function recordingOwnership(recordingId:string,workspaceId:string,now=Date.now(),deps:OwnershipDeps=live):Promise<RecordingOwnership>{
  const id=validRecordingId(recordingId),owner=cleanWorkspace(workspaceId);
  if(!id||!owner)return "other";
  const saved=await deps.get(ownerKey(id));
  if(typeof saved==="string"&&saved)return saved===owner?"owned":"other";
  let recording:{call_control_id?:string;created_at?:string;recording_started_at?:string};
  try{recording=await deps.recording(id)}
  catch(error){return (error as {status?:number})?.status===404?"other":"unknown"}
  const callId=String(recording.call_control_id||"");
  if(callId&&await callBelongsToWorkspace(callId,owner,deps)){
    await rememberRecordingOwner(id,owner,deps).catch(()=>undefined);
    return "owned";
  }
  const created=Date.parse(String(recording.created_at||recording.recording_started_at||""));
  if(Number.isFinite(created)&&created<RECORDING_OWNERSHIP_SINCE&&now-created<30*86_400_000)return "owned";
  return "other";
}
