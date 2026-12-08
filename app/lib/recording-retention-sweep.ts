import {expiredRecordingSids,markRecordingsDeleted} from "./call-recording-retention";
import {logError,logEvent} from "./observability";
import {twilioAccountConfig,twilioApiRequest} from "./twilio-rest";
import {readStoredWorkspace,updateStoredWorkspace} from "./workspace-storage";

/** Deletes one recording's audio from Twilio. A recording that is already gone counts as deleted. */
export async function deleteTwilioRecording(sid:string){
  const {accountSid,credentials}=twilioAccountConfig();
  const result=await twilioApiRequest<unknown>(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Recordings/${sid}.json`,{method:"DELETE"},credentials);
  return result.response.ok||result.response.status===404;
}

/** Removes this workspace's recordings older than the retention window. */
export async function sweepWorkspaceRecordings(workspaceId:string,now=Date.now(),limit=50){
  const workspace=await readStoredWorkspace(workspaceId);if(!workspace)return {deleted:0,failed:0};
  const sids=expiredRecordingSids(workspace.callLogs,now).slice(0,limit);if(!sids.length)return {deleted:0,failed:0};
  const deleted:string[]=[];let failed=0;
  for(const sid of sids){
    try{if(await deleteTwilioRecording(sid))deleted.push(sid);else failed++}
    catch(error){failed++;logError("recording_delete_failed",error,{workspaceId,recordingSidLast6:sid.slice(-6)})}
  }
  if(deleted.length){
    const at=new Date(now);
    await updateStoredWorkspace(workspaceId,current=>{const callLogs=markRecordingsDeleted(current.callLogs,deleted,at);return callLogs===current.callLogs?current:{...current,callLogs}});
    logEvent("recordings_deleted",{workspaceId,count:deleted.length});
  }
  return {deleted:deleted.length,failed};
}
