import {archiveInboundSmsMedia} from "../../../lib/incoming-message-media";
import { phoneAssignmentForNumber } from "../../../lib/phone-assignments";
import { logError } from "../../../lib/observability";
import { readStoredWorkspace } from "../../../lib/workspace-storage";
import {
  rejectedTwilioWebhook,
  validateTwilioWebhook,
} from "../../../lib/twilio-webhook";
import { saveInboundSms } from "../../../lib/inbound-sms";

export const runtime = "nodejs";

const digits = (value: string) => value.replace(/\D/g, "").slice(-10);

function twiml(message="") {
  const escaped=message.replace(/[<>&"']/g,value=>({"<":"&lt;",">":"&gt;","&":"&amp;",'"':"&quot;","'":"&apos;"})[value]||value);
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?><Response>${escaped?`<Message>${escaped}</Message>`:""}</Response>`,
    {
      headers: {
        "Content-Type": "text/xml; charset=utf-8",
        "Cache-Control": "no-store",
      },
    },
  );
}

export async function POST(request: Request) {
  const form = await request.formData();
  if (!(await validateTwilioWebhook(request, form)))
    return rejectedTwilioWebhook();
  try {
    const to = String(form.get("To") || "");
    const from = String(form.get("From") || "");
    const body = String(form.get("Body") || "")
      .trim()
      .slice(0, 10000);
    const sid = String(
      form.get("MessageSid") || form.get("SmsSid") || crypto.randomUUID(),
    );
    const assignment = await phoneAssignmentForNumber(to);
    if (!assignment) {
      logError("inbound_sms_unassigned", new Error("No workspace assignment"), {
        toLast4: digits(to).slice(-4),
      });
      return twiml();
    }
    const workspace = await readStoredWorkspace(assignment.workspaceId);
    if (!workspace) return twiml();
    const optOutType=String(form.get("OptOutType")||"").toUpperCase();
    const mediaCount=Math.min(10,Math.max(0,Number(form.get("NumMedia"))||0));
    const attachments=await archiveInboundSmsMedia(assignment.workspaceId,sid,mediaCount);
    const {saved,duplicate,isHelp}=await saveInboundSms({workspaceId:assignment.workspaceId,workspace,from,to,body,sid,optOutType,mediaCount,attachments,provider:"twilio"});
    if(!saved)return twiml();
    if(isHelp&&!optOutType&&!duplicate){
      const profile=workspace.profile;
      const support=profile.callbackNumber||profile.replyToEmail||to;
      return twiml(`${profile.businessName||"Pacifica"}: For help, contact ${support}. Reply STOP to opt out. Message and data rates may apply.`);
    }
    return twiml();
  } catch (error) {
    logError("inbound_sms_failed", error);
    return new Response("Unable to save incoming message", { status: 500 });
  }
}
