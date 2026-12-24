import type {ClientRecord} from "./client-portfolio";

/** What a carrier's own page said about a policy the last time Pacifica checked (desktop/carrier-watch.mjs). */
export type CarrierPolicy={carrier:string;status:string;nextDue:number;nextDueDate:string;notice:string;checkedAt:string};
export type FoundPolicy={carrier:string;policyNumber:string;product:string;name:string;status:string;street:string;city:string;state:string;zip:string;phone:string;email:string;
  effective:string;expires:string;termMonths:number;premium:number;balance:number;nextDue:number;nextDueDate:string;dateOfBirth:string;vehicle:string;vin:string;notice:string};
export type FoundQuote={carrier:string;quoteNumber:string;name:string;product:string;quoted:string;effective:string;status:string};
export type CarrierCheck={ok:true;carrier:string;checkedAt:string;policies:FoundPolicy[];quotes:FoundQuote[];quotesRead:boolean;missed:string[]}|{ok:false;code:string;message:string};
export type CarrierWatchBridge={watched?:string[];watch?:(id:string,scope:string,portal:{url:string;name:string},request:{agent:string;known:string[];months:number})=>Promise<CarrierCheck>};
export type SyncRecord=ClientRecord&{status?:string;closedAt?:string;automationEnabled?:boolean;automationStatus?:string;automationNextAt?:string;sourceDisposition?:string;line?:"life"|"home-auto";importedAt?:string;received?:string;emailConsent?:boolean;address?:string;state?:string;zip?:string;vin?:string;vehicle?:string};

const policyKey=(value?:string)=>String(value||"").replace(/[^a-z0-9]/gi,"").toLowerCase();
const phoneKey=(value?:string)=>String(value||"").replace(/\D/g,"").slice(-10);
const text=(value:unknown,max=200)=>String(value??"").trim().slice(0,max);
const day=(value:unknown)=>/^\d{4}-\d{2}-\d{2}$/.test(String(value))?String(value):"";
const amount=(value:unknown)=>Math.max(0,Number(value)||0);

export function cleanCarrierPolicy(value:unknown):CarrierPolicy|undefined{
  if(!value||typeof value!=="object")return undefined;
  const item=value as Partial<CarrierPolicy>;const carrier=text(item.carrier,60);
  return carrier?{carrier,status:text(item.status,40),nextDue:amount(item.nextDue),nextDueDate:day(item.nextDueDate),notice:text(item.notice,160),checkedAt:text(item.checkedAt,40)}:undefined;
}

/** The policy's own facts. The carrier is the source for these, so they replace what was typed. */
function policyFacts(policy:FoundPolicy,checkedAt:string):Partial<SyncRecord>{
  return {policyNumber:policy.policyNumber,policyEffectiveDate:policy.effective,policyExpirationDate:policy.expires,renewalDate:policy.expires,
    ...(policy.premium>0?{policyPremium:policy.premium}:{}),...(policy.termMonths>0?{policyTermMonths:policy.termMonths}:{}),carrierPolicy:cleanCarrierPolicy({...policy,checkedAt})};
}
/** Contact details only fill blanks: what the office typed is often newer than the carrier's copy. */
function blanks(lead:SyncRecord,policy:FoundPolicy):Partial<SyncRecord>{
  const patch:Partial<SyncRecord>={};
  const offered:[keyof SyncRecord,string][]=[["phone",policy.phone],["email",policy.email],["address",policy.street],["city",policy.city],["state",policy.state],["zip",policy.zip],["dateOfBirth",policy.dateOfBirth],["vin",policy.vin],["vehicle",policy.vehicle]];
  for(const [key,value] of offered)if(value&&(!lead[key]||key==="city"&&/^(?:no city|imported)$/i.test(String(lead[key]))))Object.assign(patch,{[key]:value});
  return patch;
}

export type SyncPlan={updates:{id:number;patch:Partial<SyncRecord>}[];additions:{policy:FoundPolicy;contact?:SyncRecord}[]};
/**
 * Clients already linked by policy number are updated. Everything else waits for the owner: a policy with no client,
 * or one whose phone or email belongs to a contact who isn't a client yet. A client with another policy keeps it.
 */
export function planCarrierSync(leads:SyncRecord[],policies:FoundPolicy[],checkedAt:string):SyncPlan{
  const plan:SyncPlan={updates:[],additions:[]};
  for(const policy of policies){
    const key=policyKey(policy.policyNumber);if(!key)continue;
    const linked=leads.filter(lead=>policyKey(lead.policyNumber)===key);
    if(linked.length){for(const lead of linked)if(!lead.deletedAt)plan.updates.push({id:lead.id,patch:{...blanks(lead,policy),...policyFacts(policy,checkedAt)}});continue}
    const phone=phoneKey(policy.phone),email=policy.email.toLowerCase();
    const contact=leads.find(lead=>!lead.deletedAt&&!lead.policyNumber&&((phone.length===10&&phoneKey(lead.phone)===phone)||(email&&String(lead.email||"").trim().toLowerCase()===email)));
    plan.additions.push({policy,contact});
  }
  return plan;
}

/** A new active client, or the change that turns an existing contact into one. Text consent is never assumed. */
export function clientFromPolicy({policy,contact}:SyncPlan["additions"][number],checkedAt:string,id:number):{id:number;patch:Partial<SyncRecord>;record?:undefined}|{record:SyncRecord;id?:undefined;patch?:undefined}{
  const closed={clientStatus:"active" as const,stage:"Closed",status:"Closed",outcome:"Sold / Won",closedAt:policy.effective?`${policy.effective}T12:00:00.000Z`:checkedAt,automationEnabled:false,automationStatus:"complete",automationNextAt:"",product:policy.product};
  if(contact)return {id:contact.id,patch:{...blanks(contact,policy),...policyFacts(policy,checkedAt),...closed}};
  return {record:{id,name:policy.name,phone:policy.phone,email:policy.email,address:policy.street,city:policy.city||"No city",state:policy.state,zip:policy.zip,dateOfBirth:policy.dateOfBirth,vin:policy.vin,vehicle:policy.vehicle,
    source:policy.carrier,sourceDisposition:"Sold",line:"home-auto",importedAt:checkedAt,received:checkedAt,smsConsent:false,emailConsent:false,...policyFacts(policy,checkedAt),...closed}};
}
