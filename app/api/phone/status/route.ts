import { isHostedRuntime } from "../../../lib/hosted-runtime";
import { getPacificaAccess } from "../../../lib/clerk-access";
import { isClerkConfigured } from "../../../lib/clerk-config";
import { phoneAssignmentForMember, teammateId } from "../../../lib/phone-assignments";
import { telnyxConfigured, telnyxLiveCall, validCallControlId } from "../../../lib/telnyx";
import { syncTextingStatus } from "../../../lib/texting-sync";

export const runtime = "nodejs";

/**
 * Without ?callSid: whether this workspace's phone is ready.
 * With ?callSid: how a live call of this workspace ended, from Telnyx's call events
 * (the dialer uses it to skip numbers that didn't answer).
 */
export async function GET(request: Request) {
  const access = isClerkConfigured()
    ? await getPacificaAccess()
    : { allowed: !isHostedRuntime(), userId: "local", email: "local" };
  if (!access.allowed)
    return Response.json({ configured: false, error: "An active Pacifica subscription is required." }, { status: 403 });
  const callSid = new URL(request.url).searchParams.get("callSid");
  if (callSid !== null) {
    const id = validCallControlId(callSid);
    if (!id) return Response.json({ error: "Invalid call" }, { status: 400 });
    const live = await telnyxLiveCall(id).catch(() => null);
    const result = live && live.workspaceId === access.userId
      ? { callSid: id, humanDetected: Boolean(live.answeredAt), detectionStatus: live.detectionStatus || "" }
      : null;
    return Response.json({ result }, { headers: { "Cache-Control": "no-store" } });
  }
  const { assignment } = await syncTextingStatus(await phoneAssignmentForMember(access.userId, teammateId(access)).catch(() => null));
  const phoneNumber = assignment?.phoneNumber || "";
  return Response.json(
    {
      configured: Boolean(telnyxConfigured() && phoneNumber),
      provider: "telnyx",
      phoneNumber: phoneNumber || "No number assigned",
      mode: "Browser / Wi-Fi",
      assignmentSource: assignment?.assignedBy || "none",
      smsStatus: assignment?.smsStatus || "unassigned",
      error: !telnyxConfigured() ? "Calling isn’t available right now." : undefined,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
