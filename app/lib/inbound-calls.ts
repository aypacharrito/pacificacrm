import {applyInboundCall} from "./inbound";
import {updateStoredWorkspace} from "./workspace-storage";

/** Makes an unknown caller a contact (source "Inbound call") so the call shows up in Contacts and in Reports → Inbound. */
export async function saveInboundCall(workspaceId:string,from:string,answered:boolean,now=new Date()){
  let created=false;
  await updateStoredWorkspace(workspaceId,current=>{const result=applyInboundCall(current,from,answered,now);created=result.created;return result.workspace});
  return created;
}
