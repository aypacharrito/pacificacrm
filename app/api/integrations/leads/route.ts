import {extraFields} from "../../../lib/provider-quote-fields";
import { getPacificaAccess, isPacificaOwnerApi, workspaceBelongsToPlatformOwner } from "../../../lib/clerk-access";
import { createHash, timingSafeEqual } from "node:crypto";
import { crmFieldsForDisposition, leadLineForProduct } from "../../../lib/lead-priority";
import { readStoredWorkspace, saveWorkspaceChanges } from "../../../lib/workspace-storage";
import { after } from "next/server";

// Loaded only when a ping is due, so the webhook itself stays light.
const pingWorkspace=async(workspaceId:string,reason:'sms'|'call'|'lead')=>(await import("../../../lib/cove-net/ping")).pingWorkspace(workspaceId,reason);


type IncomingRecord = Record<string, unknown>;

type NormalizedLead = {
  id:string;vendorId:string;source:string;name:string;phone:string;phoneDigits:string;email:string;city:string;product:string;line:"life"|"home-auto";disposition:string;notes:string;cost:number;createdAt:string;
  address:string;state:string;zip:string;territory:string;brand:string;profileName:string;received:string;receivedProvided:boolean;returnStatus:string;employeeCount:string;searchPro:string;extraFields:Record<string,string>;
};

const canonical=(value:string)=>value.toLowerCase().replace(/[^a-z0-9]/g,"");

function textValue(record:IncomingRecord,...keys:string[]) {
  const wanted=new Set(keys.map(canonical));
  for (const [key,value] of Object.entries(record)) {
    if(!wanted.has(canonical(key)))continue;
    if (typeof value==="string"&&value.trim()) return value.trim();
    if (typeof value==="number") return String(value);
    if (typeof value==="boolean") return String(value);
  }
  return "";
}

function flattenPayload(payload:unknown):IncomingRecord {
  const flat:IncomingRecord={};
  function visit(value:unknown,path:string,depth:number){
    if(depth>6||value===null||value===undefined)return;
    if(Array.isArray(value)){value.slice(0,10).forEach((item,index)=>visit(item,`${path}.${index}`,depth+1));return}
    if(typeof value==="object"){
      for(const [key,child] of Object.entries(value as IncomingRecord))visit(child,path?`${path}.${key}`:key,depth+1);
      return;
    }
    const leaf=path.split(".").pop()||path;
    if(!(leaf in flat))flat[leaf]=value;
    flat[path]=value;
  }
  visit(payload,"",0);
  return flat;
}


function normalize(payload:unknown,requestedSource:string):NormalizedLead {
  const record=flattenPayload(payload);
  const first=textValue(record,"first_name","firstName","firstname");
  const last=textValue(record,"last_name","lastName","lastname");
  const name=textValue(record,"prospect","name","full_name","fullName","customer_name","customerName")||[first,last].filter(Boolean).join(" ")||"Inbound lead";
  const phone=textValue(record,"phone","phone_number","phoneNumber","primary_phone","primaryPhone","telephone","mobile");
  const phoneDigits=phone.replace(/\D/g,"");
  if (phoneDigits.length<7) throw new Error("A valid phone number is required");
  const product=textValue(record,"product")||textValue(record,"type","lead_type","leadType","vertical","insurance_type","insuranceType")||"Service inquiry";
  const line=leadLineForProduct(product,"life");
  const rawCost=textValue(record,"cost","lead_cost","leadCost","price").replace(/[^0-9.-]/g,"");
  const source=textValue(record,"source","provider","vendor","lead_source","leadSource","publisher")||requestedSource||"Lead provider";
  const explicitReceived=textValue(record,"received","received_at","receivedAt");
  const explicitCreated=textValue(record,"created_at","createdAt","timestamp");
  const arrival=explicitReceived||explicitCreated||new Date().toISOString();
  return {
    id:crypto.randomUUID(),vendorId:textValue(record,"id","lead_id","leadId","delivery_id","deliveryId"),source,name,phone,phoneDigits,
    email:textValue(record,"email","email_address","emailAddress"),city:textValue(record,"city","location")||"Imported",
    product,line,disposition:textValue(record,"disposition","status","lead_status","leadStatus")||"Received - not worked yet",
    notes:textValue(record,"notes","note","comments"),cost:Number(rawCost)||0,createdAt:explicitCreated||explicitReceived||arrival,
    address:textValue(record,"address","street_address","streetAddress","address1","street"),state:textValue(record,"state","province"),zip:textValue(record,"zip","zipcode","postal_code","postalCode"),
    territory:textValue(record,"territory","market"),brand:textValue(record,"brand","agency","company"),profileName:textValue(record,"profile_name","profileName","profile","campaign"),
    received:arrival,receivedProvided:Boolean(explicitReceived||explicitCreated),returnStatus:textValue(record,"return","return_status","returnStatus"),employeeCount:textValue(record,"number_of_employees","numberOfEmployees","employees","employee_count","employeeCount"),searchPro:textValue(record,"search_pro","searchPro"),extraFields:{...extraFields(record),...(first?{"First name":first}:{}),...(last?{"Last name":last}:{})},
  };
}

