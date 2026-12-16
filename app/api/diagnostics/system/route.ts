import { deployInfo } from "../../../lib/hosted-runtime";
import {getPacificaAccess,isPrimaryWorkspaceOwner} from "../../../lib/clerk-access";
import {isClerkConfigured} from "../../../lib/clerk-config";
import {outboundEmailStatus} from "../../../lib/outbound-email";
import {outboundSmsStatus} from "../../../lib/outbound-sms";
import {phoneAssignmentForWorkspace} from "../../../lib/phone-assignments";
import {readStoredWorkspace,workspaceRedis,workspaceRedisConfig} from "../../../lib/workspace-storage";

export const runtime="nodejs";

export async function GET(){
  const access=isClerkConfigured()?await getPacificaAccess():null;
  if(!access||!isPrimaryWorkspaceOwner(access))return Response.json({error:"Access required"},{status:403,headers:{"Cache-Control":"no-store"}});
  const [workspace,assignment,sms,lastRun]=await Promise.all([readStoredWorkspace(access.userId),phoneAssignmentForWorkspace(access.userId),outboundSmsStatus(access.userId),workspaceRedis(["GET","pacifica:v2:automation:last-run"]).catch(()=>null)]);const email=await outboundEmailStatus(access.userId);
  const voiceReady=Boolean(assignment?.phoneNumber&&(process.env.TELNYX_API_KEY||"").trim());const storage=workspaceRedisConfig();const checks={storage:{ready:Boolean(storage.url&&storage.token)||Boolean(workspace),detail:storage.url?"Cloud workspace storage connected":"Fallback storage in use"},voice:{ready:voiceReady,detail:assignment?.phoneNumber||"Your number is being set up"},sms:{ready:sms.configured,detail:sms.message},email:{ready:email.configured,detail:email.message},emailReplies:{ready:email.configured,detail:email.configured?`Replies arrive in ${email.from}`:"Connect Google in Connected accounts to receive replies"},automation:{ready:Boolean(process.env.CRON_SECRET&&workspace?.profile.serverAutomationEnabled),detail:workspace?.profile.serverAutomationEnabled?"Background follow-ups are on":"Background follow-ups are off (Settings → Workspace)"},ai:{ready:Boolean(process.env.OPENAI_API_KEY),detail:process.env.OPENAI_API_KEY?"Cove is ready":"Cove is unavailable right now"},recording:{ready:voiceReady,detail:voiceReady?workspace?.profile.callAiSummaryEnabled?"Kept for 7 days · call reviews emailed to you":"Kept for 7 days":"Get a business number first"}};
  const ready=Object.values(checks).filter(check=>check.ready).length;return Response.json({status:ready===Object.keys(checks).length?"launch ready":"setup needed",ready,total:Object.keys(checks).length,checks,lastAutomationRun:typeof lastRun==="string"?JSON.parse(lastRun):null,release:deployInfo().release},{headers:{"Cache-Control":"no-store"}});
}
