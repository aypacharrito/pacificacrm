import {after} from "next/server";
import {assignmentLine,phoneAssignmentForNumber} from "../../../lib/phone-assignments";
import {logError} from "../../../lib/observability";
import {recordTelnyxCall,telnyxLoginForWorkspace,telnyxWebhookUrl,trustedTelnyxWebhook,xmlEscape} from "../../../lib/telnyx";

export const runtime="nodejs";

const xml=(body:string,status=200)=>new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`,{status,headers:{"Content-Type":"text/xml; charset=utf-8","Cache-Control":"no-store"}});
const closing="<Say>We could not answer. Please try again shortly.</Say><Hangup/>";
// Loaded only when a missed call needs Cove's net, so the webhook stays light.
const pingWorkspace=async(workspaceId:string)=>(await import("../../../lib/cove-net/ping")).pingWorkspace(workspaceId,"call");
// An unknown caller becomes a contact (Reports → Inbound). Loaded after the reply, so the webhook stays light.
const saveCaller=(workspaceId:string,from:string,answered:boolean)=>{try{after(async()=>{await (await import("../../../lib/inbound-calls")).saveInboundCall(workspaceId,from,answered).catch(error=>logError("inbound_call_contact_failed",error,{workspaceId}))})}catch{/* outside a request */}};

/**
 * TeXML for calls to a Telnyx number: ring that line's browser login (the teammate's, or the workspace's), then
 * (step=dial-result) save how the call went for Cove's missed-call net.
 * Outgoing browser calls don't come here; they leave through the workspace's
 * credential connection with its caller ID locked to the workspace number.
 */
export async function POST(request:Request){
  const raw=await request.text();
  if(!await trustedTelnyxWebhook(request,raw,"voice"))return xml("<Reject/>",403);
  const form=new URLSearchParams(raw);
  const to=String(form.get("To")||"");
  const from=String(form.get("From")||"");
  const assignment=await phoneAssignmentForNumber(to).catch(()=>null);
  if(new URL(request.url).searchParams.get("step")==="dial-result"){
    if(!assignment)return xml(closing);
    const status=String(form.get("DialCallStatus")||"").toLowerCase();
    const duration=Math.max(0,Number(form.get("DialCallDuration"))||0);
    const answered=status==="completed"&&duration>0;
    const sid=String(form.get("CallSid")||form.get("CallSidLegacy")||crypto.randomUUID()).slice(0,200);
    await recordTelnyxCall(assignment.workspaceId,{sid,from,to,status:answered?"completed":["busy","failed","canceled"].includes(status)?status:"no-answer",direction:"inbound",startedAt:Date.now()-duration*1000,durationSeconds:duration}).catch(error=>logError("call_history_failed",error,{workspaceId:assignment.workspaceId}));
    saveCaller(assignment.workspaceId,from,answered);
    if(answered)return xml("<Hangup/>");
    after(async()=>{await pingWorkspace(assignment.workspaceId).catch(error=>logError("missed_call_ping_failed",error,{workspaceId:assignment.workspaceId}))});
    return xml(closing);
  }
  // A teammate's number rings their own browser login; until they've signed in once, it rings the workspace's.
  const login=assignment?(await telnyxLoginForWorkspace(assignmentLine(assignment)).catch(()=>null))||(assignment.memberId?await telnyxLoginForWorkspace(assignment.workspaceId).catch(()=>null):null):null;
  if(!assignment||!login){
    console.warn("[telnyx/voice] no browser login for this number",{toLast4:to.slice(-4),assigned:Boolean(assignment)});
    if(assignment){await recordTelnyxCall(assignment.workspaceId,{sid:String(form.get("CallSid")||crypto.randomUUID()).slice(0,200),from,to,status:"no-answer",direction:"inbound",startedAt:Date.now(),durationSeconds:0}).catch(()=>undefined);saveCaller(assignment.workspaceId,from,false)}
    return xml(`<Say>Thank you for calling. Nobody can take your call right now. Please try again shortly.</Say><Hangup/>`);
  }
  const callerId=/^\+?[1-9]\d{7,14}$/.test(from)?from:to;
  const action=new URL(await telnyxWebhookUrl("voice"));action.searchParams.set("step","dial-result");
  return xml(`<Dial callerId="${xmlEscape(callerId)}" timeout="25" answerOnBridge="true" action="${xmlEscape(action.toString())}" method="POST"><Sip>sip:${xmlEscape(login.sipUsername)}@sip.telnyx.com</Sip></Dial>`);
}