function suppliedSecret(request:Request) {
  const url=new URL(request.url);
  const bearer=request.headers.get("authorization")?.replace(/^Bearer\s+/i,"");
  return request.headers.get("x-pacifica-webhook-secret")||bearer||url.searchParams.get("key")||"";
}

function authorize(request:Request) {
  const expected=[
    process.env.LEAD_WEBHOOK_SECRET,
    process.env.SMARTFINANCIAL_WEBHOOK_SECRET,
  ].map(value=>String(value||"").trim()).filter(Boolean);

  if (!expected.length) return {ok:false,status:503,error:"No lead webhook secret is configured"};
  const digest=(value:string)=>createHash("sha256").update(value).digest();
  const supplied=digest(suppliedSecret(request).trim());
  if (!expected.some(value=>timingSafeEqual(digest(value),supplied))) return {ok:false,status:401,error:"Invalid integration key"};
  return {ok:true,status:200,error:""};
}

async function redisCommand(command:Array<string|number>) {
  const url=process.env.KV_REST_API_URL||process.env.UPSTASH_REDIS_REST_URL;
  const token=process.env.KV_REST_API_TOKEN||process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url||!token) return null;
  const response=await fetch(url,{method:"POST",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},body:JSON.stringify(command)});
  const data=await response.json() as {result?:unknown;error?:string};
  if (!response.ok||data.error) throw new Error(data.error||"Lead store request failed");
  return data.result;
}

function safeWorkspace(value:string){return value.trim().replace(/[^a-zA-Z0-9_-]/g,"").slice(0,160)}

async function ensureInboundTable() {
  const {getD1}=await import("../../../../db/index");
  const db=getD1();
  await db.prepare(`CREATE TABLE IF NOT EXISTS inbound_leads_v2 (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, vendor_id TEXT, source TEXT NOT NULL DEFAULT 'Lead provider', name TEXT NOT NULL, phone TEXT NOT NULL, phone_digits TEXT NOT NULL, email TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT 'Imported', product TEXT NOT NULL DEFAULT 'Service inquiry', line TEXT NOT NULL DEFAULT 'life', disposition TEXT NOT NULL DEFAULT 'Received - not worked yet', notes TEXT NOT NULL DEFAULT '', cost REAL NOT NULL DEFAULT 0, created_at TEXT NOT NULL, extra_json TEXT NOT NULL DEFAULT '{}', synced_at INTEGER NOT NULL DEFAULT 0, UNIQUE(workspace_id,phone_digits))`).run();
  await db.prepare("CREATE INDEX IF NOT EXISTS inbound_leads_v2_workspace_idx ON inbound_leads_v2(workspace_id,created_at)").run();
  return db;
}

