import {logError,logEvent} from "./observability";
import {gmailSender,sendWithGmail,type GmailAttachment} from "./connected/gmail-send";

// Pacifica sends email only through the workspace owner's connected Google
// account (Settings → Integrations → Connected accounts). There is no other
// outbound email provider.

export type OutboundEmailInput={
  workspaceId:string;
  deadline?:number;
  to:string;
  subject:string;
  text:string;
  fromName?:string;
  replyTo?:string;
  idempotencyKey:string;
  attachments?:Array<{path:string;filename:string;contentType?:string}>;
};

export type EmailProviderStatus={configured:boolean;provider:"gmail"|"none";from:string;message:string};

const maxAttachmentBytes=15*1024*1024;
function email(value:string){return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())?value.trim():""}
function escapeHtml(value:string){return value.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#039;")}

export async function outboundEmailStatus(workspaceId:string):Promise<EmailProviderStatus>{
  const grant=await gmailSender(workspaceId);
  if(grant)return {configured:true,provider:"gmail",from:grant.email,message:`Sending from ${grant.email}`};
  return {configured:false,provider:"none",from:"",message:"Connect Google with mailbox actions in Settings → Integrations → Connected accounts to send email"};
}

async function download(item:{path:string;filename:string;contentType?:string},signal:AbortSignal):Promise<GmailAttachment>{
  const response=await fetch(item.path,{signal});
  if(!response.ok)throw new Error(`Could not attach ${item.filename}`);
  const content=new Uint8Array(await response.arrayBuffer());
  if(content.length>maxAttachmentBytes)throw new Error(`${item.filename} is too large to email`);
  return {filename:item.filename,contentType:item.contentType||response.headers.get("content-type")?.split(";")[0]||"application/octet-stream",content};
}

export async function sendOutboundEmail(input:OutboundEmailInput){
  const to=email(input.to);if(!to)throw new Error("This contact does not have a valid email address");
  const subject=input.subject.trim().slice(0,200);if(!subject)throw new Error("Add an email subject");
  const text=input.text.trim().slice(0,10000);if(!text)throw new Error("Write an email first");
  const fromName=(input.fromName||"").replace(/[<>\r\n"]/g,"").trim().slice(0,80);
  const replyTo=email(input.replyTo||"")||undefined;
  const signal=AbortSignal.timeout(Math.max(1,Math.min(15000,(input.deadline??Infinity)-Date.now())));
  try{
    const files=(input.attachments||[]).filter(item=>/^https:\/\//i.test(item.path)&&item.filename).slice(0,10);
    const attachments=await Promise.all(files.map(item=>download(item,signal)));
    const sent=await sendWithGmail(input.workspaceId,{to,subject,text,fromName,replyTo,attachments,
      html:`<div style="font-family:Arial,sans-serif;white-space:pre-wrap;line-height:1.6">${escapeHtml(text)}</div>`});
    logEvent("email_sent",{provider:"gmail",providerId:sent.id,toDomain:to.split("@")[1]});
    return {id:sent.id,provider:"gmail" as const};
  }catch(error){logError("email_send_failed",error,{provider:"gmail",toDomain:to.split("@")[1]});throw error}
}
