/**
 * Telnyx adapter: number search and ordering, account setup (messaging profile,
 * TeXML app for incoming calls, outbound voice profile), browser-calling logins,
 * texting and webhook signatures. Server-only; the API key never leaves Cloudflare.
 */
import {normalizeTwilioPhone} from "./twilio-workspaces";
import {telephonyGet,telephonySet,telephonyLock} from "./phone-assignments";

const API="https://api.telnyx.com/v2";
const setupKey="telnyx:setup";
const loginKey=(workspaceId:string)=>`telnyx:login:${workspaceId.replace(/[^a-zA-Z0-9_-]/g,"_").slice(0,160)}`;

export type TelnyxSetup={messagingProfileId:string;texmlAppId:string;outboundVoiceProfileId:string;updatedAt:string};
export type TelnyxLogin={workspaceId:string;phoneNumber:string;connectionId:string;credentialId:string;sipUsername:string};
export type TelnyxAvailableNumber={phoneNumber:string;locality:string;region:string;monthlyCost:string;upfrontCost:string;currency:string;sms:boolean;voice:boolean};
export type TelnyxOwnedNumber={id:string;phone_number:string;status?:string;connection_id?:string|null;connection_name?:string|null;messaging_profile_id?:string|null;messaging_profile_name?:string|null};
type TelnyxErrorBody={errors?:Array<{code?:string;title?:string;detail?:string}>};

export class TelnyxError extends Error{
  constructor(message:string,readonly status=0,readonly code=""){super(message);this.name="TelnyxError"}
}

export function telnyxConfigured(){return Boolean((process.env.TELNYX_API_KEY||"").trim())}

export function telnyxBaseUrl(){
  return (process.env.TELNYX_WEBHOOK_BASE_URL||process.env.TWILIO_WEBHOOK_BASE_URL||"https://pacificacrm.com").trim().replace(/\/$/,"");
}

function apiKey(){
  const key=(process.env.TELNYX_API_KEY||"").trim();
  if(!key)throw new TelnyxError("Telnyx isn't connected yet. Add TELNYX_API_KEY in Cloudflare.");
  return key;
}

export function telnyxErrorMessage(body:unknown,fallback:string){
  const first=(body as TelnyxErrorBody|null)?.errors?.[0];
  const text=first?.detail||first?.title||fallback;
  return first?.code?`${text} (Telnyx ${first.code})`:text;
}

export async function telnyxRequest<T>(path:string,init:{method?:string;body?:unknown;signal?:AbortSignal}={}):Promise<T>{
  const response=await fetch(`${API}${path}`,{
    method:init.method||"GET",
    headers:{Authorization:`Bearer ${apiKey()}`,Accept:"application/json",...(init.body!==undefined?{"Content-Type":"application/json"}:{})},
    body:init.body!==undefined?JSON.stringify(init.body):undefined,
    signal:init.signal||AbortSignal.timeout(15_000),
    cache:"no-store",
  });
  const text=await response.text();
  let data:unknown=text;
  try{data=text?JSON.parse(text):{}}catch{/* plain-text bodies (login tokens) stay strings */}
  if(!response.ok){
    const code=(data as TelnyxErrorBody)?.errors?.[0]?.code||"";
    console.error("[telnyx/api] request rejected",{path:path.split("?")[0].replace(/[0-9a-f-]{20,}/gi,":id"),status:response.status,code});
    throw new TelnyxError(telnyxErrorMessage(data,`Telnyx rejected the request (${response.status})`),response.status,code);
  }
  return data as T;
}

/** Webhook URLs carry a secret derived from the API key, so requests can be trusted even if Telnyx doesn't sign them. */
export async function telnyxUrlSecret(purpose:string){
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(apiKey()),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const signature=new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(`pacifica-telnyx:${purpose}`)));
  return Array.from(signature.slice(0,16),byte=>byte.toString(16).padStart(2,"0")).join("");
}

export async function telnyxWebhookUrl(kind:"voice"|"messages"){
  return `${telnyxBaseUrl()}/api/telnyx/${kind}?k=${await telnyxUrlSecret(kind)}`;
}

function base64Bytes(value:string){
  const binary=atob(value.trim());
  return Uint8Array.from(binary,character=>character.charCodeAt(0));
}

