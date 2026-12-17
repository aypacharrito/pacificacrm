import {randomUUID} from "node:crypto";
import {isHostedRuntime} from "../../../lib/hosted-runtime";
import {getPacificaAccess} from "../../../lib/clerk-access";
import {isClerkConfigured} from "../../../lib/clerk-config";
import {readStoredWorkspace,updateStoredWorkspace} from "../../../lib/workspace-storage";
import {phoneAssignmentForWorkspace} from "../../../lib/phone-assignments";
import {cleanInboundState,cleanLicense,cleanSlug,validSlug,type InboundPage,type PublicInboundPage} from "../../../lib/inbound";
import {readPageStats,savePublicPage} from "../../../lib/inbound-store";

export const runtime="nodejs";
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
async function identity(){if(!isClerkConfigured())return isHostedRuntime()?null:{userId:"local",role:"owner"};const access=await getPacificaAccess();return access.allowed?access:null}

async function workspaceNumber(workspaceId:string){
  const assignment=await phoneAssignmentForWorkspace(workspaceId).catch(()=>null);
  return {phone:assignment?.phoneNumber||"",textReady:assignment?.smsStatus==="registered"};
}

/** The workspace's inbound page (Reports → Inbound): its settings, its public address and the last 30 days of counts. */
export async function GET(){
  const user=await identity();if(!user)return json({error:"Sign in required."},401);
  try{
    const workspace=await readStoredWorkspace(user.userId),pages=cleanInboundState(workspace?.inbound).pages,number=await workspaceNumber(user.userId);
    const stats=await Promise.all(pages.map(page=>readPageStats(user.userId,page.id)));
    return json({pages:pages.map((page,index)=>({...page,stats:stats[index]})),business:workspace?.profile.businessName||"",...number,canEdit:user.role!=="agent"});
  }catch{return json({error:"Inbound pages could not load."},503)}
}

/** Creates or updates the page. Owner or manager only. Publishing it makes /go/<slug> public, so the agency name and license are required. */
export async function POST(request:Request){
  const user=await identity();if(!user)return json({error:"Sign in required."},401);
  if(user.role==="agent")return json({error:"Ask the workspace owner or a manager to change the inbound page."},403);
  try{
    const body=await request.json() as Record<string,unknown>;
    const slug=cleanSlug(body.slug),licenseNumber=cleanLicense(body.licenseNumber),enabled=body.enabled!==false;
    if(!validSlug(slug))throw Error("Use 3 to 40 letters, numbers or dashes for the web address.");
    const workspace=await readStoredWorkspace(user.userId);if(!workspace)throw Error("Open Pacifica once before creating a page.");
    const business=workspace.profile.businessName.trim();
    if(enabled&&!business)throw Error("Add your agency name in Settings → Workspace first. The page shows it.");
    if(enabled&&!/^[A-Z0-9][A-Z0-9-]{4,19}$/.test(licenseNumber))throw Error("Enter the agency's insurance license number. California requires it on ads.");
    const previous=cleanInboundState(workspace.inbound).pages[0],now=new Date().toISOString();
    const page:InboundPage={id:previous?.id||randomUUID(),slug,offer:"auto-renewal",enabled,licenseNumber,createdAt:previous?.createdAt||now,updatedAt:now};
    const number=await workspaceNumber(user.userId);
    const snapshot:PublicInboundPage={workspaceId:user.userId,pageId:page.id,slug,offer:page.offer,business,phone:number.phone,textReady:number.textReady,licenseNumber,enabled};
    await savePublicPage(snapshot,previous?.slug);
    await updateStoredWorkspace(user.userId,current=>({...current,inbound:{pages:[page]}}));
    return json({ok:true,page,path:`/go/${slug}`});
  }catch(error){return json({error:error instanceof Error?error.message:"Could not save the page."},400)}
}
