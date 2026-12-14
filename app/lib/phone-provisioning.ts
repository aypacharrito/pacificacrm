import {lineId,phoneAssignmentForLine,phoneAssignmentStorageConfigured,savePhoneAssignment,takeSpareNumber,telephonyLock,telephonyUnlock,type PhoneAssignment} from "./phone-assignments";
import {normalizePhone} from "./phone-format";
import {TelnyxError,cleanAreaCode,orderTelnyxNumber,requireTelnyxSetup,searchTelnyxNumbers,telnyxConfigured,type TelnyxAvailableNumber} from "./telnyx";

/** Above this, a number isn't an ordinary local line; Pacifica never buys it on its own. */
export const MAX_MONTHLY_USD=3;
export const MAX_UPFRONT_USD=5;

/** Used when nothing about the customer points to a nearby area code. Override with PACIFICA_DEFAULT_AREA_CODES. */
const FALLBACK_AREA_CODES=["747","818","213"];

const money=(value:string)=>{const amount=Number(value);return Number.isFinite(amount)?amount:NaN};

export function ordinaryLocalNumber(item:Pick<TelnyxAvailableNumber,"monthlyCost"|"upfrontCost"|"sms"|"voice">){
  return item.sms&&item.voice&&money(item.monthlyCost)<=MAX_MONTHLY_USD&&!(money(item.upfrontCost)>MAX_UPFRONT_USD);
}

export function provisioningAvailable(){return telnyxConfigured()&&phoneAssignmentStorageConfigured()}

/** A phone line: the workspace owner's (no memberId) or one teammate's. email/name describe whoever the line rings. */
export type Workspace={workspaceId:string;email:string;name?:string;memberId?:string};
export type LocationHint={areaCode?:string;phone?:string;city?:string;state?:string};

export class NumberAlreadyAssigned extends Error{constructor(readonly assignment:PhoneAssignment){super(`This workspace already has ${assignment.phoneNumber}.`);this.name="NumberAlreadyAssigned"}}
export class NumberBusy extends Error{constructor(){super("A number is already being set up for this workspace. Give it a minute.");this.name="NumberBusy"}}

/**
 * Orders one number from Telnyx and saves it to the workspace in the same step, so a number Pacifica buys
 * is never left unassigned. Telnyx's calling and texting setup is created on the first purchase.
 */
export async function buyNumberForWorkspace(workspace:Workspace,phoneNumber:string,assignedBy:string){
  const existing=await phoneAssignmentForLine(workspace.workspaceId,workspace.memberId);
  if(existing)throw new NumberAlreadyAssigned(existing);
  const lock=`buy-number:${lineId(workspace.workspaceId,workspace.memberId)}`;
  if(!await telephonyLock(lock,120))throw new NumberBusy();
  try{
    const setup=await requireTelnyxSetup();
    const order=await orderTelnyxNumber(phoneNumber,workspace.workspaceId,setup);
    if(order.status==="failure"||order.numberStatus==="failure")throw new TelnyxError("Telnyx couldn't sell that number. You weren't charged for it. Pick another.",409);
    try{
      const assignment=await savePhoneAssignment({provider:"telnyx",workspaceId:workspace.workspaceId,memberId:workspace.memberId,workspaceEmail:workspace.email,workspaceName:workspace.name||workspace.email,phoneNumber:order.phoneNumber,phoneSid:order.id,smsStatus:"registration-required",assignedAt:new Date().toISOString(),assignedBy});
      console.info("[phone] number bought",{workspaceIdLast6:workspace.workspaceId.slice(-6),numberLast4:order.phoneNumber.slice(-4),status:order.status,by:assignedBy.split(":")[0]});
      return {assignment,order};
    }catch(error){
      console.error("[phone] bought but not saved",{orderId:order.id,error:error instanceof Error?error.message:"unknown"});
      throw Object.assign(new Error(`${order.phoneNumber} was bought, but Pacifica couldn't link it to your workspace. Contact Pacifica support and mention order ${order.id}.`),{purchased:true});
    }
  }finally{await telephonyUnlock(lock).catch(()=>undefined)}
}

function areaCodesFor(hint:LocationHint){
  const fromPhone=(value?:string)=>{const phone=normalizePhone(String(value||""));return /^\+1[2-9]\d{9}$/.test(phone)?phone.slice(2,5):""};
  const defaults=String(process.env.PACIFICA_DEFAULT_AREA_CODES||"").split(/[\s,]+/).map(cleanAreaCode).filter(Boolean);
  return [...new Set([cleanAreaCode(hint.areaCode||""),fromPhone(hint.phone)].filter(Boolean))].concat(defaults.length?defaults:FALLBACK_AREA_CODES);
}

/** Candidate numbers near the customer: their own area code first, then their city, then Pacifica's defaults. */
async function candidates(hint:LocationHint){
  const searches:Array<{areaCode?:string;city?:string;state?:string}>=[];
  const codes=areaCodesFor(hint);
  const hinted=codes.filter(code=>code===cleanAreaCode(hint.areaCode||"")||code===cleanAreaCode(normalizePhone(String(hint.phone||"")).slice(2,5)));
  for(const areaCode of hinted)searches.push({areaCode});
  const city=String(hint.city||"").trim(),state=String(hint.state||"").trim();
  if(city)searches.push({city,state});
  for(const areaCode of codes)if(!hinted.includes(areaCode))searches.push({areaCode});
  for(const search of searches){
    const found=(await searchTelnyxNumbers({...search,limit:10}).catch(()=>[])).filter(ordinaryLocalNumber);
    if(found.length)return found;
  }
  return [];
}

/**
 * Gives a line its number with no choices to make: when someone subscribes, when the owner opens Pacifica without one,
 * and when the owner adds a teammate (within the plan's seats).
 * Returns the existing assignment when the workspace already has a number.
 */
export async function provisionWorkspaceNumber(workspace:Workspace,hint:LocationHint={},assignedBy="auto"){
  const existing=await phoneAssignmentForLine(workspace.workspaceId,workspace.memberId);
  if(existing)return {assignment:existing,created:false};
  // A number a former teammate left behind is reused before anything new is bought.
  const spare=await takeSpareNumber(workspace.workspaceId);
  if(spare){
    const assignment=await savePhoneAssignment({provider:"telnyx",workspaceId:workspace.workspaceId,memberId:workspace.memberId,workspaceEmail:workspace.email,workspaceName:workspace.name||workspace.email,phoneNumber:spare.phoneNumber,phoneSid:spare.phoneSid,smsStatus:spare.smsStatus,assignedAt:new Date().toISOString(),assignedBy:`${assignedBy}:spare`});
    return {assignment,created:false};
  }
  const found=await candidates(hint);
  if(!found.length)throw new TelnyxError("No local numbers are available right now. Try again in a few minutes.",503);
  let lastError:unknown=null;
  for(const number of found.slice(0,3)){
    try{
      const {assignment}=await buyNumberForWorkspace(workspace,number.phoneNumber,assignedBy);
      return {assignment,created:true};
    }catch(error){
      if(error instanceof NumberAlreadyAssigned)return {assignment:error.assignment,created:false};
      if(error instanceof NumberBusy||(error as {purchased?:boolean}).purchased)throw error;
      lastError=error; // That number was just taken: try the next one.
    }
  }
  throw lastError instanceof Error?lastError:new TelnyxError("Telnyx couldn't sell a number right now. Try again in a few minutes.",503);
}