/** Telnyx signs `${timestamp}|${raw body}` with Ed25519; the portal's public key is base64. */
export async function verifyTelnyxSignature(rawBody:string,headers:Headers,publicKey=(process.env.TELNYX_PUBLIC_KEY||""),now=Date.now()){
  const signature=headers.get("telnyx-signature-ed25519")||"";
  const timestamp=headers.get("telnyx-timestamp")||"";
  if(!publicKey.trim()||!signature||!/^\d{9,11}$/.test(timestamp))return false;
  if(Math.abs(now/1000-Number(timestamp))>300)return false;
  try{
    const key=await crypto.subtle.importKey("raw",base64Bytes(publicKey),{name:"Ed25519"},false,["verify"]);
    return await crypto.subtle.verify("Ed25519",key,base64Bytes(signature),new TextEncoder().encode(`${timestamp}|${rawBody}`));
  }catch{return false}
}

/** A webhook is accepted when its Ed25519 signature checks out, or when it carries the URL secret Pacifica set. */
export async function trustedTelnyxWebhook(request:Request,rawBody:string,kind:"voice"|"messages"){
  if(await verifyTelnyxSignature(rawBody,request.headers))return true;
  const given=new URL(request.url).searchParams.get("k")||"";
  if(!given||!telnyxConfigured())return false;
  const expected=await telnyxUrlSecret(kind);
  if(given.length!==expected.length)return false;
  let difference=0;for(let index=0;index<given.length;index+=1)difference|=given.charCodeAt(index)^expected.charCodeAt(index);
  return difference===0;
}

function storedSetup(value:unknown):Partial<TelnyxSetup>{
  if(typeof value!=="string")return {};
  try{return JSON.parse(value) as Partial<TelnyxSetup>}catch{return {}}
}

/** IDs from Cloudflare variables win over the ones Pacifica created and saved. */
export async function telnyxSetup():Promise<TelnyxSetup>{
  const saved=storedSetup(await telephonyGet(setupKey));
  return {
    messagingProfileId:(process.env.TELNYX_MESSAGING_PROFILE_ID||"").trim()||saved.messagingProfileId||"",
    texmlAppId:(process.env.TELNYX_TEXML_APP_ID||"").trim()||saved.texmlAppId||"",
    outboundVoiceProfileId:(process.env.TELNYX_OUTBOUND_VOICE_PROFILE_ID||"").trim()||saved.outboundVoiceProfileId||"",
    updatedAt:saved.updatedAt||"",
  };
}

export function telnyxSetupComplete(setup:TelnyxSetup){return Boolean(setup.messagingProfileId&&setup.texmlAppId&&setup.outboundVoiceProfileId)}

/**
 * Creates whatever is missing: an outbound voice profile (US/Canada), a TeXML
 * app that sends incoming calls to Pacifica, and a messaging profile whose
 * webhook is Pacifica's. Existing objects are re-pointed at Pacifica's URLs.
 * Free in Telnyx; nothing here buys anything.
 */
export async function ensureTelnyxSetup(){
  const setup=await telnyxSetup();
  const voiceUrl=await telnyxWebhookUrl("voice");
  const messagesUrl=await telnyxWebhookUrl("messages");
  if(!setup.outboundVoiceProfileId){
    const created=await telnyxRequest<{data:{id:string}}>("/outbound_voice_profiles",{method:"POST",body:{name:"Pacifica outbound",traffic_type:"conversational",service_plan:"global",whitelisted_destinations:["US","CA"]}});
    setup.outboundVoiceProfileId=created.data.id;
  }
  if(!setup.texmlAppId){
    const created=await telnyxRequest<{data:{id:string}}>("/texml_applications",{method:"POST",body:{friendly_name:"Pacifica calls",voice_url:voiceUrl,voice_method:"post",outbound:{outbound_voice_profile_id:setup.outboundVoiceProfileId}}});
    setup.texmlAppId=created.data.id;
  }else await telnyxRequest(`/texml_applications/${encodeURIComponent(setup.texmlAppId)}`,{method:"PATCH",body:{friendly_name:"Pacifica calls",voice_url:voiceUrl,voice_method:"post",outbound:{outbound_voice_profile_id:setup.outboundVoiceProfileId}}});
  if(!setup.messagingProfileId){
    const created=await telnyxRequest<{data:{id:string}}>("/messaging_profiles",{method:"POST",body:{name:"Pacifica",enabled:true,webhook_url:messagesUrl,webhook_api_version:"2",whitelisted_destinations:["US","CA"]}});
    setup.messagingProfileId=created.data.id;
  }else await telnyxRequest(`/messaging_profiles/${encodeURIComponent(setup.messagingProfileId)}`,{method:"PATCH",body:{webhook_url:messagesUrl,webhook_api_version:"2"}});
  const saved={...setup,updatedAt:new Date().toISOString()};
  await telephonySet(setupKey,JSON.stringify(saved));
  return saved;
}

