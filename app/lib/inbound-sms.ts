import {appendCommunication} from "./communications";
import {logEvent} from "./observability";
import {updateStoredWorkspace,type StoredWorkspace} from "./workspace-storage";
import {sendExpoPush} from "./expo-push";
import {after} from "next/server";
import {isSmsStopReply,isSmsStartReply} from "./message-inbox";
import type {MessageAttachment} from "./message-attachments";
import {bareAttribution,offerCopy,textKeywordAttribution} from "./inbound";

// Loaded only when a ping is due, so the webhook itself stays light.
const pingWorkspace=async(workspaceId:string,reason:'sms'|'call'|'lead')=>(await import("./cove-net/ping")).pingWorkspace(workspaceId,reason);
const help = /^\s*(help|info)\s*[.!]?\s*$/i;
const digits = (value: string) => value.replace(/\D/g, "").slice(-10);

/** Saves one incoming text on the matching lead (or a new lead), for any provider. */
export async function saveInboundSms(input:{workspaceId:string;workspace:StoredWorkspace;from:string;to:string;body:string;sid:string;optOutType?:string;mediaCount:number;attachments?:MessageAttachment[];provider:"telnyx"}){
  const {from,to,body,sid,mediaCount,provider,workspace}=input;
  const attachments=input.attachments||[];
  const assignment={workspaceId:input.workspaceId};
  const optOutType=String(input.optOutType||"").toUpperCase();
  const isStop=optOutType==="STOP"||isSmsStopReply(body);
  const isStart=optOutType==="START"||isSmsStartReply(body);
  const isHelp=optOutType==="HELP"||help.test(body);
  const phone = digits(from);
  if (!phone) return {saved:false,matched:false,duplicate:false,isStop,isHelp};
  let matched = false;
  let duplicate = false;
  await updateStoredWorkspace(assignment.workspaceId, (current) => {
    matched = false;
    duplicate = false;
    const leads = (current.leads as Array<Record<string, unknown>>).map(
      (raw) => {
        if (digits(String(raw.phone || "")) !== phone) return raw;
        matched = true;
        if (
          Array.isArray(raw.communications) &&
          raw.communications.some((item) => item.providerId === sid)
        ) {
          duplicate = true;
          return raw;
        }
        const sentAt = new Date().toISOString();
        const optedOut = isStop;
        const optedIn = isStart;
        return {
          ...raw,
          lastInboundAt: sentAt,
          automationEnabled: isStop?false:raw.automationEnabled,
          automationUpdatedAt: sentAt,
          lastContact: optedOut
            ? "STOP received · outreach closed"
            : "Text reply received",
          automationNextAt: "",
          automationStatus: optedOut ? "opted out" : raw.automationEnabled===false&&raw.automationStatus!=="replied"?raw.automationStatus:"replied",
          ...(optedOut
            ? {
                smsOptOut: true,
                smsConsent: false,
                doNotCall: true,
                stage: "Closed",
                status: "Closed",
                outcome: "Not interested",
                sourceDisposition: "Lost - Not Interested",
                followUp: "",
              }
            : optedIn
              ? { smsOptOut: false, smsConsent: true }
              : {}),
          communications: appendCommunication(raw.communications, {
            id: sid,
            channel: "sms",
            direction: "inbound",
            body,from,to,mediaCount,attachments,
            status: "received",
            sentAt,
            provider,
            providerId: sid,
          }),
        };
      },
    );
    if (!matched) {
      const sentAt = new Date().toISOString(),
        optedOut = isStop,
        // A text that opens with an inbound page keyword (REVIEW, REVISION) came from that page's Text us button.
        keyword = textKeywordAttribution(body);
      leads.unshift({
        id: Date.now(),
        name: `Inbound text · ${from.slice(-4)}`,
        phone: from,
        email: "",
        city: "",
        status: optedOut ? "Closed" : "Ready",
        stage: optedOut ? "Closed" : "New lead",
        outcome: optedOut ? "Not interested" : "Not contacted",
        notes: "Created automatically from an inbound text.",
        followUp: "",
        doNotCall: optedOut,
        lastContact: optedOut
          ? "STOP received · outreach closed"
          : "Text reply received",
        line: "life",
        source: "Inbound SMS",
        leadCost: 0,
        product: keyword?.offer ? `${offerCopy[keyword.offer].en.title} (text)` : "Inbound inquiry",
        inboundAt: sentAt,
        attribution: bareAttribution("text", new Date(sentAt), keyword ? {source: "Inbound page", offer: keyword.offer, language: keyword.language} : {}),
        sourceDisposition: optedOut ? "Lost - Not Interested" : "New",
        importedAt: sentAt,
        received: sentAt,
        smsConsent: !optedOut&&!isHelp,
        smsOptOut: optedOut,
        lastInboundAt: sentAt,
        automationEnabled: false,
        automationUpdatedAt: sentAt,
        automationNextAt: "",
        automationStatus: optedOut ? "opted out" : "replied",
        communications: [
          {
            id: sid,
            channel: "sms",
            direction: "inbound",
            body,from,to,mediaCount,attachments,
            status: "received",
            sentAt,
            provider,
            providerId: sid,
          },
        ],
      });
    }
    return { ...current, leads };
  });
  if (!duplicate)
    after(async () => {
      // Cove's net checks the new text at the same time as the phone alert (it never throws).
      const ping = isStop ? Promise.resolve() : pingWorkspace(assignment.workspaceId, "sms");
      try {
        return await sendExpoPush(
          workspace.profile.expoPushToken,
          matched ? "New Pacifica message" : "New Pacifica lead",
          body,
          { channel: "sms" },
        );
      } finally { await ping; }
    });
  logEvent("inbound_sms_saved", {
    workspaceId: assignment.workspaceId,
    matched,
    optedOut: isStop,
    fromLast4: phone.slice(-4),
  });
  return {saved:true,matched,duplicate,isStop,isHelp};
}
