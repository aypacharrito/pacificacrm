/**
 * Telnyx adapter: number search and ordering, account setup (messaging profile,
 * TeXML app for incoming calls, outbound voice profile), browser-calling logins,
 * texting and webhook signatures. Server-only; the API key never leaves Cloudflare.
 */
import {normalizePhone} from "./phone-format";
import {telephonyGet,telephonySet,telephonyLock} from "./phone-assignments";

const API="https://api.telnyx.com/v2";
const setupKey="telnyx:setup";
const connectionKey=(connectionId:string)=>`telnyx:connection:${connectionId.replace(/[^a-zA-Z0-9_-]/g,"_").slice(0,80)}`;
const callKey=(callControlId:string)=>`telnyx:call:${callControlId.replace(/[^a-zA-Z0-9_:-]/g,"_").slice(0,200)}`;
const loginKey=(workspaceId:string)=>`telnyx:login:${workspaceId.replace(/[^a-zA-Z0-9_-]/g,"_").slice(0,160)}`;

export type TelnyxSetup={messagingProfileId:string;texmlAppId:string;outboundVoiceProfileId:string;updatedAt:string};
export type TelnyxLogin={workspaceId:string;phoneNumber:string;connectionId:string;credentialId:string;sipUsername:string;events?:string};
export type TelnyxAvailableNumber={phoneNumber:string;locality:string;region:string;monthlyCost:string;upfrontCost:string;currency:string;sms:boolean;voice:boolean};
export type TelnyxOwnedNumber={id:string;phone_number:string;status?:string;connection_id?:string|null;connection_name?:string|null;messaging_profile_id?:string|null;messaging_profile_name?:string|null};
type TelnyxErrorBody={errors?:Array<{code?:string;title?:string;detail?:string}>};

export class TelnyxError extends Error{
  constructor(message:string,readonly status=0,readonly code=""){super(message);this.name="TelnyxError"}
}

export function telnyxConfigured(){return Boolean((process.env.TELNYX_API_KEY||"").trim())}

export function telnyxBaseUrl(){
  return (process.env.TELNYX_WEBHOOK_BASE_URL||"https://pacificacrm.com").trim().replace(/\/$/,"");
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

export type TelnyxWebhookKind="voice"|"messages"|"calls";

export async function telnyxWebhookUrl(kind:TelnyxWebhookKind){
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
export async function trustedTelnyxWebhook(request:Request,rawBody:string,kind:TelnyxWebhookKind){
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
    return {phoneNumber:normalizePhone(item.phone_number),locality:region("rate_center")||region("location"),region:region("state"),monthlyCost:item.cost_information?.monthly_cost||"",upfrontCost:item.cost_information?.upfront_cost||"",currency:item.cost_information?.currency||"USD",sms:features.has("sms"),voice:features.has("voice")};
  }).filter(item=>/^\+1\d{10}$/.test(item.phoneNumber));
}

/** Re-checks the exact number right before buying, so the price shown is the price charged. */
export async function quoteTelnyxNumber(phoneNumber:string){
  const normalized=normalizePhone(phoneNumber);
  const matches=await searchTelnyxNumbers({areaCode:normalized.slice(2,5),limit:20}).catch(()=>[]);
  const exact=matches.find(item=>item.phoneNumber===normalized);
  if(exact)return exact;
  const query=new URLSearchParams({"filter[phone_number][starts_with]":normalized.slice(2),"filter[country_code]":"US","filter[limit]":"1"});
  type Result={data?:Array<{phone_number:string;cost_information?:{monthly_cost?:string;upfront_cost?:string;currency?:string}}>};
  const result=await telnyxRequest<Result>(`/available_phone_numbers?${query}`);
  const item=(result.data||[]).find(entry=>normalizePhone(entry.phone_number)===normalized);
  if(!item)return null;
  return {phoneNumber:normalized,locality:"",region:"",monthlyCost:item.cost_information?.monthly_cost||"",upfrontCost:item.cost_information?.upfront_cost||"",currency:item.cost_information?.currency||"USD",sms:true,voice:true} as TelnyxAvailableNumber;
}

