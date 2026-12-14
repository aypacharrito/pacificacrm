import {createHash} from "node:crypto";
import {workspaceRedis,workspaceRedisConfig} from "./workspace-storage";
import type {MessageAttachment} from "./message-attachments";
import {isMessageAudio,messageAudioName} from './message-audio';
const maxBytes=8*1024*1024;
async function copyMedia(workspaceId:string,identity:string,name:string,type:string,response:Response):Promise<MessageAttachment>{
 if(!response.ok||!response.body)throw Error("Attachment unavailable");if(Number(response.headers.get("content-length"))>maxBytes)throw Error("Attachment too large to archive");
 const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>maxBytes)throw Error("Attachment too large to archive");chunks.push(value)}}finally{await reader.cancel()}
 if(!workspaceRedisConfig().url)throw Error("Media archive unavailable");const token=createHash("sha256").update(`${workspaceId}:${identity}`).digest("hex");
 await workspaceRedis(["SET",`pacifica:message-archive:v1:${workspaceId}:${token}`,JSON.stringify({workspaceId,name,type,size,base64:Buffer.concat(chunks).toString("base64"),expiresAt:0})]);return {url:`/api/message-media/${token}?history=1`,name,type};
}
/** Copies a text's pictures, PDFs and voice notes from Telnyx's short-lived links into Pacifica's own archive. */
export async function archiveInboundSmsMedia(workspaceId:string,sid:string,media:Array<{url?:string;content_type?:string}>):Promise<MessageAttachment[]>{
 const files=media.filter(item=>/^https:\/\//i.test(String(item.url||""))).slice(0,10);
 const saved:MessageAttachment[]=[];
 for(const [index,item] of files.entries()){
  const type=String(item.content_type||"application/octet-stream").toLowerCase();
  const name=isMessageAudio(type)?messageAudioName(type):`Attachment ${index+1}${type==="application/pdf"?".pdf":""}`;
  const response=await fetch(String(item.url),{signal:AbortSignal.timeout(12000),cache:"no-store"});
  saved.push(await copyMedia(workspaceId,`${sid}:${index}`,name,type,response));
 }
 return saved;
}
