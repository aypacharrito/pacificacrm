import {getPacificaAccess} from "../../../lib/clerk-access";
import {isClerkConfigured} from "../../../lib/clerk-config";
import {isHostedRuntime} from "../../../lib/hosted-runtime";
import {phoneAssignmentForWorkspace,phoneAssignmentStorageConfigured,savePhoneAssignment,telephonyLock,telephonyUnlock} from "../../../lib/phone-assignments";
import {normalizeTwilioPhone} from "../../../lib/twilio-workspaces";
import {TelnyxError,cleanAreaCode,orderTelnyxNumber,quoteTelnyxNumber,requireTelnyxSetup,searchTelnyxNumbers,telnyxConfigured} from "../../../lib/telnyx";

export const runtime="nodejs";

/** Above this, a number isn't an ordinary local line; Pacifica won't buy it from the self-serve flow. */
const MAX_MONTHLY_USD=3;
const MAX_UPFRONT_USD=5;

async function workspaceOwner(){
  const access=isClerkConfigured()?await getPacificaAccess():{allowed:!isHostedRuntime(),role:"owner" as const,userId:"local",email:"local"};
  if(!access.allowed||!access.userId)return null;
  return access;
}

const money=(value:string)=>{const amount=Number(value);return Number.isFinite(amount)?amount:NaN};

export async function GET(){
  const access=await workspaceOwner();
  if(!access)return Response.json({error:"An active Pacifica subscription is required."},{status:403});
  const assignment=await phoneAssignmentForWorkspace(access.userId,access.email).catch(()=>null);
  const canManage=access.role==="owner";
  const available=telnyxConfigured()&&phoneAssignmentStorageConfigured();
  return Response.json({
    phoneNumber:assignment?.phoneNumber||"",
    provider:assignment?.provider||"",
    smsStatus:assignment?.smsStatus||"",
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
  if(!telnyxConfigured()||!phoneAssignmentStorageConfigured())return Response.json({error:"Buying numbers isn't turned on for Pacifica yet."},{status:503});
  let body:{action?:string;areaCode?:string;city?:string;state?:string;phoneNumber?:string;monthlyCost?:string;upfrontCost?:string;confirmed?:boolean};
  try{body=await request.json()}catch{return Response.json({error:"Unreadable request."},{status:400})}
  try{
    if(body.action==="search"){
      const areaCode=cleanAreaCode(body.areaCode||"");
      const city=String(body.city||"").trim();
      if(!areaCode&&!city)return Response.json({error:"Enter a 3-digit area code or a city."},{status:400});
      const numbers=(await searchTelnyxNumbers({areaCode,city,state:body.state,limit:12}))
        .filter(item=>item.sms&&item.voice&&money(item.monthlyCost)<=MAX_MONTHLY_USD&&!(money(item.upfrontCost)>MAX_UPFRONT_USD));
      return Response.json({numbers},{headers:{"Cache-Control":"no-store"}});
    }
    if(body.action==="buy"){
      if(body.confirmed!==true)return Response.json({error:"Confirm the monthly charge before buying."},{status:400});
      const phoneNumber=normalizeTwilioPhone(String(body.phoneNumber||""));
      if(!/^\+1[2-9]\d{9}$/.test(phoneNumber))return Response.json({error:"Choose one of the numbers from the list."},{status:400});
      const existing=await phoneAssignmentForWorkspace(access.userId,access.email);
      if(existing)return Response.json({error:`This workspace already has ${existing.phoneNumber}.`},{status:409});
      const lock=`buy-number:${access.userId}`;
      if(!await telephonyLock(lock,120))return Response.json({error:"A number is already being bought for this workspace. Give it a minute."},{status:409});
      try{
        const quote=await quoteTelnyxNumber(phoneNumber);
        if(!quote)return Response.json({error:"That number was just taken. Search again and pick another."},{status:409});
        const monthly=money(quote.monthlyCost),upfront=money(quote.upfrontCost);
        if(!(monthly<=MAX_MONTHLY_USD)||upfront>MAX_UPFRONT_USD)return Response.json({error:"That number costs more than a regular local number. Pick another."},{status:409});
        // The price the owner confirmed must be the price Telnyx charges now.
        if(money(String(body.monthlyCost))!==monthly||(Number.isFinite(upfront)&&money(String(body.upfrontCost||"0"))!==upfront))return Response.json({error:`The price changed to $${quote.monthlyCost}/month. Review it and confirm again.`,quote},{status:409});
        const setup=await requireTelnyxSetup();
        const order=await orderTelnyxNumber(phoneNumber,access.userId,setup);
        if(order.status==="failure"||order.numberStatus==="failure")return Response.json({error:"Telnyx couldn't sell that number. You weren't charged for it. Pick another."},{status:409});
        let assignment;
        try{assignment=await savePhoneAssignment({provider:"telnyx",workspaceId:access.userId,workspaceEmail:access.email,workspaceName:access.email,phoneNumber:order.phoneNumber,phoneSid:order.id,smsStatus:"registration-required",assignedAt:new Date().toISOString(),assignedBy:`self-serve:${access.email}`})}
        catch(error){
          console.error("[phone/numbers] bought but not saved",{orderId:order.id,error:error instanceof Error?error.message:"unknown"});
          return Response.json({error:`${order.phoneNumber} was bought, but Pacifica couldn't link it to your workspace. Contact Pacifica support and mention order ${order.id}.`,purchased:true},{status:500});
        }
        console.info("[phone/numbers] bought",{workspaceIdLast6:access.userId.slice(-6),numberLast4:order.phoneNumber.slice(-4),status:order.status});
        return Response.json({ok:true,phoneNumber:assignment.phoneNumber,pending:order.status!=="success",requirementsMet:order.requirementsMet,message:order.status==="success"?`${assignment.phoneNumber} is yours. Calls work now. Texting to cell phones starts once your business texting registration is approved.`:`${assignment.phoneNumber} is reserved for you. Telnyx is finishing the order, which usually takes a minute or two.`});
      }finally{await telephonyUnlock(lock).catch(()=>undefined)}
    }
    return Response.json({error:"Unknown action."},{status:400});
  }catch(error){
    console.error("[phone/numbers] failed",error instanceof Error?error.message:"unknown");
    const message=error instanceof TelnyxError?error.message:"Something went wrong. Nothing was bought. Try again.";
    return Response.json({error:message},{status:error instanceof TelnyxError&&error.status>=400&&error.status<500?400:500});
  }
}
