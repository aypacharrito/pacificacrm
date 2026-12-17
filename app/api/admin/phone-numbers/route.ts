import { getPacificaAccess, isPacificaPlatformOwnerApi } from "../../../lib/clerk-access";
import { isClerkConfigured } from "../../../lib/clerk-config";
import { listPhoneAssignments, savePhoneAssignment } from "../../../lib/phone-assignments";
import { normalizePhone } from "../../../lib/phone-format";
import { syncTextingStatus } from "../../../lib/texting-sync";
import { assignTelnyxCampaign, attachTelnyxNumber, telnyxTextingStatus, listTelnyxNumbers, telnyxConfigured, telnyxNumberProblems, telnyxSetup, telnyxSetupComplete } from "../../../lib/telnyx";

export const runtime="nodejs";

async function requirePlatformOwner(){
  if(!await isPacificaPlatformOwnerApi())return null;
  return isClerkConfigured()?await getPacificaAccess():{allowed:true,role:"owner" as const,email:"local",userId:"local"};
}

/**
 * Every Pacifica number in Telnyx and the workspace it belongs to. A number that belongs to a workspace but has
 * drifted in Telnyx (calls forwarded elsewhere, no messaging profile) is pointed back at Pacifica here, so nobody
 * has to press a button for it.
 */
async function telnyxNumbers(assigned:Set<string>){
  if(!telnyxConfigured())return [] as Array<{id:string;phoneNumber:string;problems:string[]}>;
  const [setup,numbers]=await Promise.all([telnyxSetup(),listTelnyxNumbers()]);
  const complete=telnyxSetupComplete(setup);
  return Promise.all(numbers.map(async number=>{
    const phoneNumber=normalizePhone(number.phone_number);
    let problems=complete?telnyxNumberProblems(number,setup):[];
    if(complete&&problems.length&&assigned.has(phoneNumber)){
      try{problems=telnyxNumberProblems(await attachTelnyxNumber(number,setup),setup)}
      catch(error){console.error("[admin/phone-numbers] auto-fix failed",{numberLast4:phoneNumber.slice(-4),error:error instanceof Error?error.message:"unknown"})}
    }
    return {id:number.id,phoneNumber,problems};
  }));
}

export async function GET(){
  if(!await requirePlatformOwner())return Response.json({error:"Platform-owner access required."},{status:403});
  try{
    const synced=await Promise.all((await listPhoneAssignments()).map(item=>syncTextingStatus(item)));
    const assignments=synced.map(item=>({...item.assignment!,textingDetail:item.texting&&!item.texting.ready?item.texting.detail:"",canJoinCampaign:Boolean(item.texting?.state==="unassigned"&&item.texting.approvedCampaignId)}));
    const numbers=await telnyxNumbers(new Set(assignments.map(item=>item.phoneNumber))).catch(()=>[]);
    return Response.json({assignments,numbers},{headers:{"Cache-Control":"no-store"}});
  }catch(error){console.error("[admin/phone-numbers] load failed",error instanceof Error?error.message:"unknown");return Response.json({error:error instanceof Error?error.message:"Unable to load numbers"},{status:500})}
}

export async function POST(request:Request){
  const owner=await requirePlatformOwner();
  if(!owner)return Response.json({error:"Platform-owner access required."},{status:403});
  try{
    const body=await request.json() as {action?:string;phoneSid?:string;confirmed?:boolean};
    if(body.action==="sms-status"){
      if(body.confirmed!==true)return Response.json({error:"Confirm that Telnyx shows this number on an approved 10DLC campaign first."},{status:400});
      const assignment=(await listPhoneAssignments()).find(item=>item.phoneSid===body.phoneSid);
      if(!assignment)return Response.json({error:"That number isn't in a workspace."},{status:400});
      const saved=await savePhoneAssignment({...assignment,smsStatus:"registered",assignedAt:new Date().toISOString(),assignedBy:owner.email});
      return Response.json({ok:true,assignment:saved,message:`Texting marked approved for ${saved.phoneNumber}. Texts from this number can go out now.`});
    }
    if(body.action==="join-campaign"){
      if(body.confirmed!==true)return Response.json({error:"Confirm adding this number to the approved texting campaign first."},{status:400});
      const assignment=(await listPhoneAssignments()).find(item=>item.phoneSid===body.phoneSid);
      if(!assignment)return Response.json({error:"That number isn't in a workspace."},{status:400});
      const texting=await telnyxTextingStatus(assignment.phoneNumber);
      if(texting.state!=="unassigned"||!texting.approvedCampaignId)return Response.json({error:texting.ready?"This number can already text.":texting.detail},{status:409});
      await assignTelnyxCampaign(assignment.phoneNumber,texting.approvedCampaignId);
      return Response.json({ok:true,message:`Adding ${assignment.phoneNumber} to the approved texting campaign. Texting turns on by itself once carriers finish, usually within minutes.`});
    }
    return Response.json({error:"Unknown action."},{status:400});
  }catch(error){console.error("[admin/phone-numbers] action failed",error instanceof Error?error.message:"unknown");return Response.json({error:error instanceof Error?error.message:"Request failed"},{status:500})}
}
