import { clerkClient } from "@clerk/nextjs/server";
import { getPacificaAccess, isPacificaPlatformOwnerApi } from "../../../lib/clerk-access";
import { isClerkConfigured } from "../../../lib/clerk-config";
import { listPhoneAssignments, phoneAssignmentStorageConfigured, savePhoneAssignment } from "../../../lib/phone-assignments";
import { normalizePhone } from "../../../lib/phone-format";
import { attachTelnyxNumber, ensureTelnyxSetup, findTelnyxNumber, listTelnyxNumbers, requireTelnyxSetup, telnyxBalance, telnyxConfigured, telnyxNumberProblems, telnyxSetup, telnyxSetupComplete, telnyxWebhookUrl } from "../../../lib/telnyx";

export const runtime="nodejs";

type ClerkWorkspace={id:string;email:string;name:string;createdAt:number};

async function requirePlatformOwner(){
  if(!await isPacificaPlatformOwnerApi())return null;
  return isClerkConfigured()?await getPacificaAccess():{allowed:true,role:"owner" as const,email:"local",userId:"local"};
}

async function clerkWorkspaces():Promise<ClerkWorkspace[]>{
  if(!isClerkConfigured())return [{id:"local",email:"local",name:"Local Pacifica workspace",createdAt:Date.now()}];
  const client=await clerkClient();
  const result=await client.users.getUserList({limit:100,orderBy:"-created_at"});
  return result.data.filter(user=>!String(user.privateMetadata.pacificaWorkspaceId||"").trim()).map(user=>{
    const email=(user.primaryEmailAddress?.emailAddress||user.emailAddresses[0]?.emailAddress||"").toLowerCase();
    const name=[user.firstName,user.lastName].filter(Boolean).join(" ")||email||"Unnamed account";
    return {id:user.id,email,name,createdAt:user.createdAt};
  }).filter(workspace=>workspace.email);
}

async function verifiedWorkspace(workspaceId:string){
  const workspace=(await clerkWorkspaces()).find(item=>item.id===workspaceId);
  if(!workspace)throw new Error("That Clerk workspace no longer exists.");
  return workspace;
}

async function telnyxStatus(){
  if(!telnyxConfigured())return {configured:false,healthy:false,status:"Add TELNYX_API_KEY in Cloudflare to connect",numbers:[] as Array<{id:string;phoneNumber:string;problems:string[]}>};
  try{
    const [setup,balance,numbers]=await Promise.all([telnyxSetup(),telnyxBalance(),listTelnyxNumbers()]);
    const complete=telnyxSetupComplete(setup);
    const rows=numbers.map(number=>({id:number.id,phoneNumber:normalizePhone(number.phone_number),problems:complete?telnyxNumberProblems(number,setup):["Pacifica's Telnyx setup hasn't been run yet"]}));
    return {configured:true,healthy:complete&&rows.every(row=>!row.problems.length),status:`${complete?"Set up":"Setup needed"} · balance $${balance.balance||"?"}`,numbers:rows};
  }catch(error){return {configured:true,healthy:false,status:error instanceof Error?error.message:"Telnyx couldn't be reached",numbers:[]}}
}

export async function GET(){
  if(!await requirePlatformOwner())return Response.json({error:"Platform-owner access required."},{status:403});
  try{
    const [workspaces,assignments,telnyx]=await Promise.all([clerkWorkspaces(),listPhoneAssignments(),telnyxStatus()]);
    return Response.json({configured:telnyx.configured,storageConfigured:phoneAssignmentStorageConfigured(),providerStatus:{telnyx},workspaces,assignments},{headers:{"Cache-Control":"no-store"}});
  }catch(error){console.error("[admin/phone-numbers] load failed",error instanceof Error?error.message:"unknown");return Response.json({error:error instanceof Error?error.message:"Unable to load Phone Number Center"},{status:500})}
}

export async function POST(request:Request){
  const owner=await requirePlatformOwner();
  if(!owner)return Response.json({error:"Platform-owner access required."},{status:403});
  try{
    const body=await request.json() as {action?:string;phoneNumber?:string;phoneSid?:string;workspaceId?:string;confirmed?:boolean};
    if(body.action==="telnyx-setup"){
      const setup=await ensureTelnyxSetup();
      return Response.json({ok:true,message:`Telnyx is set up for Pacifica: calls go to ${(await telnyxWebhookUrl("voice")).split("?")[0]} and texts to ${(await telnyxWebhookUrl("messages")).split("?")[0]}.`,setup:{messagingProfileId:setup.messagingProfileId,texmlAppId:setup.texmlAppId,outboundVoiceProfileId:setup.outboundVoiceProfileId}});
    }
    if(body.action==="telnyx-attach"){
      const workspace=await verifiedWorkspace(String(body.workspaceId||""));
      const number=await findTelnyxNumber(String(body.phoneNumber||""));
      if(!number)return Response.json({error:"That number isn't in this Telnyx account."},{status:400});
      const setup=await requireTelnyxSetup();
      await attachTelnyxNumber(number,setup);
      const assignment=await savePhoneAssignment({provider:"telnyx",workspaceId:workspace.id,workspaceEmail:workspace.email,workspaceName:workspace.name,phoneNumber:normalizePhone(number.phone_number),phoneSid:number.id,smsStatus:"registration-required",assignedAt:new Date().toISOString(),assignedBy:owner.email});
      return Response.json({ok:true,assignment,message:`${assignment.phoneNumber} now rings ${workspace.name} in Pacifica and its texts come into Pacifica.`});
    }
    if(body.action==="sms-status"){
      if(body.confirmed!==true)return Response.json({error:"Confirm that Telnyx shows this number on an approved 10DLC campaign first."},{status:400});
      const assignment=(await listPhoneAssignments()).find(item=>item.phoneSid===body.phoneSid);
      if(!assignment)return Response.json({error:"Connect this number to a workspace first."},{status:400});
      const saved=await savePhoneAssignment({...assignment,smsStatus:"registered",assignedAt:new Date().toISOString(),assignedBy:owner.email});
      return Response.json({ok:true,assignment:saved,message:`Texting marked approved for ${saved.phoneNumber}. Texts from this number can go out now.`});
    }
    return Response.json({error:"Unknown Phone Number Center action."},{status:400});
  }catch(error){console.error("[admin/phone-numbers] action failed",error instanceof Error?error.message:"unknown");return Response.json({error:error instanceof Error?error.message:"Phone Number Center request failed"},{status:500})}
}
