import {reserveSms,settleSms} from "./sms-budget";
import {smsSegments} from "./lead-warming-policy";
import {appendCommunication,type StoredCommunication} from "./communications";
import {readStoredWorkspace,updateStoredWorkspace} from "./workspace-storage";
import type {MessageAttachment} from "./message-attachments";
import {automatedSmsBody} from "./message-footer";
import {assertAutomatedContact} from "./automated-contact";
import {logEvent} from "./observability";
import {smsReadiness} from "./sms-readiness";
import {phoneAssignmentForMember} from "./phone-assignments";
import {syncTextingStatus} from "./texting-sync";
import {validateSmsLinks} from "./sms-content-policy";
import {assertSmsDeliveryHistory,savedDeliveryRecords} from "./sms-preflight";

function normalized(value:string){
  const digits=value.replace(/\D/g,"");
  if(digits.length===10)return `+1${digits}`;
  if(digits.length===11&&digits.startsWith("1"))return `+${digits}`;
  return /^\+[1-9]\d{7,14}$/.test(value.trim())?value.trim():"";
}

/** `memberId`: a teammate texting by hand sends from their own number when they have one. Automations use the workspace number. */
export async function outboundSmsStatus(workspaceId:string,_email="",memberId=""){
  void _email;
  const {assignment}=await syncTextingStatus(await phoneAssignmentForMember(workspaceId,memberId));
  let credentialError="";
  if(!(process.env.TELNYX_API_KEY||"").trim())credentialError="Texting isn’t available right now."
  const sendingEnabled=process.env.PACIFICA_SMS_SENDING_ENABLED!=="false";
  return smsReadiness(assignment,sendingEnabled,credentialError);
}

export async function sendOutboundSms(input:{authorship?:'owner'|'automation';purpose?:'unanswered-reply';replyId?:string;idempotencyKey?:string;deadline?:number;workspaceId:string;memberId?:string;to:string;body:string;workspaceEmail?:string;automated?:boolean;scheduled?:boolean;officeReminderId?:string;mediaUrls?:string[];attachments?:MessageAttachment[]}){
  const requestedAt=Date.now();
  const signal=(ms:number)=>AbortSignal.timeout(Math.max(1,Math.min(ms,(input.deadline??Infinity)-Date.now())));
  const status=await outboundSmsStatus(input.workspaceId,input.workspaceEmail,input.automated?"":input.memberId||"");
  if(!status.configured)throw new Error(status.message);
  const to=normalized(input.to);if(!to)throw new Error("Lead has an invalid phone number");
  if(input.automated&&!/^\+1\d{10}$/.test(to))throw new Error("Automatic SMS is limited to US/Canada numbers; review other destinations personally.");
  const body=input.body.trim().slice(0,1500);const mediaUrls=(input.mediaUrls||[]).map(value=>String(value).trim()).filter(value=>/^https:\/\//i.test(value)).slice(0,10);if(!body&&!mediaUrls.length)throw new Error("Write a message or attach a file first");
  const links=validateSmsLinks(body);
  return sendTelnyxSms({...input,to,body,mediaUrls,links:links.length,requestedAt,from:status.from,signal});
}

type OutboundSmsInput=Parameters<typeof sendOutboundSms>[0];

/** Opt-out and consent checks, the SMS budget and contact history, then the text goes out through Telnyx. */
async function sendTelnyxSms(input:OutboundSmsInput&{to:string;body:string;mediaUrls:string[];links:number;requestedAt:number;from:string;signal:(ms:number)=>AbortSignal}){
  const {sendTelnyxMessage,telnyxSetup,TelnyxError}=await import("./telnyx");
  const {to,mediaUrls}=input;
  let text=input.body;
  if(input.officeReminderId){const {assertOfficeReminder}=await import("./office-reminder-permission");await assertOfficeReminder(input.workspaceId,input.officeReminderId,to)}
  if(input.automated){const workspace=await assertAutomatedContact(input.workspaceId,to,"sms",input.scheduled===true,input.replyId,input.purpose);text=automatedSmsBody(text,workspace.profile.businessName)}
  // Recent delivery failures to this number pause repeat texts before anything is charged.
  const saved=await readStoredWorkspace(input.workspaceId);
  assertSmsDeliveryHistory((saved?.leads||[]).flatMap(raw=>savedDeliveryRecords((raw as Record<string,unknown>).communications,to)));
  const reservation=await reserveSms(input.workspaceId,{to,body:text,automated:input.automated,key:input.idempotencyKey,replyId:input.replyId,purpose:input.purpose,mms:mediaUrls.length>0});
  let result;
  try{result=await sendTelnyxMessage({from:input.from,to,text,mediaUrls,messagingProfileId:(await telnyxSetup()).messagingProfileId||undefined,workspaceId:input.workspaceId,signal:input.signal(10000)})}
  catch(error){
    if(error instanceof TelnyxError&&error.status>=400&&error.status<500)await settleSms(input.workspaceId,reservation,{state:"rejected"});
    logEvent("sms_provider_rejected",{workspaceId:input.workspaceId,provider:"telnyx",code:error instanceof TelnyxError?error.code:undefined});
    throw new Error(error instanceof TelnyxError?`Telnyx didn't send this text: ${error.message}`:"Telnyx didn't send this text. Try again in a minute.");
  }
  await settleSms(input.workspaceId,reservation,{state:"submitted",providerId:result.id,...(result.costCents!=null?{actualCents:result.costCents}:{})});
  logEvent("sms_provider_accepted",{providerId:result.id,workspaceId:input.workspaceId,provider:"telnyx",status:result.status,mediaCount:mediaUrls.length,embeddedLinks:input.links,requestedAt:new Date(input.requestedAt).toISOString(),elapsedMs:Date.now()-input.requestedAt});
  const sentAt=new Date().toISOString();let historySaved=true;
  const communication:StoredCommunication={authorship:input.automated?"automation":input.authorship,id:result.id,providerId:result.id,channel:"sms",direction:"outbound",from:input.from,to,body:text,attachments:input.attachments,mediaCount:mediaUrls.length,status:result.status,sentAt,provider:"telnyx",segments:smsSegments(text).segments};
  try{await updateStoredWorkspace(input.workspaceId,current=>({...current,leads:current.leads.map(raw=>{const lead=raw as Record<string,unknown>;return normalized(String(lead.phone||""))===to?{...lead,lastSmsAt:sentAt,communications:appendCommunication(lead.communications,communication)}:lead})}))}catch{historySaved=false;logEvent("sms_history_pending",{workspaceId:input.workspaceId,providerId:result.id})}
  return {historySaved,communication,id:result.id,provider:"telnyx" as const,status:result.status,from:input.from};
}
