import { normalizePhone } from "./phone-format";

/**
 * One Telnyx number per line. The workspace owner's line is keyed by the workspace ID; each teammate with their own
 * number has a line keyed by workspace and member (see lineId). Assignments live in Upstash Redis.
 */
export type PhoneAssignment={
  provider:"telnyx";
  workspaceId:string;
  /** The teammate this number rings. Empty for the workspace owner's line. */
  memberId?:string;
  workspaceEmail:string;
  workspaceName:string;
  phoneNumber:string;
  phoneSid:string;
  smsStatus:"registration-required"|"registered"|"not-capable";
  assignedAt:string;
  assignedBy:string;
};

const version="v1";
const assignmentSet=`pacifica:${version}:telephony:workspaces`;
/** The signed-in teammate, when they aren't the workspace owner. */
export function teammateId(access:{userId?:string;accountUserId?:string}){const own=String(access.accountUserId||"");return own&&own!==access.userId?own:""}

/** The key for one phone line: the workspace itself, or one teammate in it. */
export function lineId(workspaceId:string,memberId=""){return memberId&&memberId!==workspaceId?`${workspaceId}~${memberId}`:workspaceId}
export const assignmentLine=(assignment:Pick<PhoneAssignment,"workspaceId"|"memberId">)=>lineId(assignment.workspaceId,assignment.memberId||"");
const spareKey=(workspaceId:string)=>`pacifica:${version}:telephony:spare:${workspaceId}`;
const workspaceKey=(workspaceId:string)=>`pacifica:${version}:telephony:workspace:${workspaceId}`;
const numberKey=(phoneNumber:string)=>`pacifica:${version}:telephony:number:telnyx:${normalizePhone(phoneNumber).replace(/\D/g,"")}`;

function redisConfig(){
  return {
    url:process.env.KV_REST_API_URL||process.env.UPSTASH_REDIS_REST_URL||"",
    token:process.env.KV_REST_API_TOKEN||process.env.UPSTASH_REDIS_REST_TOKEN||"",
  };
}

async function redis(command:Array<string|number>){
  const {url,token}=redisConfig();
  if(!url||!token)return null;
  const response=await fetch(url,{method:"POST",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},body:JSON.stringify(command),cache:"no-store"});
  const data=await response.json() as {result?:unknown;error?:string};
  if(!response.ok||data.error)throw new Error(data.error||"Phone assignment storage request failed");
  return data.result;
}

/** Older saved assignments for other providers are ignored, so those workspaces are asked to get a Telnyx number. */
function parsed(value:unknown):PhoneAssignment|null{
  if(typeof value!=="string")return null;
  try{
    const item=JSON.parse(value) as Partial<PhoneAssignment>&{provider?:string};
    const phoneNumber=normalizePhone(String(item.phoneNumber||""));
    if(!item.workspaceId||!phoneNumber||item.provider!=="telnyx")return null;
    return {provider:"telnyx",workspaceId:item.workspaceId,...(item.memberId?{memberId:item.memberId}:{}),phoneNumber,workspaceEmail:item.workspaceEmail||"",workspaceName:item.workspaceName||item.workspaceEmail||"Pacifica workspace",phoneSid:item.phoneSid||"",smsStatus:item.smsStatus||"registration-required",assignedAt:item.assignedAt||"",assignedBy:item.assignedBy||""};
  }catch{return null}
}

const telephonyKey=(key:string)=>`pacifica:${version}:telephony:${key}`;
/** Small key/value helpers for provider setup (Telnyx IDs, browser logins, live calls). */
export async function telephonyGet(key:string){return redis(["GET",telephonyKey(key)])}
export async function telephonySet(key:string,value:string,expiresInSeconds=0){
  if(!phoneAssignmentStorageConfigured())throw new Error("Set the Upstash Redis variables (KV_REST_API_URL and KV_REST_API_TOKEN) in Cloudflare first.");
  await redis(expiresInSeconds>0?["SET",telephonyKey(key),value,"EX",Math.ceil(expiresInSeconds)]:["SET",telephonyKey(key),value]);
}
/** True when this caller got the lock; it expires on its own. */
export async function telephonyLock(key:string,seconds:number){
  if(!phoneAssignmentStorageConfigured())return true;
  return await redis(["SET",telephonyKey(`lock:${key}`),"1","NX","EX",seconds])==="OK";
}
export async function telephonyUnlock(key:string){await redis(["DEL",telephonyKey(`lock:${key}`)])}

export function phoneAssignmentStorageConfigured(){const {url,token}=redisConfig();return Boolean(url&&token)}

