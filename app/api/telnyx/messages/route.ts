import {phoneAssignmentForNumber} from "../../../lib/phone-assignments";
import {logError,logEvent} from "../../../lib/observability";
import {readStoredWorkspace,updateStoredWorkspace} from "../../../lib/workspace-storage";
import {saveInboundSms} from "../../../lib/inbound-sms";
import {archiveInboundSmsMedia} from "../../../lib/incoming-message-media";
import {nextSmsDeliveryStatus,smsFailureMessage} from "../../../lib/sms-delivery";
import {settleSms} from "../../../lib/sms-budget";
import {telnyxMessageStatus,trustedTelnyxWebhook} from "../../../lib/telnyx";

export const runtime="nodejs";

type TelnyxMessagePayload={
  id?:string;
  direction?:string;
  text?:string;
  from?:{phone_number?:string};
  to?:Array<{phone_number?:string;status?:string}>;
  media?:Array<{url?:string;content_type?:string}>;
  errors?:Array<{code?:string;title?:string;detail?:string}>;
  cost?:{amount?:string}|null;
};
type TelnyxEvent={data?:{id?:string;event_type?:string;payload?:TelnyxMessagePayload}};

const digits=(value:string)=>value.replace(/\D/g,"").slice(-10);
const safeWorkspace=(value:string)=>value.replace(/[^a-zA-Z0-9_-]/g,"").slice(0,160);

async function received(payload:TelnyxMessagePayload){
  const to=String(payload.to?.[0]?.phone_number||"");
  const from=String(payload.from?.phone_number||"");
  const sid=String(payload.id||crypto.randomUUID());
  const assignment=await phoneAssignmentForNumber(to);
  if(!assignment){logError("inbound_sms_unassigned",new Error("No workspace assignment"),{toLast4:digits(to).slice(-4),provider:"telnyx"});return {saved:false}}
  const workspace=await readStoredWorkspace(assignment.workspaceId);
  if(!workspace)return {saved:false};
  const body=String(payload.text||"").trim().slice(0,10000);
  // Telnyx answers STOP/HELP keywords itself; Pacifica records the opt-out on the lead.
  const media=payload.media||[];
  const attachments=media.length?await archiveInboundSmsMedia(assignment.workspaceId,sid,media).catch(error=>{logError("inbound_media_archive_failed",error,{workspaceId:assignment.workspaceId});return []}):[];
  const result=await saveInboundSms({workspaceId:assignment.workspaceId,workspace,from,to,body,sid,mediaCount:Math.min(10,media.length),attachments,provider:"telnyx"});
  return {saved:result.saved};
}

async function delivery(workspaceId:string,payload:TelnyxMessagePayload){
  const providerId=String(payload.id||"");
  if(!workspaceId||!providerId)return {matched:false};
  const raw=String(payload.to?.[0]?.status||"");
  const status=telnyxMessageStatus(raw);
  const error=payload.errors?.[0];
  let matched=false;
  await updateStoredWorkspace(workspaceId,current=>{
    matched=false;
    const leads=current.leads.map(item=>{
      const lead=item as Record<string,unknown>;
      if(!Array.isArray(lead.communications))return lead;
      let changed=false;
      const communications=(lead.communications as Array<Record<string,unknown>>).map(entry=>{
        if(entry.providerId!==providerId)return entry;
        matched=true;
        const next=nextSmsDeliveryStatus(String(entry.status||""),status);
        if(next===entry.status)return entry;
        changed=true;
        const errorCode=Number(error?.code)||undefined;
        return {...entry,status:next,...(status==="failed"?{errorCode,failureReason:smsFailureMessage(errorCode)}:{failureReason:undefined})};
      });
      return changed?{...lead,communications}:lead;
    });
    return matched?{...current,leads}:current;
  });
  const amount=Number(payload.cost?.amount);
  if(matched&&Number.isFinite(amount)&&amount>0)await settleSms(workspaceId,providerId,{actualCents:Math.ceil(amount*100)}).catch(()=>logEvent("sms_cost_reconciliation_pending",{workspaceId,providerId}));
  return {matched};
}

export async function POST(request:Request){
  const raw=await request.text();
  if(!await trustedTelnyxWebhook(request,raw,"messages"))return Response.json({error:"Invalid Telnyx signature"},{status:403});
  let event:TelnyxEvent;
  try{event=JSON.parse(raw) as TelnyxEvent}catch{return Response.json({error:"Unreadable event"},{status:400})}
  const type=String(event.data?.event_type||"");
  const payload=event.data?.payload||{};
  try{
    if(type==="message.received"){
      const result=await received(payload);
      logEvent("telnyx_message_received",{saved:result.saved});
      return Response.json({received:true});
    }
    if(type==="message.sent"||type==="message.finalized"){
      const workspaceId=safeWorkspace(new URL(request.url).searchParams.get("workspace")||"");
      const result=await delivery(workspaceId,payload);
      logEvent("sms_delivery_updated",{workspaceId,provider:"telnyx",status:telnyxMessageStatus(String(payload.to?.[0]?.status||"")),matched:result.matched});
      return Response.json({received:true,matched:result.matched});
    }
    return Response.json({received:true,ignored:true});
  }catch(error){
    logError("telnyx_message_webhook_failed",error,{type});
    return Response.json({error:"Telnyx message webhook failed"},{status:500});
  }
}
