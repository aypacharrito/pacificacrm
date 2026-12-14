import { normalizePhone } from "./phone-format";

/** One Telnyx number per workspace. Assignments live in Upstash Redis. */
export type PhoneAssignment={
  provider:"telnyx";
  workspaceId:string;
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
    return {provider:"telnyx",workspaceId:item.workspaceId,phoneNumber,workspaceEmail:item.workspaceEmail||"",workspaceName:item.workspaceName||item.workspaceEmail||"Pacifica workspace",phoneSid:item.phoneSid||"",smsStatus:item.smsStatus||"registration-required",assignedAt:item.assignedAt||"",assignedBy:item.assignedBy||""};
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

export async function phoneAssignmentForNumber(phoneNumber:string){
  return parsed(await redis(["GET",numberKey(phoneNumber)]));
}

export async function listPhoneAssignments(){
  const workspaceIds=await redis(["SMEMBERS",assignmentSet]);
  if(!Array.isArray(workspaceIds))return [];
  const assignments:PhoneAssignment[]=[];
  for(const workspaceId of workspaceIds.slice(0,500)){
    const assignment=parsed(await redis(["GET",workspaceKey(String(workspaceId))]));
    if(assignment)assignments.push(assignment);
  }
  return assignments.sort((left,right)=>right.assignedAt.localeCompare(left.assignedAt));
}

export async function savePhoneAssignment(assignment:PhoneAssignment){
  if(!phoneAssignmentStorageConfigured())throw new Error("Set the Upstash Redis variables (KV_REST_API_URL and KV_REST_API_TOKEN) in Cloudflare before assigning phone numbers.");
  const normalized:PhoneAssignment={...assignment,provider:"telnyx",phoneNumber:normalizePhone(assignment.phoneNumber)};
  const existingWorkspace=parsed(await redis(["GET",workspaceKey(normalized.workspaceId)]));
  const existingNumber=parsed(await redis(["GET",numberKey(normalized.phoneNumber)]));
  if(existingWorkspace&&existingWorkspace.phoneNumber!==normalized.phoneNumber)await redis(["DEL",numberKey(existingWorkspace.phoneNumber)]);
  if(existingNumber&&existingNumber.workspaceId!==normalized.workspaceId){
    await redis(["DEL",workspaceKey(existingNumber.workspaceId)]);
    await redis(["SREM",assignmentSet,existingNumber.workspaceId]);
  }
  const serialized=JSON.stringify(normalized);
  await redis(["SET",workspaceKey(normalized.workspaceId),serialized]);
  await redis(["SET",numberKey(normalized.phoneNumber),serialized]);
  await redis(["SADD",assignmentSet,normalized.workspaceId]);
  return normalized;
}

/** Frees a workspace's number in Pacifica (the number stays in the Telnyx account). */
export async function removePhoneAssignment(workspaceId:string){
  const existing=parsed(await redis(["GET",workspaceKey(workspaceId)]));
  await redis(["DEL",workspaceKey(workspaceId)]);
  if(existing)await redis(["DEL",numberKey(existing.phoneNumber)]);
  await redis(["SREM",assignmentSet,workspaceId]);
  return existing;
}