// The second argument is kept so existing callers that pass the workspace email still compile.
export async function phoneAssignmentForWorkspace(workspaceId:string,_email=""){
  void _email;
  return parsed(await redis(["GET",workspaceKey(workspaceId)]));
}

/** A teammate's own number, or the workspace number when they don't have one. */
export async function phoneAssignmentForMember(workspaceId:string,memberId=""){
  const own=memberId&&memberId!==workspaceId?parsed(await redis(["GET",workspaceKey(lineId(workspaceId,memberId))])):null;
  return own||phoneAssignmentForWorkspace(workspaceId);
}

/** Only the teammate's own line (no fallback to the workspace number). */
export async function phoneAssignmentForLine(workspaceId:string,memberId=""){
  return parsed(await redis(["GET",workspaceKey(lineId(workspaceId,memberId))]));
}

export async function phoneAssignmentForNumber(phoneNumber:string){
  return parsed(await redis(["GET",numberKey(phoneNumber)]));
}

export async function listPhoneAssignments(){
  const lines=await redis(["SMEMBERS",assignmentSet]);
  if(!Array.isArray(lines))return [];
  const assignments:PhoneAssignment[]=[];
  for(const line of lines.slice(0,500)){
    const assignment=parsed(await redis(["GET",workspaceKey(String(line))]));
    if(assignment)assignments.push(assignment);
  }
  return assignments.sort((left,right)=>right.assignedAt.localeCompare(left.assignedAt));
}

export async function savePhoneAssignment(assignment:PhoneAssignment){
  if(!phoneAssignmentStorageConfigured())throw new Error("Set the Upstash Redis variables (KV_REST_API_URL and KV_REST_API_TOKEN) in Cloudflare before assigning phone numbers.");
  const {memberId,...rest}=assignment;
  const normalized:PhoneAssignment={...rest,...(memberId&&memberId!==assignment.workspaceId?{memberId}:{}),provider:"telnyx",phoneNumber:normalizePhone(assignment.phoneNumber)};
  const line=assignmentLine(normalized);
  const existingLine=parsed(await redis(["GET",workspaceKey(line)]));
  const existingNumber=parsed(await redis(["GET",numberKey(normalized.phoneNumber)]));
  if(existingLine&&existingLine.phoneNumber!==normalized.phoneNumber)await redis(["DEL",numberKey(existingLine.phoneNumber)]);
  if(existingNumber&&assignmentLine(existingNumber)!==line){
    await redis(["DEL",workspaceKey(assignmentLine(existingNumber))]);
    await redis(["SREM",assignmentSet,assignmentLine(existingNumber)]);
  }
  const serialized=JSON.stringify(normalized);
  await redis(["SET",workspaceKey(line),serialized]);
  await redis(["SET",numberKey(normalized.phoneNumber),serialized]);
  await redis(["SADD",assignmentSet,line]);
  return normalized;
}

/** Frees a line's number in Pacifica (the number stays in the Telnyx account). */
export async function removePhoneAssignment(workspaceId:string,memberId=""){
  const line=lineId(workspaceId,memberId);
  const existing=parsed(await redis(["GET",workspaceKey(line)]));
  await redis(["DEL",workspaceKey(line)]);
  if(existing)await redis(["DEL",numberKey(existing.phoneNumber)]);
  await redis(["SREM",assignmentSet,line]);
  return existing;
}

/**
 * When a teammate leaves, their number stays with the workspace as a spare, so the next teammate gets it instead of
 * Pacifica buying (and billing) another one. Nothing is released in Telnyx.
 */
export async function retireMemberLine(workspaceId:string,memberId:string){
  if(!memberId||memberId===workspaceId)return null;
  const existing=await removePhoneAssignment(workspaceId,memberId);
  if(existing)await redis(["SADD",spareKey(workspaceId),JSON.stringify({phoneNumber:existing.phoneNumber,phoneSid:existing.phoneSid,smsStatus:existing.smsStatus})]);
  return existing;
}

/** Takes one spare number of this workspace, if it has any. */
export async function takeSpareNumber(workspaceId:string){
  const value=await redis(["SPOP",spareKey(workspaceId)]);
  if(typeof value!=="string")return null;
  try{
    const item=JSON.parse(value) as {phoneNumber?:string;phoneSid?:string;smsStatus?:PhoneAssignment["smsStatus"]};
    const phoneNumber=normalizePhone(String(item.phoneNumber||""));
    return phoneNumber?{phoneNumber,phoneSid:String(item.phoneSid||""),smsStatus:item.smsStatus||"registration-required" as const}:null;
  }catch{return null}
}