export async function requireTelnyxSetup(){
  const setup=await telnyxSetup();
  return telnyxSetupComplete(setup)?setup:ensureTelnyxSetup();
}

export async function telnyxBalance(){
  const result=await telnyxRequest<{data?:{balance?:string;available_credit?:string;currency?:string}}>("/balance");
  return {balance:result.data?.balance||"",availableCredit:result.data?.available_credit||"",currency:result.data?.currency||"USD"};
}

export function cleanAreaCode(value:string){const digits=String(value||"").replace(/\D/g,"");return /^[2-9]\d{2}$/.test(digits)?digits:""}

export async function searchTelnyxNumbers(input:{areaCode?:string;city?:string;state?:string;limit?:number}):Promise<TelnyxAvailableNumber[]>{
  const query=new URLSearchParams();
  query.set("filter[country_code]","US");
  query.set("filter[phone_number_type]","local");
  query.append("filter[features][]","sms");
  query.append("filter[features][]","voice");
  query.set("filter[limit]",String(Math.min(20,Math.max(1,input.limit||10))));
  const areaCode=cleanAreaCode(input.areaCode||"");
  if(areaCode)query.set("filter[national_destination_code]",areaCode);
  const city=String(input.city||"").trim().slice(0,60);
  const state=String(input.state||"").trim().toUpperCase().slice(0,2);
  if(city)query.set("filter[locality]",city);
  if(/^[A-Z]{2}$/.test(state))query.set("filter[administrative_area]",state);
  if(!areaCode&&!city)throw new TelnyxError("Enter an area code or a city.");
  type Result={data?:Array<{phone_number:string;region_information?:Array<{region_type?:string;region_name?:string}>;cost_information?:{monthly_cost?:string;upfront_cost?:string;currency?:string};features?:Array<{name?:string}>}>};
  const result=await telnyxRequest<Result>(`/available_phone_numbers?${query}`);
  return (result.data||[]).map(item=>{
    const region=(type:string)=>item.region_information?.find(part=>part.region_type===type)?.region_name||"";
    const features=new Set((item.features||[]).map(feature=>String(feature.name||"").toLowerCase()));
    return {phoneNumber:normalizeTwilioPhone(item.phone_number),locality:region("rate_center")||region("location"),region:region("state"),monthlyCost:item.cost_information?.monthly_cost||"",upfrontCost:item.cost_information?.upfront_cost||"",currency:item.cost_information?.currency||"USD",sms:features.has("sms"),voice:features.has("voice")};
  }).filter(item=>/^\+1\d{10}$/.test(item.phoneNumber));
}

/** Re-checks the exact number right before buying, so the price shown is the price charged. */
export async function quoteTelnyxNumber(phoneNumber:string){
  const normalized=normalizeTwilioPhone(phoneNumber);
  const matches=await searchTelnyxNumbers({areaCode:normalized.slice(2,5),limit:20}).catch(()=>[]);
  const exact=matches.find(item=>item.phoneNumber===normalized);
  if(exact)return exact;
  const query=new URLSearchParams({"filter[phone_number][starts_with]":normalized.slice(2),"filter[country_code]":"US","filter[limit]":"1"});
  type Result={data?:Array<{phone_number:string;cost_information?:{monthly_cost?:string;upfront_cost?:string;currency?:string}}>};
  const result=await telnyxRequest<Result>(`/available_phone_numbers?${query}`);
  const item=(result.data||[]).find(entry=>normalizeTwilioPhone(entry.phone_number)===normalized);
  if(!item)return null;
  return {phoneNumber:normalized,locality:"",region:"",monthlyCost:item.cost_information?.monthly_cost||"",upfrontCost:item.cost_information?.upfront_cost||"",currency:item.cost_information?.currency||"USD",sms:true,voice:true} as TelnyxAvailableNumber;
}

