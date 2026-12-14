import {expiredRecordingSids,markRecordingsDeleted} from "./call-recording-retention";
import {logError,logEvent} from "./observability";
import {deleteTelnyxRecording} from "./telnyx";
import {readStoredWorkspace,updateStoredWorkspace} from "./workspace-storage";

/** Removes this workspace's recordings older than the retention window. */
export async function sweepWorkspaceRecordings(workspaceId:string,now=Date.now(),limit=50){
  const workspace=await readStoredWorkspace(workspaceId);if(!workspace)return {deleted:0,failed:0};
  const sids=expiredRecordingSids(workspace.callLogs,now).slice(0,limit);if(!sids.length)return {deleted:0,failed:0};
  const deleted:string[]=[];let failed=0;
  for(const sid of sids){
    try{if(await deleteTelnyxRecording(sid))deleted.push(sid);else failed++}
    catch(error){failed++;logError("recording_delete_failed",error,{workspaceId,recordingSidLast6:sid.slice(-6)})}
  }
  if(deleted.length){
    const at=new Date(now);
    await updateStoredWorkspace(workspaceId,current=>{const callLogs=markRecordingsDeleted(current.callLogs,deleted,at);return callLogs===current.callLogs?current:{...current,callLogs}});
    logEvent("recordings_deleted",{workspaceId,count:deleted.length});
  }
  return {deleted:deleted.length,failed};
}