async function saveLead(workspaceId:string,lead:NormalizedLead) {
  const prefix=`pacifica:v2:inbound:${workspaceId}`;
  const added=await redisCommand(["SADD",`${prefix}:phones`,lead.phoneDigits]);
  if (added!==null) {
    let savedLead=lead;
    if(Number(added)===0&&!lead.receivedProvided){
      const recent=await redisCommand(["LRANGE",`${prefix}:leads`,0,499]);
      const prior=Array.isArray(recent)?recent.map(value=>JSON.parse(String(value)) as NormalizedLead).find(item=>item.phoneDigits===lead.phoneDigits):undefined;
      if(prior)savedLead={...lead,createdAt:prior.createdAt,received:prior.received}
    }
    await redisCommand(["LPUSH",`${prefix}:leads`,JSON.stringify(savedLead)]);
    await redisCommand(["LTRIM",`${prefix}:leads`,0,1999]);
    return Number(added)>0?"created" as const:"updated" as const;
  }
  const db=await ensureInboundTable();
  const existing=await db.prepare("SELECT id,created_at AS createdAt,extra_json AS extraJson FROM inbound_leads_v2 WHERE workspace_id=? AND phone_digits=? LIMIT 1").bind(workspaceId,lead.phoneDigits).first() as {id?:string;createdAt?:string;extraJson?:string}|null;
  let savedLead=lead;
  if(existing&&!lead.receivedProvided){
    let priorReceived="";
    try{priorReceived=String((JSON.parse(existing.extraJson||"{}") as {received?:string}).received||"")}catch{}
    savedLead={...lead,createdAt:existing.createdAt||lead.createdAt,received:priorReceived||existing.createdAt||lead.received}
  }
  await db.prepare("INSERT INTO inbound_leads_v2 (id,workspace_id,vendor_id,source,name,phone,phone_digits,email,city,product,line,disposition,notes,cost,created_at,extra_json,synced_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0) ON CONFLICT(workspace_id,phone_digits) DO UPDATE SET vendor_id=excluded.vendor_id, source=excluded.source, name=excluded.name, phone=excluded.phone, email=excluded.email, city=excluded.city, product=excluded.product, line=excluded.line, disposition=excluded.disposition, notes=excluded.notes, cost=excluded.cost, created_at=excluded.created_at, extra_json=excluded.extra_json, synced_at=0")
    .bind(savedLead.id,workspaceId,savedLead.vendorId,savedLead.source,savedLead.name,savedLead.phone,savedLead.phoneDigits,savedLead.email,savedLead.city,savedLead.product,savedLead.line,savedLead.disposition,savedLead.notes,savedLead.cost,savedLead.createdAt,JSON.stringify({address:savedLead.address,state:savedLead.state,zip:savedLead.zip,territory:savedLead.territory,brand:savedLead.brand,profileName:savedLead.profileName,received:savedLead.received,returnStatus:savedLead.returnStatus,employeeCount:savedLead.employeeCount,searchPro:savedLead.searchPro,extraFields:savedLead.extraFields})).run();
  return existing?"updated" as const:"created" as const;
}

function phoneKey(value:unknown){
  const digits=String(value||"").replace(/\D/g,"");
  return digits.length>=10?digits.slice(-10):digits;
}

function extraValue(lead:NormalizedLead,key:string){
  const wanted=canonical(key);
  for(const [raw,value] of Object.entries(lead.extraFields||{})){
    if(canonical(raw)===wanted)return String(value||"").trim();
  }
  return "";
}