export type TelnyxOrder={id:string;status:string;phoneNumber:string;numberStatus:string;requirementsMet:boolean};

/** Buys one number, already pointed at Pacifica's calling app and messaging profile. */
export async function orderTelnyxNumber(phoneNumber:string,workspaceId:string,setup:TelnyxSetup):Promise<TelnyxOrder>{
  const normalized=normalizeTwilioPhone(phoneNumber);
  type Result={data:{id:string;status:string;requirements_met?:boolean;phone_numbers?:Array<{phone_number:string;status?:string;requirements_met?:boolean}>}};
  const result=await telnyxRequest<Result>("/number_orders",{method:"POST",body:{phone_numbers:[{phone_number:normalized}],connection_id:setup.texmlAppId,messaging_profile_id:setup.messagingProfileId,customer_reference:`pacifica:${workspaceId}`.slice(0,64)}});
  const line=result.data.phone_numbers?.[0];
  return {id:result.data.id,status:result.data.status,phoneNumber:normalizeTwilioPhone(line?.phone_number||normalized),numberStatus:line?.status||result.data.status,requirementsMet:result.data.requirements_met!==false};
}

export async function findTelnyxNumber(phoneNumber:string){
  const normalized=normalizeTwilioPhone(phoneNumber);
  const result=await telnyxRequest<{data?:TelnyxOwnedNumber[]}>(`/phone_numbers?${new URLSearchParams({"filter[phone_number]":normalized,"page[size]":"5"})}`);
  return (result.data||[]).find(item=>normalizeTwilioPhone(item.phone_number)===normalized)||null;
}

export async function listTelnyxNumbers(){
  const result=await telnyxRequest<{data?:TelnyxOwnedNumber[]}>(`/phone_numbers?${new URLSearchParams({"page[size]":"250"})}`);
  return result.data||[];
}

/** What a number needs before it works in Pacifica, in plain words. Empty means ready. */
export function telnyxNumberProblems(number:TelnyxOwnedNumber,setup:TelnyxSetup){
  const problems:string[]=[];
  if(number.connection_id!==setup.texmlAppId)problems.push(number.connection_id?`calls go to "${number.connection_name||"another connection"}" instead of Pacifica`:"calls aren't connected to Pacifica");
  if(number.messaging_profile_id!==setup.messagingProfileId)problems.push(number.messaging_profile_id?`texts go to "${number.messaging_profile_name||"another messaging profile"}" instead of Pacifica`:"no messaging profile, so texts can't be sent or received");
  return problems;
}

/** Points an owned number's calls at Pacifica's TeXML app and its texts at Pacifica's messaging profile. */
export async function attachTelnyxNumber(number:TelnyxOwnedNumber,setup:TelnyxSetup){
  if(number.connection_id!==setup.texmlAppId)await telnyxRequest(`/phone_numbers/${encodeURIComponent(number.id)}`,{method:"PATCH",body:{connection_id:setup.texmlAppId}});
  if(number.messaging_profile_id!==setup.messagingProfileId)await telnyxRequest(`/phone_numbers/${encodeURIComponent(number.id)}/messaging`,{method:"PATCH",body:{messaging_profile_id:setup.messagingProfileId}});
  return {...number,connection_id:setup.texmlAppId,messaging_profile_id:setup.messagingProfileId};
}

function randomText(length:number,alphabet="abcdefghijkmnpqrstuvwxyz23456789"){
  const bytes=crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes,byte=>alphabet[byte%alphabet.length]).join("");
}

function parsedLogin(value:unknown):TelnyxLogin|null{
  if(typeof value!=="string")return null;
  try{const item=JSON.parse(value) as TelnyxLogin;return item.credentialId&&item.connectionId&&item.sipUsername?item:null}catch{return null}
}

export async function telnyxLoginForWorkspace(workspaceId:string){return parsedLogin(await telephonyGet(loginKey(workspaceId)))}

/**
 * Each workspace gets its own credential connection whose caller ID is locked
 * to that workspace's number, so one agency can never call out as another.
 */
