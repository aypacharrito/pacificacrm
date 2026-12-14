import { isHostedRuntime } from "../../../lib/hosted-runtime";
import { getPacificaAccess } from "../../../lib/clerk-access";
import { isClerkConfigured } from "../../../lib/clerk-config";
import { phoneAssignmentForWorkspace } from "../../../lib/phone-assignments";
import { ensureTelnyxLogin, requireTelnyxSetup, telnyxConfigured, telnyxLoginToken } from "../../../lib/telnyx";

export const runtime = "nodejs";

/** A 24-hour Telnyx login for this workspace's browser phone. Its caller ID is locked to the workspace number. */
export async function GET() {
  const access=isClerkConfigured()?await getPacificaAccess():{allowed:!isHostedRuntime(),userId:"local",email:"local"};
  if(!access.allowed||!access.userId)return Response.json({error:"An active Pacifica subscription is required."},{status:403});
  if(!telnyxConfigured())return Response.json({error:"Calling needs TELNYX_API_KEY in Cloudflare."},{status:503});
  const assignment=await phoneAssignmentForWorkspace(access.userId).catch(()=>null);
  if(!assignment)return Response.json({error:"This workspace doesn't have a phone number yet. Get one in Settings → Calling."},{status:409});
  try{
    const setup=await requireTelnyxSetup();
    const login=await ensureTelnyxLogin(access.userId,assignment.phoneNumber,setup);
    const token=await telnyxLoginToken(login);
    return Response.json({token,provider:"telnyx",phoneNumber:assignment.phoneNumber,incomingEnabled:true,expiresIn:86400},{headers:{"Cache-Control":"no-store"}});
  }catch(error){
    console.error("[phone/token] telnyx login failed",error instanceof Error?error.message:"unknown error");
    return Response.json({error:error instanceof Error?error.message:"Calling couldn't start."},{status:503});
  }
}