async function syncLeadDirectlyToWorkspace(workspaceId:string,lead:NormalizedLead){
  const workspace=await readStoredWorkspace(workspaceId);
  if(!workspace)return false;

  const currentLeads=(workspace.leads||[]) as Array<Record<string,unknown>>;
  const wantedPhone=phoneKey(lead.phone);
  const wantedVendor=lead.vendorId?`${lead.source.toLowerCase()}:${lead.vendorId.toLowerCase()}`:"";
  const existingIndex=currentLeads.findIndex(item=>{
    const itemVendor=item.vendorId?`${String(item.source||"").toLowerCase()}:${String(item.vendorId).toLowerCase()}`:"";
    return Boolean((wantedVendor&&itemVendor===wantedVendor)||(wantedPhone&&phoneKey(item.phone)===wantedPhone));
  });

  const mapped=crmFieldsForDisposition(lead.disposition);
  const now=new Date().toISOString();
  const dob=extraValue(lead,"date-of-birth");
  const vin=extraValue(lead,"vehicle-vin");
  const vehicleYear=extraValue(lead,"vehicle-year");
  const vehicleName=extraValue(lead,"vehicle");
  const smsConsent=/^(yes|true|1)$/i.test(extraValue(lead,"sms-consent"));

  const incoming:Record<string,unknown>={
    id:Date.now()+Math.floor(Math.random()*1000),
    vendorId:lead.vendorId||"",
    name:lead.name,
    phone:lead.phone,
    city:lead.city||"Imported",
    status:mapped.stage==="Closed"?"Closed":"Ready",
    email:lead.email||"",
    stage:mapped.stage,
    outcome:mapped.outcome,
    notes:lead.notes||"",
    followUp:"",
    doNotCall:false,
    lastContact:"Never",
    line:lead.line,
    source:lead.source||"Lead provider",
    leadCost:Number(lead.cost)||0,
    product:lead.product||"Service inquiry",
    sourceDisposition:lead.disposition||"Received - not worked yet",
    importedAt:lead.createdAt||now,
    providerUpdatedAt:now,
    address:lead.address||"",
    state:lead.state||"",
    zip:lead.zip||"",
    territory:lead.territory||"",
    brand:lead.brand||"",
    profileName:lead.profileName||"",
    received:lead.received||lead.createdAt||now,
    returnStatus:lead.returnStatus||"",
    employeeCount:lead.employeeCount||"",
    searchPro:lead.searchPro||"",
    extraFields:lead.extraFields||{},
    dateOfBirth:dob,
    vin,
    vehicle:[vehicleYear,vehicleName].filter(Boolean).join(" ").trim(),
    smsConsent,
  };

  let nextLeads:Array<Record<string,unknown>>;

  if(existingIndex<0){
    nextLeads=[incoming,...currentLeads];
  }else{
    const current=currentLeads[existingIndex];
    const untouched=
      String(current.stage||"")==="New lead" &&
      String(current.outcome||"")==="Not contacted";

    const merged:Record<string,unknown>={
      ...current,
      vendorId:lead.vendorId||current.vendorId||"",
      name:lead.name&&lead.name!=="Inbound lead"?lead.name:current.name,
      phone:lead.phone||current.phone,
      email:lead.email||current.email,
      city:lead.city&&lead.city!=="Imported"?lead.city:current.city,
      source:lead.source||current.source,
      leadCost:Number(lead.cost)>0?Number(lead.cost):Number(current.leadCost)||0,
      product:lead.product&&lead.product!=="Service inquiry"?lead.product:current.product,
      line:current.queueOverride?current.line:lead.line||current.line,
      sourceDisposition:untouched?lead.disposition||current.sourceDisposition:current.sourceDisposition,
      providerUpdatedAt:now,
      address:lead.address||current.address,
      state:lead.state||current.state,
      zip:lead.zip||current.zip,
      territory:lead.territory||current.territory,
      brand:lead.brand||current.brand,
      profileName:lead.profileName||current.profileName,
      received:lead.received||current.received,
      returnStatus:lead.returnStatus||current.returnStatus,
      employeeCount:lead.employeeCount||current.employeeCount,
      searchPro:lead.searchPro||current.searchPro,
      extraFields:{...((current.extraFields&&typeof current.extraFields==="object")?current.extraFields as Record<string,string>:{}),...(lead.extraFields||{})},
      dateOfBirth:dob||current.dateOfBirth||"",
      vin:vin||current.vin||"",
      vehicle:[vehicleYear,vehicleName].filter(Boolean).join(" ").trim()||current.vehicle||"",
      smsConsent:Boolean(current.smsConsent||smsConsent),
      ...(untouched?{
        status:mapped.stage==="Closed"?"Closed":"Ready",
        stage:mapped.stage,
        outcome:mapped.outcome,
      }:{})
    };

    nextLeads=currentLeads.map((item,index)=>index===existingIndex?merged:item);
  }

  await saveWorkspaceChanges(workspaceId,workspace,{
    ...workspace,
    leads:nextLeads.slice(0,5000),
  });
  return true;
}