export async function ensureTelnyxLogin(workspaceId:string,phoneNumber:string,setup:TelnyxSetup){
  const normalized=normalizeTwilioPhone(phoneNumber);
  const existing=await telnyxLoginForWorkspace(workspaceId);
  const outbound={outbound_voice_profile_id:setup.outboundVoiceProfileId,ani_override:normalized,ani_override_type:"always"};
  if(existing){
    if(existing.phoneNumber!==normalized){
      await telnyxRequest(`/credential_connections/${encodeURIComponent(existing.connectionId)}`,{method:"PATCH",body:{outbound}});
      const updated={...existing,phoneNumber:normalized};
      await telephonySet(loginKey(workspaceId),JSON.stringify(updated));
      return updated;
    }
    return existing;
  }
  if(!await telephonyLock(`${loginKey(workspaceId)}:creating`,60))throw new TelnyxError("Calling is being set up. Try again in a few seconds.");
  const connection=await telnyxRequest<{data:{id:string}}>("/credential_connections",{method:"POST",body:{
    connection_name:`Pacifica ${workspaceId.slice(-12)}`,
    user_name:`pac${randomText(20)}`,
    password:randomText(32,"abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"),
    sip_uri_calling_preference:"internal",
    outbound,
  }});
  const credential=await telnyxRequest<{data:{id:string;sip_username:string}}>("/telephony_credentials",{method:"POST",body:{connection_id:connection.data.id,name:`pacifica-${workspaceId}`.slice(0,64)}});
  const login:TelnyxLogin={workspaceId,phoneNumber:normalized,connectionId:connection.data.id,credentialId:credential.data.id,sipUsername:credential.data.sip_username};
  await telephonySet(loginKey(workspaceId),JSON.stringify(login));
  return login;
}

/** Short-lived (24 h) JWT for the browser's Telnyx WebRTC client. */
export async function telnyxLoginToken(login:TelnyxLogin){
  const token=await telnyxRequest<unknown>(`/telephony_credentials/${encodeURIComponent(login.credentialId)}/token`,{method:"POST"});
  const value=typeof token==="string"?token:String((token as {data?:string;token?:string})?.data||(token as {token?:string})?.token||"");
  if(!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(value.trim()))throw new TelnyxError("Telnyx didn't return a calling login.");
  return value.trim();
}

export type TelnyxMessageResult={id:string;status:string;costCents?:number};

export async function sendTelnyxMessage(input:{from:string;to:string;text:string;mediaUrls?:string[];messagingProfileId?:string;workspaceId:string;signal?:AbortSignal}):Promise<TelnyxMessageResult>{
  const webhook=new URL(await telnyxWebhookUrl("messages"));
  webhook.searchParams.set("workspace",input.workspaceId);
  const body:Record<string,unknown>={from:input.from,to:input.to,webhook_url:webhook.toString()};
  if(input.text)body.text=input.text;
  if(input.mediaUrls?.length)body.media_urls=input.mediaUrls;
  if(input.messagingProfileId)body.messaging_profile_id=input.messagingProfileId;
  type Result={data:{id:string;to?:Array<{status?:string}>;cost?:{amount?:string}|null}};
  const result=await telnyxRequest<Result>("/messages",{method:"POST",body,signal:input.signal});
  const amount=Number(result.data.cost?.amount);
  return {id:result.data.id,status:telnyxMessageStatus(result.data.to?.[0]?.status||"queued"),...(Number.isFinite(amount)&&amount>0?{costCents:Math.ceil(amount*100)}:{})};
}

/** Telnyx delivery words, translated to the statuses Pacifica already shows for Twilio. */
export function telnyxMessageStatus(status:string){
  const value=status.toLowerCase();
  if(value==="delivery_failed"||value==="sending_failed")return "failed";
  if(value==="delivery_unconfirmed")return "sent";
  if(value==="webhook_delivered"||value==="received")return "received";
  return ["queued","sending","sent","delivered"].includes(value)?value:"queued";
}

export function xmlEscape(value:string){
  return value.replace(/[<>&'"]/g,character=>({"<":"&lt;",">":"&gt;","&":"&amp;","'":"&apos;","\"":"&quot;"})[character]||character);
}
