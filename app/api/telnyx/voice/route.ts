import {phoneAssignmentForNumber} from "../../../lib/phone-assignments";
import {telnyxLoginForWorkspace,trustedTelnyxWebhook,xmlEscape} from "../../../lib/telnyx";

export const runtime="nodejs";

const xml=(body:string,status=200)=>new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`,{status,headers:{"Content-Type":"text/xml; charset=utf-8","Cache-Control":"no-store"}});

/**
 * TeXML for calls to a Telnyx number: ring the workspace's browser login.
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
  const login=assignment?await telnyxLoginForWorkspace(assignment.workspaceId).catch(()=>null):null;
  if(!assignment||!login){
    console.warn("[telnyx/voice] no browser login for this number",{toLast4:to.slice(-4),assigned:Boolean(assignment)});
    return xml(`<Say>Thank you for calling. Nobody can take your call right now. Please try again shortly.</Say><Hangup/>`);
  }
  const callerId=/^\+?[1-9]\d{7,14}$/.test(from)?from:to;
  return xml(`<Dial callerId="${xmlEscape(callerId)}" timeout="25" answerOnBridge="true"><Sip>sip:${xmlEscape(login.sipUsername)}@sip.telnyx.com</Sip></Dial><Say>We could not answer. Please try again shortly.</Say>`);
}