async function listLeads(workspaceId:string) {
  const current=await redisCommand(["LRANGE",`pacifica:v2:inbound:${workspaceId}:leads`,0,499]);
  if (Array.isArray(current)) {
    const combined=current.map(value=>JSON.parse(String(value)) as NormalizedLead);
    const seen=new Set<string>();
    return combined.filter(lead=>{if(seen.has(lead.phoneDigits))return false;seen.add(lead.phoneDigits);return true});
  }
  const db=await ensureInboundTable();
  const result=await db.prepare("SELECT id,vendor_id AS vendorId,source,name,phone,phone_digits AS phoneDigits,email,city,product,line,disposition,notes,cost,created_at AS createdAt,extra_json AS extraJson FROM inbound_leads_v2 WHERE workspace_id=? ORDER BY created_at DESC LIMIT 500").bind(workspaceId).all();
  return (result.results as Array<Record<string,unknown>>).map(row=>{let extra={};try{extra=JSON.parse(String(row.extraJson||"{}"))}catch{}return {...row,...extra} as NormalizedLead});
}

async function bodyFrom(request:Request) {
  const type=request.headers.get("content-type")||"";
  if (type.includes("application/json")) return request.json();
  if (type.includes("form")) return Object.fromEntries((await request.formData()).entries());
  const raw=await request.text();
  try{return JSON.parse(raw)}catch{return Object.fromEntries(new URLSearchParams(raw))}
}

export async function POST(request:Request) {
  const auth=authorize(request);
  if(!auth.ok)return Response.json({error:auth.error},{status:auth.status});

  try {
    const url=new URL(request.url);
    const source=url.searchParams.get("source")?.trim()||"";
    const workspaceId=safeWorkspace(url.searchParams.get("workspace")||"");

    if(!workspaceId)return Response.json({error:"A workspace ID is required"},{status:400});
    // The feed secret is one platform-wide key: it may only deliver into the platform owner's workspace, so a leaked
    // or vendor-held key can't write into any customer's CRM.
    if(!await workspaceBelongsToPlatformOwner(workspaceId))return Response.json({error:"This lead feed is not connected to that workspace"},{status:403});

    const lead=normalize(await bodyFrom(request),source);

    // Keep the provider inbound feed for compatibility/auditing.
    const result=await saveLead(workspaceId,lead);

    // NEW: immediately write/update the real CRM workspace.
    // This no longer depends on the CRM browser being open and polling every 20 seconds.
    const workspaceSynced=await syncLeadDirectlyToWorkspace(workspaceId,lead);
    // Speed to lead: Cove's net flags the new lead the moment it lands.
    if(result==="created")try{after(()=>pingWorkspace(workspaceId,"lead"))}catch{/* outside a request: the hourly pass catches it */}

    return Response.json({
      ok:true,
      created:result==="created",
      updated:result==="updated",
      workspaceSynced,
      id:lead.id,
    },{status:result==="created"?201:200});
  } catch(error){
    return Response.json({error:error instanceof Error?error.message:"Unable to receive lead"},{status:400})
  }
}

export async function GET() {
  if(!await isPacificaOwnerApi())return Response.json({error:"Owner access required"},{status:403});
  const userId=safeWorkspace((await getPacificaAccess()).userId||"");
  if(!userId)return Response.json({error:"Sign in required"},{status:401});
  try{
    return Response.json({configured:true,leads:await listLeads(userId)},{headers:{"Cache-Control":"no-store"}})
  }catch(error){
    return Response.json({error:error instanceof Error?error.message:"Unable to load leads"},{status:500})
  }
}
