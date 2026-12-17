import {getPacificaAccess} from "../../../lib/clerk-access";
import {isClerkConfigured} from "../../../lib/clerk-config";
import {isHostedRuntime} from "../../../lib/hosted-runtime";
import {phoneAssignmentForMember,phoneAssignmentForWorkspace,teammateId} from "../../../lib/phone-assignments";
import {normalizePhone} from "../../../lib/phone-format";
import {MAX_MONTHLY_USD,MAX_UPFRONT_USD,NumberAlreadyAssigned,NumberBusy,buyNumberForWorkspace,ordinaryLocalNumber,provisionWorkspaceNumber,provisioningAvailable} from "../../../lib/phone-provisioning";
import {syncTextingStatus} from "../../../lib/texting-sync";
import {TelnyxError,cleanAreaCode,quoteTelnyxNumber,searchTelnyxNumbers} from "../../../lib/telnyx";

export const runtime="nodejs";

async function workspaceOwner(){
  const access=isClerkConfigured()?await getPacificaAccess():{allowed:!isHostedRuntime(),role:"owner" as const,userId:"local",email:"local"};
  if(!access.allowed||!access.userId)return null;
  return access;
}

const money=(value:string)=>{const amount=Number(value);return Number.isFinite(amount)?amount:NaN};

export async function GET(){
  const access=await workspaceOwner();
  if(!access)return Response.json({error:"An active Pacifica subscription is required."},{status:403});
  const {assignment,texting}=await syncTextingStatus(await phoneAssignmentForMember(access.userId,teammateId(access)).catch(()=>null));
  const canManage=access.role==="owner";
  const available=provisioningAvailable();
  return Response.json({
    phoneNumber:assignment?.phoneNumber||"",
    provider:assignment?.provider||"",
    smsStatus:assignment?.smsStatus||"",
    textingDetail:texting&&!texting.ready?texting.detail:"",
    canBuy:available&&canManage&&!assignment,
    canManage,
    available,
    reason:!available?"Buying numbers isn't turned on for Pacifica yet.":!canManage?"Only the workspace owner can get a number.":assignment?"This workspace already has a number.":"",
  },{headers:{"Cache-Control":"no-store"}});
}

export async function POST(request:Request){
  const access=await workspaceOwner();
  if(!access)return Response.json({error:"An active Pacifica subscription is required."},{status:403});
  if(access.role!=="owner")return Response.json({error:"Only the workspace owner can get a number."},{status:403});
  if(!provisioningAvailable())return Response.json({error:"Buying numbers isn't turned on for Pacifica yet."},{status:503});
  let body:{action?:string;areaCode?:string;city?:string;state?:string;phoneNumber?:string;monthlyCost?:string;upfrontCost?:string;confirmed?:boolean};
  try{body=await request.json()}catch{return Response.json({error:"Unreadable request."},{status:400})}
  try{
    if(body.action==="auto"){
      // Every workspace gets a number without having to pick one, near the owner when we can tell where they are.
      const {assignment,created}=await provisionWorkspaceNumber({workspaceId:access.userId,email:access.email},{areaCode:body.areaCode,city:request.headers.get("cf-ipcity")||"",state:request.headers.get("cf-region-code")||""},`auto:${access.email}`);
      return Response.json({ok:true,created,phoneNumber:assignment.phoneNumber},{headers:{"Cache-Control":"no-store"}});
    }
    if(body.action==="search"){
      const areaCode=cleanAreaCode(body.areaCode||"");
      const city=String(body.city||"").trim();
      if(!areaCode&&!city)return Response.json({error:"Enter a 3-digit area code or a city."},{status:400});
      const numbers=(await searchTelnyxNumbers({areaCode,city,state:body.state,limit:12}))
        .filter(ordinaryLocalNumber);
      return Response.json({numbers},{headers:{"Cache-Control":"no-store"}});
    }
    if(body.action==="buy"){
      if(body.confirmed!==true)return Response.json({error:"Confirm the monthly charge before buying."},{status:400});
      const phoneNumber=normalizePhone(String(body.phoneNumber||""));
      if(!/^\+1[2-9]\d{9}$/.test(phoneNumber))return Response.json({error:"Choose one of the numbers from the list."},{status:400});
      const existing=await phoneAssignmentForWorkspace(access.userId,access.email);
      if(existing)return Response.json({error:`This workspace already has ${existing.phoneNumber}.`},{status:409});
      const quote=await quoteTelnyxNumber(phoneNumber);
      if(!quote)return Response.json({error:"That number was just taken. Search again and pick another."},{status:409});
      const monthly=money(quote.monthlyCost),upfront=money(quote.upfrontCost);
      if(!(monthly<=MAX_MONTHLY_USD)||upfront>MAX_UPFRONT_USD)return Response.json({error:"That number costs more than a regular local number. Pick another."},{status:409});
      // The price the owner confirmed must be the price Telnyx charges now.
      if(money(String(body.monthlyCost))!==monthly||(Number.isFinite(upfront)&&money(String(body.upfrontCost||"0"))!==upfront))return Response.json({error:`The price changed to $${quote.monthlyCost}/month. Review it and confirm again.`,quote},{status:409});
      const {assignment,order}=await buyNumberForWorkspace({workspaceId:access.userId,email:access.email},phoneNumber,`self-serve:${access.email}`);
      return Response.json({ok:true,phoneNumber:assignment.phoneNumber,pending:order.status!=="success",requirementsMet:order.requirementsMet,message:order.status==="success"?`${assignment.phoneNumber} is yours. Calls work now. Texting to cell phones starts once your business texting registration is approved.`:`${assignment.phoneNumber} is reserved for you. Telnyx is finishing the order, which usually takes a minute or two.`});
    }
    return Response.json({error:"Unknown action."},{status:400});
  }catch(error){
    if(error instanceof NumberAlreadyAssigned||error instanceof NumberBusy)return Response.json({error:error.message},{status:409});
    if((error as {purchased?:boolean}).purchased)return Response.json({error:(error as Error).message,purchased:true},{status:500});
    console.error("[phone/numbers] failed",error instanceof Error?error.message:"unknown");
    const message=error instanceof TelnyxError?error.message:"Something went wrong. Nothing was bought. Try again.";
    return Response.json({error:message},{status:error instanceof TelnyxError&&error.status===409?409:error instanceof TelnyxError&&error.status>=400&&error.status<500?400:500});
  }
}
