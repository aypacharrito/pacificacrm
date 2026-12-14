import { isHostedRuntime } from "../../../lib/hosted-runtime";
import {archiveMessageFiles} from "../../../lib/message-media-archive";
import {isMessageAudio} from '../../../lib/message-audio';
import {smsFailureMessage} from "../../../lib/sms-delivery";
import {SmsPreflightError} from "../../../lib/sms-preflight";
import { blocksAiText } from "../../../lib/ai-sms-recipients";
import { hasContactPermission } from "../../../lib/contact-permission";
import { getPacificaAccess } from "../../../lib/clerk-access";
import { isClerkConfigured } from "../../../lib/clerk-config";
import { phoneAssignmentForWorkspace, teammateId } from "../../../lib/phone-assignments";
import { outboundSmsStatus, sendOutboundSms } from "../../../lib/outbound-sms";
import {
  readStoredWorkspace,
  updateStoredWorkspace,
} from "../../../lib/workspace-storage";

export const runtime = "nodejs";

type ProviderMessage = {
  sid: string;
  num_media?: string;
  direction: string;
  from: string;
  to: string;
  body: string;
  status: string;
  date_sent?: string;
  date_created?: string;
  error_code?: number | null;
};

async function workspaceAccess() {
  const access = isClerkConfigured()
    ? await getPacificaAccess()
    : { allowed: !isHostedRuntime(), userId: "local", email: "local" };
  if (!access.allowed)
    throw new Error("An active Pacifica subscription is required.");
  return access;
}

async function workspacePhone() {
  const access = await workspaceAccess();
  const assignment = await phoneAssignmentForWorkspace(
    access.userId,
    access.email,
  );
  const phone = assignment?.phoneNumber || "";
  if (!phone)
    throw new Error(
      "This Pacifica workspace does not have a phone number yet.",
    );
  return { phone, workspaceId: access.userId, email: access.email };
}


function normalized(value: string) {
  const digits = value.replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  if (/^\+[1-9]\d{7,14}$/.test(value.trim())) return value.trim();
  return "";
}

function safe(message: ProviderMessage) {
  const failed =
    message.status === "failed" || message.status === "undelivered";
  return {
    id: message.sid,
    mediaCount: Math.min(10,Math.max(0,Number(message.num_media)||0)),
    direction: message.direction,
    from: message.from,
    to: message.to,
    body: message.body,
    status: message.status,
    sentAt:
      message.date_sent || message.date_created || new Date().toISOString(),
    errorCode: message.error_code || null,
    failureReason: failed ? smsFailureMessage(message.error_code) : null,
  };
}