export type TelnyxOrder={id:string;status:string;phoneNumber:string;numberStatus:string;requirementsMet:boolean};

/** Buys one number, already pointed at Pacifica's calling app and messaging profile. */
export async function orderTelnyxNumber(phoneNumber:string,workspaceId:string,setup:TelnyxSetup):Promise<TelnyxOrder>{
  const normalized=normalizePhone(phoneNumber);
  type Result={data:{id:string;status:string;requirements_met?:boolean;phone_numbers?:Array<{phone_number:string;status?:string;requirements_met?:boolean}>}};
  const result=await telnyxRequest<Result>("/number_orders",{method:"POST",body:{phone_numbers:[{phone_number:normalized}],connection_id:setup.texmlAppId,messaging_profile_id:setup.messagingProfileId,customer_reference:`pacifica:${workspaceId}`.slice(0,64)}});
  const line=result.data.phone_numbers?.[0];
  return {id:result.data.id,status:result.data.status,phoneNumber:normalizePhone(line?.phone_number||normalized),numberStatus:line?.status||result.data.status,requirementsMet:result.data.requirements_met!==false};
}

export async function findTelnyxNumber(phoneNumber:string){
  const normalized=normalizePhone(phoneNumber);
  const result=await telnyxRequest<{data?:TelnyxOwnedNumber[]}>(`/phone_numbers?${new URLSearchParams({"filter[phone_number]":normalized,"page[size]":"5"})}`);
  return (result.data||[]).find(item=>normalizePhone(item.phone_number)===normalized)||null;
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

/** The browser login of one phone line (the workspace ID, or lineId(workspace, teammate)). */
export async function telnyxLoginForWorkspace(line:string){return parsedLogin(await telephonyGet(loginKey(line)))}

/**
 * Each phone line gets its own credential connection whose caller ID is locked to that line's number, so one agency
 * can never call out as another and each teammate calls out on their own number. `line` is the workspace ID for the
 * owner's line or lineId(workspace, teammate); call events always resolve to `workspaceId`.
 */
export async function ensureTelnyxLogin(line:string,phoneNumber:string,setup:TelnyxSetup,workspaceId=line){
  const normalized=normalizePhone(phoneNumber);
  const existing=await telnyxLoginForWorkspace(line);
  const outbound={outbound_voice_profile_id:setup.outboundVoiceProfileId,ani_override:normalized,ani_override_type:"always"};
  const eventsUrl=await telnyxWebhookUrl("calls");
  // Call events (answered, hung up, recording saved) come back to Pacifica. Calls are never parked.
  const events={webhook_event_url:eventsUrl,webhook_api_version:"2",webhook_timeout_secs:25};
  if(existing){
    if(existing.phoneNumber!==normalized||existing.events!==eventsUrl){
      await telnyxRequest(`/credential_connections/${encodeURIComponent(existing.connectionId)}`,{method:"PATCH",body:{outbound,...events}});
      const updated={...existing,phoneNumber:normalized,events:eventsUrl};
      await telephonySet(loginKey(line),JSON.stringify(updated));
      await telephonySet(connectionKey(existing.connectionId),workspaceId);
      return updated;
    }
    return existing;
  }
  if(!await telephonyLock(`${loginKey(line)}:creating`,60))throw new TelnyxError("Calling is being set up. Try again in a few seconds.");
  const connection=await telnyxRequest<{data:{id:string}}>("/credential_connections",{method:"POST",body:{
    connection_name:`Pacifica ${line.slice(-12)}`,
    user_name:`pac${randomText(20)}`,
    password:randomText(32,"abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"),
    sip_uri_calling_preference:"internal",
    outbound,
    ...events,
  }});
  const credential=await telnyxRequest<{data:{id:string;sip_username:string}}>("/telephony_credentials",{method:"POST",body:{connection_id:connection.data.id,name:`pacifica-${line}`.slice(0,64)}});
  const login:TelnyxLogin={workspaceId,phoneNumber:normalized,connectionId:connection.data.id,credentialId:credential.data.id,sipUsername:credential.data.sip_username,events:eventsUrl};
  await telephonySet(loginKey(line),JSON.stringify(login));
  await telephonySet(connectionKey(connection.data.id),workspaceId);
  return login;
}

/** The workspace whose browser login owns a credential connection. */
export async function telnyxWorkspaceForConnection(connectionId:string){
  const value=connectionId?await telephonyGet(connectionKey(connectionId)):null;
  return typeof value==="string"&&value?value:"";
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

/** Telnyx delivery words, translated to the delivery statuses Pacifica shows. */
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

/* ---------- Live calls and recordings (Call Control on each workspace's browser login) ---------- */

/** What Pacifica remembers about a live browser call, from Telnyx call events. Kept 12 hours. */
export type TelnyxLiveCall={callControlId:string;workspaceId:string;direction:"incoming"|"outgoing";from:string;to:string;startedAt:string;answeredAt?:string;endedAt?:string;hangupCause?:string;detectionStatus?:string;recordingId?:string};

export function validCallControlId(value:string){return /^[A-Za-z0-9:_-]{10,300}$/.test(value)?value:""}

export async function telnyxLiveCall(callControlId:string):Promise<TelnyxLiveCall|null>{
  const id=validCallControlId(callControlId);if(!id)return null;
  const value=await telephonyGet(callKey(id));
  if(typeof value!=="string")return null;
  try{return JSON.parse(value) as TelnyxLiveCall}catch{return null}
}

export async function saveTelnyxLiveCall(call:TelnyxLiveCall){
  await telephonySet(callKey(call.callControlId),JSON.stringify(call),12*60*60);
  return call;
}

/** Telnyx hangup causes in the words the dialer already uses for unanswered calls. */
export function telnyxDetectionStatus(cause:string,answered:boolean){
  const value=cause.toLowerCase();
  if(answered)return "completed";
  if(["timeout","no_answer","originator_cancel_timeout","recovery_on_timer_expire","no_user_response"].includes(value))return "no-answer";
  if(["user_busy","busy"].includes(value))return "busy";
  if(["originator_cancel","normal_clearing"].includes(value))return "canceled";
  return value?"failed":"";
}

export function encodeClientState(value:Record<string,unknown>){
  const bytes=new TextEncoder().encode(JSON.stringify(value));
  let binary="";for(const byte of bytes)binary+=String.fromCharCode(byte);
  return btoa(binary);
}

export function decodeClientState(value:unknown):Record<string,unknown>{
  if(typeof value!=="string"||!value)return {};
  try{
    const binary=atob(value);
    const parsed=JSON.parse(new TextDecoder().decode(Uint8Array.from(binary,character=>character.charCodeAt(0))));
    return parsed&&typeof parsed==="object"?parsed as Record<string,unknown>:{};
  }catch{return {}}
}

/** Starts a two-channel MP3 recording. Telnyx reports it with call.recording.saved when it stops or the call ends. */
export async function startTelnyxRecording(callControlId:string,state:{workspaceId:string;leadId:number}){
  const id=validCallControlId(callControlId);if(!id)throw new TelnyxError("This call can't be recorded.");
  await telnyxRequest(`/calls/${encodeURIComponent(id)}/actions/record_start`,{method:"POST",body:{format:"mp3",channels:"dual",play_beep:true,client_state:encodeClientState({w:state.workspaceId,l:state.leadId,p:"recording"}),command_id:`record-${id}`.slice(0,200)}});
}

export async function stopTelnyxRecording(callControlId:string){
  const id=validCallControlId(callControlId);if(!id)throw new TelnyxError("This call can't be recorded.");
  await telnyxRequest(`/calls/${encodeURIComponent(id)}/actions/record_stop`,{method:"POST",body:{}});
}

export function validRecordingId(value:string){return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)?value.toLowerCase():""}

type TelnyxRecording={id?:string;status?:string;call_control_id?:string;download_urls?:{mp3?:string;wav?:string}};

export async function telnyxRecording(recordingId:string){
  const id=validRecordingId(recordingId);if(!id)throw new TelnyxError("Recording not found.");
  const result=await telnyxRequest<{data?:TelnyxRecording}>(`/recordings/${encodeURIComponent(id)}`);
  return result.data||{};
}

/** Recordings Telnyx saved for one call leg, newest first. */
export async function telnyxRecordingsForCall(callControlId:string){
  const id=validCallControlId(callControlId);if(!id)return [];
  const result=await telnyxRequest<{data?:TelnyxRecording[]}>(`/recordings?${new URLSearchParams({"filter[call_control_id]":id,"page[size]":"5"})}`);
  return (result.data||[]).filter(item=>validRecordingId(String(item.id||"")));
}

/** The MP3 itself. Download links from Telnyx expire after a few minutes, so a fresh one is asked for each time. */
export async function telnyxRecordingAudio(recordingId:string){
  const recording=await telnyxRecording(recordingId);
  const url=recording.download_urls?.mp3||"";
  if(!/^https:\/\//i.test(url))throw new TelnyxError("Telnyx doesn't have this recording's audio.");
  const response=await fetch(url,{cache:"no-store",signal:AbortSignal.timeout(30_000)});
  if(!response.ok||!response.body)throw new TelnyxError("Telnyx couldn't send the recording audio.",response.status);
  return response;
}

/** A recording that is already gone counts as deleted. */
export async function deleteTelnyxRecording(recordingId:string){
  const id=validRecordingId(recordingId);if(!id)return true;
  try{await telnyxRequest(`/recordings/${encodeURIComponent(id)}`,{method:"DELETE"});return true}
  catch(error){if(error instanceof TelnyxError&&error.status===404)return true;throw error}
}

/* ---------- Recent calls per workspace (for Cove's missed-call net) ---------- */

export type TelnyxCallRecord={sid:string;from:string;to:string;status:string;direction:"inbound"|"outbound-dial";startedAt:number;durationSeconds:number};
const historyKey=(workspaceId:string)=>`telnyx:history:${workspaceId.replace(/[^a-zA-Z0-9_-]/g,"_").slice(0,160)}`;
const historyWindowMs=2*86_400_000;

export async function telnyxCallHistory(workspaceId:string,now=Date.now()):Promise<TelnyxCallRecord[]>{
  const value=await telephonyGet(historyKey(workspaceId));
  if(typeof value!=="string")return [];
  try{return (JSON.parse(value) as TelnyxCallRecord[]).filter(call=>call&&typeof call.sid==="string"&&now-call.startedAt<historyWindowMs)}catch{return []}
}

/** Keeps the last two days of calls; a later report for the same call replaces the earlier one. */
export async function recordTelnyxCall(workspaceId:string,call:TelnyxCallRecord,now=Date.now()){
  const calls=(await telnyxCallHistory(workspaceId,now)).filter(item=>item.sid!==call.sid);
  calls.push(call);
  await telephonySet(historyKey(workspaceId),JSON.stringify(calls.sort((a,b)=>a.startedAt-b.startedAt).slice(-300)),historyWindowMs/1000);
}

/**
 * 10DLC: whether a number may text US cell phones. Read-only except assignTelnyxCampaign.
 * A number can text once Telnyx shows it ASSIGNED to a campaign; the campaign can only take numbers once carriers approve it.
 */
export type TelnyxTexting={ready:boolean;state:"assigned"|"assigning"|"failed"|"unassigned";detail:string;approvedCampaignId:string};
type NumberCampaign={phoneNumber?:string;campaignId?:string;assignmentStatus?:string;failureReasons?:string};
type Campaign={campaignId?:string;status?:string;campaignStatus?:string;submissionStatus?:string};
type Brand={brandId?:string;status?:string;identityStatus?:string};

const CAMPAIGN_APPROVED=new Set(["MNO_PROVISIONED"]);
const CAMPAIGN_REJECTED=new Set(["TCR_FAILED","TCR_SUSPENDED","TCR_EXPIRED","TELNYX_FAILED","MNO_REJECTED","MNO_PROVISIONING_FAILED"]);

export function campaignApproved(campaign:Campaign){return CAMPAIGN_APPROVED.has(String(campaign.campaignStatus||""))&&String(campaign.status||"ACTIVE")!=="EXPIRED"}

async function numberCampaign(phoneNumber:string){
  try{return await telnyxRequest<NumberCampaign>(`/10dlc/phone_number_campaigns/${encodeURIComponent(normalizePhone(phoneNumber))}`)}
  catch(error){if(error instanceof TelnyxError&&error.status===404)return null;throw error}
}

/** Every campaign on the account's brands, so a missing assignment can be explained (still in review, rejected, or approved). */
async function accountCampaigns(){
  const brands=(await telnyxRequest<{records?:Brand[]}>("/10dlc/brand?recordsPerPage=50")).records||[];
  const lists=await Promise.all(brands.filter(brand=>brand.brandId).map(brand=>telnyxRequest<{records?:Campaign[]}>(`/10dlc/campaign?${new URLSearchParams({brandId:String(brand.brandId),recordsPerPage:"50"})}`).then(result=>result.records||[]).catch(()=>[] as Campaign[])));
  return {brands,campaigns:lists.flat()};
}

/** Plain-words texting status of one number, straight from Telnyx. */
export async function telnyxTextingStatus(phoneNumber:string):Promise<TelnyxTexting>{
  const assigned=await numberCampaign(phoneNumber);
  const status=String(assigned?.assignmentStatus||"");
  if(assigned&&status==="ASSIGNED")return {ready:true,state:"assigned",detail:"Texting is approved for this number.",approvedCampaignId:String(assigned.campaignId||"")};
  if(assigned&&status==="PENDING_ASSIGNMENT")return {ready:false,state:"assigning",detail:"Your texting campaign is approved. Carriers are adding this number to it, which usually takes a few minutes to a day.",approvedCampaignId:String(assigned.campaignId||"")};
  if(assigned&&status==="FAILED_ASSIGNMENT")return {ready:false,state:"failed",detail:`Telnyx couldn't add this number to the texting campaign${assigned.failureReasons?`: ${assigned.failureReasons}`:"."}`,approvedCampaignId:""};
  const {brands,campaigns}=await accountCampaigns();
  const approved=campaigns.filter(campaignApproved);
  const approvedCampaignId=approved.length===1?String(approved[0].campaignId||""):"";
  if(approved.length)return {ready:false,state:"unassigned",detail:approved.length===1?"Your texting campaign is approved, but this number isn't on it yet.":"More than one texting campaign is approved. Add this number to the right one in Telnyx (Messaging → 10DLC).",approvedCampaignId};
  if(campaigns.some(campaign=>CAMPAIGN_REJECTED.has(String(campaign.campaignStatus||""))))return {ready:false,state:"unassigned",detail:"Carriers didn't approve the texting campaign. Open Telnyx → Messaging → 10DLC to see why and resubmit.",approvedCampaignId:""};
  if(campaigns.length)return {ready:false,state:"unassigned",detail:"Your business is verified. The texting campaign is still waiting for carrier approval.",approvedCampaignId:""};
  if(brands.length)return {ready:false,state:"unassigned",detail:"Your business is registered. Create a texting campaign in Telnyx (Messaging → 10DLC) to finish.",approvedCampaignId:""};
  return {ready:false,state:"unassigned",detail:"Texting to cell phones turns on once carrier registration is approved.",approvedCampaignId:""};
}

/** Adds a number to an approved 10DLC campaign (Telnyx charges a few cents once). Platform owner only. */
export async function assignTelnyxCampaign(phoneNumber:string,campaignId:string){
  return telnyxRequest<NumberCampaign>("/10dlc/phone_number_campaigns",{method:"POST",body:{phoneNumber:normalizePhone(phoneNumber),campaignId}});
}