/** The inbox comes from what Pacifica saved on each contact (Telnyx has no message list to read back). */
async function history(phone: string, workspaceId: string, email: string) {
  const [sending, workspace] = await Promise.all([
    outboundSmsStatus(workspaceId, email),
    readStoredWorkspace(workspaceId),
  ]);
  const messages = (workspace?.leads || [])
    .flatMap((raw) => {
      const lead = raw as Record<string, unknown>;
      return Array.isArray(lead.communications)
        ? (lead.communications as Array<Record<string, unknown>>)
        : [];
    })
    .filter((item) => item.channel === "sms")
    .map((item) => {
      const status = String(item.status || "");
      const failed = status === "failed" || status === "undelivered";
      return {
        id: String(item.providerId || item.id || ""),
        mediaCount: Math.min(10, Math.max(0, Number(item.mediaCount) || 0)),
        direction: item.direction === "inbound" ? "inbound" : "outbound-api",
        from: String(item.from || (item.direction === "inbound" ? "" : phone)),
        to: String(item.to || (item.direction === "inbound" ? phone : "")),
        body: String(item.body || ""),
        status,
        sentAt: String(item.sentAt || new Date().toISOString()),
        errorCode: null,
        failureReason: failed ? String(item.failureReason || "Telnyx couldn't deliver this text") : null,
      };
    })
    .sort((left, right) => Date.parse(right.sentAt) - Date.parse(left.sentAt))
    .slice(0, 500);
  return Response.json(
    { configured: sending.configured, historyAvailable: true, sending, phone, messages },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function GET() {
  try {
    const { phone, workspaceId, email } = await workspacePhone();
    return await history(phone, workspaceId, email);
  } catch (error) {
    console.error(
      "[phone/messages] load failed",
      error instanceof Error ? error.message : "unknown",
    );
    return Response.json(
      {
        configured: false,
        error:
          "Pacifica CRM: Messages could not be loaded. Refresh or check Settings → Calling.",
      },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      to?: string;
      body?: string;
      permissionDocumented?: boolean;
      sendMode?: "ai" | "manual";
      mediaUrls?: string[];
    };
    const to = normalized(String(body.to || ""));
    const text = String(body.body || "")
      .trim()
      .slice(0, 1400);
    const mediaUrls = Array.isArray(body.mediaUrls)
      ? body.mediaUrls
          .map(String)
          .filter((value) => /^https:\/\//i.test(value))
          .slice(0, 10)
      : [];
    if (!to)
      return Response.json(
        { error: "Enter a valid US mobile number" },
        { status: 400 },
      );
    if (!text && !mediaUrls.length)
      return Response.json(
        { error: "Write a message or attach a file first" },
        { status: 400 },
      );
    const access = await workspaceAccess();
    const workspace = await readStoredWorkspace(access.userId);
    const digits = to.replace(/\D/g, "").slice(-10);
    const lead = workspace?.leads.find((raw) => {
      const item = raw as Record<string, unknown>;
      return (
        String(item.phone || "")
          .replace(/\D/g, "")
          .slice(-10) === digits
      );
    }) as Record<string, unknown> | undefined;
    if (!lead || lead.deletedAt)
      return Response.json(
        {
          error:
            "Save this phone number as a workspace contact before texting.",
        },
        { status: 400 },
      );
    if (
      workspace!.leads.some((raw) => {
        const item = raw as Record<string, unknown>;
        return (
          String(item.phone || "")
            .replace(/\D/g, "")
            .slice(-10) === digits &&
          ((body.sendMode === "ai" && blocksAiText(item)) ||
            item.smsOptOut ||
            item.doNotCall ||
            item.deletedAt)
        );
      })
    )
      return Response.json(
        {
          error:
            "AI texting is paused for this contact because it is interested, closed, paused, opted out, Do Not Call, or deleted.",
        },
        { status: 403 },
      );
    if (body.sendMode!=="ai" && body.permissionDocumented === true && lead.smsConsent !== true) {
      await updateStoredWorkspace(access.userId, (current) => ({
        ...current,
        leads: current.leads.map((raw) => {
          const item = raw as Record<string, unknown>;
          return item.id === lead.id && !item.smsOptOut
            ? { ...item, smsConsent: true }
            : item;
        }),
      }));
    }
    const permissionLead =
      body.sendMode!=="ai" && body.permissionDocumented === true ? { ...lead, smsConsent: true } : lead;
    if (!hasContactPermission(permissionLead, workspace!.profile, "sms"))
      return Response.json(
        {
          error: lead.smsOptOut
            ? "This contact opted out of SMS."
            : "Document this contact’s SMS consent before sending.",
        },
        { status: 403 },
      );
    const attachments=mediaUrls.length?await archiveMessageFiles(access.userId,mediaUrls.map(path=>({path,filename:"Attachment",contentType:""})),new URL(request.url).origin):[];
    const result = await sendOutboundSms({
      workspaceId: access.userId,
      memberId: teammateId(access),
      workspaceEmail: access.email,
      to,
      body: text,
      automated: body.sendMode === "ai",
      authorship: body.sendMode === "ai" ? "automation" : "owner",
      mediaUrls,attachments,
    });
    const message: ProviderMessage = {
      sid: result.id,
      num_media: String(mediaUrls.length),
      direction: "outbound-api",
      from: result.from,
      to,
      body:
        text ||
        (attachments.length&&attachments.every(file=>isMessageAudio(file.type))?'':`[${mediaUrls.length} attachment${mediaUrls.length === 1 ? "" : "s"}]`),
      status: result.status,
      date_created: new Date().toISOString(),
    };
    console.log("[phone/messages] sent", {
      id: result.id,
      toLast4: to.slice(-4),
    });
    return Response.json({ ok: true, historySaved:result.historySaved,message: {...safe(message),body:result.communication?.body||message.body,attachments} });
  } catch (error) {
    if(error instanceof SmsPreflightError)return Response.json({error:error.message,code:error.code,submitted:false},{status:422});
    console.error(
      "[phone/messages] send failed",
      error instanceof Error ? error.message : "unknown",
    );
    return Response.json(
      {
        error:
          error instanceof Error ? error.message : "Pacifica CRM: This text could not be submitted. Check Settings → Calling before trying again.",
      },
      { status: 500 },
    );
  }
}
