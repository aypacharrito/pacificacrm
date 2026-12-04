// Carrier document generation for Doxa.
// Everything here is deterministic and runs on the owner's device: carrier page text is read locally,
// facts are only taken from labeled values (never guessed), and missing details stay visible as
// placeholders that block the PDF until the owner fills or removes them.

export type FactKey='carrier'|'customerName'|'propertyAddress'|'mailingAddress'|'accountNumber'|'applicationNumber'|'quoteNumber'|'policyNumber'|'policyType'|'effectiveDate';
export type FactSource='carrier-page'|'crm'|'request'|'owner';
export type Fact={value:string;source:FactSource;from:string};
export type Facts=Partial<Record<FactKey,Fact>>;
export type CarrierPage={url:string;title:string;text:string;pairs?:Array<{label:string;value:string}>;links?:Array<{text:string;href:string}>;uploads?:Array<{index:number;label:string;accepts?:string;disabled?:boolean}>};
export type CarrierInfo={id:string;name:string};
export type DocumentKind='underwriting-statement'|'letter';
export type DocumentRequest={kind:DocumentKind;carrierHint:string;explanation:string;includeContact:boolean;wantsPdf:boolean;policyTypeHint:string;prompt:string};
export type AgencyProfile={agentName:string;businessName:string;businessAddress:string;callbackNumber:string;replyToEmail:string};
export type ReferenceLine={key:string;label:string;value:string;source:FactSource|'missing'};
export type StatementDocument={kind:DocumentKind;title:string;date:string;recipient:string;references:ReferenceLine[];paragraphs:string[];closing:string;signer:string[];carrierName:string;customerName:string};
export type CrmLead={id:number;name:string;phone?:string;email?:string;city?:string;product?:string;notes?:string;deletedAt?:string};

export const MISSING=(label:string)=>`[Missing: ${label}]`;
const MISSING_PATTERN=/\[Missing: ([^\]]{1,60})\]/g;
export const FACT_LABELS:Record<FactKey,string>={carrier:'Carrier',customerName:'Customer name',propertyAddress:'Property address',mailingAddress:'Mailing address',accountNumber:'Account number',applicationNumber:'Application number',quoteNumber:'Quote number',policyNumber:'Policy number',policyType:'Policy type',effectiveDate:'Effective date'};

// Carrier portals (kept in step with desktop/carrier-portals.json). Hosts match the hostname or a parent domain.
// First Connect is National General's agent portal.
export const CARRIERS:Array<CarrierInfo&{hosts:string[];words:RegExp}>=[
 {id:'mercury',name:'Mercury Insurance',hosts:['mercuryinsurance.com','mercuryfirst.com','mercury-ins.com'],words:/\bmercury\b/i},
 {id:'national-general',name:'National General',hosts:['firstconnectinsurance.com','natgenagency.com','nationalgeneral.com','ngic.com','natgen.com'],words:/\b(national general|natgen|integon|first ?connect)\b/i},
 {id:'farmers',name:'Farmers Insurance',hosts:['farmersinsurance.com','farmers.com'],words:/\bfarmers\b/i},
 {id:'hagerty',name:'Hagerty',hosts:['hagertyagent.com','hagerty.com'],words:/\bhagerty\b/i},
 {id:'ethos',name:'Ethos Life',hosts:['ethoslife.com','ethos.com'],words:/\bethos\b/i},
 {id:'progressive',name:'Progressive',hosts:['foragentsonly.com','progressive.com','progressiveagent.com'],words:/\bprogressive\b/i},
 {id:'safeco',name:'Safeco Insurance',hosts:['safeco.com','safecoagent.com'],words:/\bsafeco\b/i},
 {id:'travelers',name:'Travelers',hosts:['travelers.com','travelersagent.com'],words:/\btravelers\b/i},
 {id:'foremost',name:'Foremost Insurance',hosts:['foremost.com','foremostagent.com'],words:/\bforemost\b/i},
 {id:'bristol-west',name:'Bristol West',hosts:['bristolwest.com','bwproducers.com','iaproducers.com'],words:/\bbristol west\b/i},
 {id:'kemper',name:'Kemper',hosts:['kemper.com','kemperpreferred.com'],words:/\bkemper\b/i},
 {id:'stillwater',name:'Stillwater Insurance',hosts:['stillwaterinsurance.com'],words:/\bstillwater\b/i},
 {id:'orion180',name:'Orion180',hosts:['orion180.com'],words:/\borion ?180\b/i},
 {id:'aspire',name:'Aspire General',hosts:['aspireprogram.com','aspiregeneral.com'],words:/\baspire\b/i},
 {id:'dairyland',name:'Dairyland',hosts:['dairylandagent.com','dairylandinsurance.com'],words:/\bdairyland\b/i},
 {id:'hartford',name:'The Hartford',hosts:['thehartford.com'],words:/\bthe hartford\b/i},
 {id:'nationwide',name:'Nationwide',hosts:['nationwide.com','agentcenter.nationwide.com'],words:/\bnationwide\b/i},
 {id:'clearcover',name:'Clearcover',hosts:['clearcover.com'],words:/\bclearcover\b/i},
];

export function carrierFromUrl(value:string):CarrierInfo|null{
 let host='';try{host=new URL(value).hostname.toLowerCase()}catch{return null}
 const found=CARRIERS.find(carrier=>carrier.hosts.some(item=>host===item||host.endsWith('.'+item)));
 return found?{id:found.id,name:found.name}:null;
}
export function carrierFromText(value:string):CarrierInfo|null{
 const found=CARRIERS.find(carrier=>carrier.words.test(value));return found?{id:found.id,name:found.name}:null;
}

const POLICY_TYPES:Array<[RegExp,string]>=[
 [/\b(homeowners?|home ?owners?|ho-?3|ho-?5|ho3|ho5|dwelling)\b/i,'Homeowners'],
 [/\b(condo|ho-?6|ho6)\b/i,'Condominium'],
 [/\b(renters?|ho-?4|ho4|tenants?)\b/i,'Renters'],
 [/\b(dwelling fire|dp-?3|dp3|landlord)\b/i,'Dwelling fire'],
 [/\bumbrella\b/i,'Umbrella'],
 [/\b(personal auto|private passenger|auto|car insurance|vehicle)\b/i,'Personal auto'],
 [/\b(commercial auto|business auto)\b/i,'Commercial auto'],
 [/\b(general liability|bop|business owners?|commercial)\b/i,'Commercial'],
 [/\blife\b/i,'Life'],
];
export function policyTypeFrom(value:string){for(const [pattern,label] of POLICY_TYPES)if(pattern.test(value))return label;return ''}

const ASK=/\b(make|create|write|draft|prepare|generate|put together|type up|do)\b/i;
const DOC=/\b(underwriting statement|statement|letter of explanation|explanation letter|letter|declaration|memo)\b/i;
const QUESTION=/^(how|what|why|when|where|who|can you explain|should|is|are|do|does)\b/i;
const CLAUSE=/\b(?:explaining|explain|stating|state|saying|say|describing|that says|to say|about how|regarding how)\s+(?:that\s+)?/i;
const TRAILING=/(?:[,.;]?\s*(?:and\s+)?(?:please\s+)?(?:include|add|attach|put|with)\s+(?:my|our|the agency'?s?|agency|agent)\b[^.]*|[,.;]?\s*(?:and\s+)?(?:make|save|export|send|give me)\s+(?:it|this|that)?\s*(?:as\s+)?(?:a|an|into a)?\s*pdf\b[^.]*|[,.;]?\s*(?:as|in)\s+(?:a\s+)?pdf\b[^.]*)/gi;

/** Recognizes "make a statement for Mercury explaining that …" without a model call. */
export function documentRequest(prompt:string):DocumentRequest|null{
 const text=String(prompt||'').replace(/\s+/g,' ').trim();
 if(!text||text.length>4000||QUESTION.test(text)||!ASK.test(text)||!DOC.test(text))return null;
 const ask=text.search(ASK),doc=text.search(DOC);if(doc<ask||doc-ask>60)return null;
 const kind:DocumentKind=/\bletter\b/i.test(text.match(DOC)?.[0]||'')&&!/underwriting/i.test(text)?'letter':'underwriting-statement';
 const carrier=carrierFromText(text);
 const hint=carrier?.name||text.match(/\b(?:for|to)\s+([A-Z][\w&.'-]*(?:\s+[A-Z][\w&.'-]*){0,3})(?=\s+(?:explaining|explain|stating|saying|about|regarding|that|underwriting)|[,.]|$)/)?.[1]||'';
 const clause=text.match(CLAUSE);
 let explanation='';
 if(clause&&clause.index!==undefined){explanation=text.slice(clause.index+clause[0].length).replace(TRAILING,'').replace(/[\s,;]+$/,'').trim()}
 explanation=explanation.replace(/\.$/,'');
 const includeContact=/\b(include|add|with|put)\b[^.]{0,40}\b(my|our|agency|agent)\b[^.]{0,30}\b(contact|info|information|signature|details|phone|email)\b/i.test(text);
 return {kind,carrierHint:hint,explanation,includeContact,wantsPdf:/\bpdf\b/i.test(text),policyTypeHint:policyTypeFrom(text),prompt:text};
}

const SENSITIVE=/\b(ssn|social security|tax ?id|tin|ein|dob|date of birth|birth ?date|driver'?s? licen[cs]e|dl ?(no|number|#)|licen[cs]e (no|number|#)|password|passcode|pin|card|cvv|cvc|routing|bank|iban|account holder|security question|mother'?s maiden)\b/i;
const LABELS:Array<[FactKey,RegExp]>=[
 ['applicationNumber',/^(application|app\.?|submission|reference)\s*(number|no\.?|num|#|id)$/i],
 ['quoteNumber',/^quote\s*(number|no\.?|num|#|id)$/i],
 ['policyNumber',/^(policy|pol\.?)\s*(number|no\.?|num|#)$/i],
 ['accountNumber',/^(account|acct\.?|customer|client|billing account)\s*(number|no\.?|num|#|id)$/i],
 ['customerName',/^(named insured|first named insured|primary named insured|primary insured|insured'?s? name|insured|applicant'?s? name|applicant|primary applicant|customer name|customer|policyholder|policy holder|client name|name of insured)$/i],
 ['propertyAddress',/^(property address|property location|risk address|location address|insured location|dwelling address|residence premises|location of property|property|risk location|premises address)$/i],
 ['mailingAddress',/^(mailing address|mail address|billing address)$/i],
 ['policyType',/^(policy type|line of business|lob|product|program|policy form|form type|coverage type)$/i],
 ['effectiveDate',/^(effective date|policy effective date|eff\.? date|requested effective date|policy start date)$/i],
];
const cleanLabel=(value:string)=>value.replace(/\s+/g,' ').replace(/[:*]+\s*$/,'').trim();
function labelKey(label:string):FactKey|null{
 const clean=cleanLabel(label);if(!clean||clean.length>48||SENSITIVE.test(clean))return null;
 for(const [key,pattern] of LABELS)if(pattern.test(clean))return key;return null;
}
function validValue(key:FactKey,raw:string){
 const value=raw.replace(/\s+/g,' ').trim();if(!value||value.length>160||SENSITIVE.test(value))return '';
 if(/^(n\/a|na|none|unknown|pending|--+|select|choose|tbd)$/i.test(value))return '';
 if(key==='applicationNumber'||key==='quoteNumber'||key==='policyNumber'||key==='accountNumber'){const id=value.replace(/^#\s*/,'');return /^[A-Z0-9][A-Z0-9 -]{2,30}$/i.test(id)&&/\d/.test(id)?id:''}
 if(key==='customerName')return /^[\p{L}][\p{L} .,'&-]{1,90}$/u.test(value)&&value.split(' ').length<=10?value:'';
 if(key==='propertyAddress'||key==='mailingAddress')return /\d/.test(value)&&/\p{L}{2}/u.test(value)&&value.length<=140?value:'';
 if(key==='policyType')return policyTypeFrom(value)||(value.length<=40&&/^[\p{L}0-9 -]+$/u.test(value)?value:'');
 if(key==='effectiveDate')return /\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}|\d{4}-\d{2}-\d{2}|[A-Z][a-z]+ \d{1,2},? \d{4}/.test(value)?value:'';
 return value;
}

/** Reads labeled values from a carrier page. A label must be recognized exactly; free text is never mined for names. */
export function pageFacts(page:CarrierPage):Facts{
 const facts:Facts={};const from=page.title||safeHost(page.url)||'carrier page';
 const take=(label:string,value:string)=>{const key=labelKey(label);if(!key||facts[key])return;const clean=validValue(key,value);if(clean)facts[key]={value:clean,source:'carrier-page',from}};
 for(const pair of page.pairs||[])take(pair.label,pair.value);
 const lines=String(page.text||'').split(/\n+/).map(line=>line.replace(/\s+/g,' ').trim()).filter(Boolean).slice(0,4000);
 for(let index=0;index<lines.length;index++){
  const line=lines[index];const inline=line.match(/^([^:]{2,48}?)\s*:\s*(.+)$/);
  if(inline&&labelKey(inline[1]))take(inline[1],inline[2]);
  else if(labelKey(line)&&lines[index+1]&&!labelKey(lines[index+1]))take(line,lines[index+1]);
 }
 const carrier=carrierFromUrl(page.url)||carrierFromText(page.title||'');
 if(carrier)facts.carrier={value:carrier.name,source:'carrier-page',from:safeHost(page.url)||from};
 if(facts.policyType){const normalized=policyTypeFrom(facts.policyType.value);if(normalized)facts.policyType={...facts.policyType,value:normalized}}
 return facts;
}
function safeHost(value:string){try{return new URL(value).hostname}catch{return ''}}

const normalName=(value:string)=>value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z ]/g,' ').split(' ').filter(word=>word.length>1).sort().join(' ');
/** Finds the CRM client for the customer on the carrier page. Ambiguous matches return null. */
export function matchLead(facts:Facts,leads:CrmLead[]):CrmLead|null{
 const name=facts.customerName?.value;if(!name)return null;
 const target=normalName(name);if(!target)return null;
 const live=leads.filter(lead=>!lead.deletedAt);
 const exact=live.filter(lead=>normalName(lead.name)===target);if(exact.length===1)return exact[0];if(exact.length>1)return null;
 const words=target.split(' ');
 const partial=live.filter(lead=>{const own=normalName(lead.name).split(' ');return own.length>=2&&own.every(word=>words.includes(word))});
 return partial.length===1?partial[0]:null;
}

/** Combines carrier pages (most recent first wins), the request and the CRM client. Carrier pages outrank CRM. */
export function combineFacts({pages,request,lead}:{pages:CarrierPage[];request?:DocumentRequest|null;lead?:CrmLead|null}):Facts{
 const facts:Facts={};
 for(const page of [...pages].reverse()){const found=pageFacts(page);for(const key of Object.keys(found) as FactKey[])if(!facts[key])facts[key]=found[key]}
 if(!facts.carrier&&request?.carrierHint){const known=carrierFromText(request.carrierHint);facts.carrier={value:known?.name||request.carrierHint,source:'request',from:'your request'}}
 if(!facts.policyType&&request?.policyTypeHint)facts.policyType={value:request.policyTypeHint,source:'request',from:'your request'};
 if(lead){
  if(!facts.customerName&&lead.name)facts.customerName={value:lead.name,source:'crm',from:'Pacifica client'};
  if(!facts.policyType&&lead.product&&policyTypeFrom(lead.product))facts.policyType={value:policyTypeFrom(lead.product),source:'crm',from:'Pacifica client'};
 }
 return facts;
}

/** Details the document needs that were not found. Nothing here is ever filled in automatically. */
export function missingFacts(facts:Facts,request:DocumentRequest):FactKey[]{
 const needed:FactKey[]=['carrier','customerName'];
 if(!facts.applicationNumber&&!facts.policyNumber&&!facts.quoteNumber)needed.push('applicationNumber');
 if(request.kind==='underwriting-statement'&&/homeowners|condominium|renters|dwelling/i.test(facts.policyType?.value||request.policyTypeHint||''))needed.push('propertyAddress');
 return needed.filter(key=>!facts[key]);
}

export function agencyLines(profile:AgencyProfile){
 return [profile.agentName,profile.businessName,profile.businessAddress,profile.callbackNumber&&`Phone: ${profile.callbackNumber}`,profile.replyToEmail&&`Email: ${profile.replyToEmail}`].map(item=>String(item||'').trim()).filter(Boolean);
}
export function agencyMissing(profile:AgencyProfile){return (['agentName','businessName','callbackNumber','replyToEmail'] as const).filter(key=>!String(profile[key]||'').trim())}

function sentence(value:string){const text=value.trim().replace(/\s+/g,' ');if(!text)return '';return text[0].toUpperCase()+text.slice(1)+(/[.!?]$/.test(text)?'':'.')}
function lower(value:string){return value&&value[0]===value[0].toUpperCase()&&value[1]!==value[1]?.toUpperCase()?value[0].toLowerCase()+value.slice(1):value}

/** The owner's explanation, restated without adding facts. */
export function explanationParagraph(explanation:string){
 const text=explanation.trim();if(!text)return MISSING('What happened (your explanation)');
 return sentence(/^(the|our|my|they|he|she|we|i)\b/i.test(text)?`The applicant has advised our agency that ${lower(text)}`:text);
}

export function draftStatement({request,facts,profile,date=new Date(),body}:{request:DocumentRequest;facts:Facts;profile:AgencyProfile;date?:Date;body?:string}):StatementDocument{
 const value=(key:FactKey)=>facts[key]?.value||'';
 const carrier=value('carrier')||MISSING('Carrier');const customer=value('customerName')||MISSING('Customer name');
 const type=value('policyType');
 const references:ReferenceLine[]=[];
 const add=(key:FactKey,label=FACT_LABELS[key])=>{const fact=facts[key];references.push({key,label,value:fact?.value||MISSING(label),source:fact?.source||'missing'})};
 add('customerName','Applicant');
 if(facts.propertyAddress||missingFacts(facts,request).includes('propertyAddress'))add('propertyAddress');
 if(facts.policyType)add('policyType');
 if(facts.applicationNumber||(!facts.policyNumber&&!facts.quoteNumber))add('applicationNumber');
 if(facts.quoteNumber)add('quoteNumber');
 if(facts.policyNumber)add('policyNumber');
 if(facts.accountNumber)add('accountNumber');
 const application=type?`${type.toLowerCase()} application`:'application';
 const reference=facts.applicationNumber?` (application ${facts.applicationNumber.value})`:facts.policyNumber?` (policy ${facts.policyNumber.value})`:facts.quoteNumber?` (quote ${facts.quoteNumber.value})`:'';
 const paragraphs=[
  `This statement is provided to ${carrier} Underwriting regarding the ${application} for ${customer}${reference}.`,
  body?.trim()||explanationParagraph(request.explanation),
  'This statement reflects information the applicant provided to our agency. Please contact me if Underwriting needs anything further.',
 ];
 const signer=request.includeContact?agencyLines(profile):[profile.agentName,profile.businessName].map(item=>String(item||'').trim()).filter(Boolean);
 const isStatement=request.kind==='underwriting-statement';
 return {kind:request.kind,title:isStatement?'Underwriting Statement':'Letter of Explanation',date:date.toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric'}),
  recipient:`${carrier} Underwriting Department`,references,paragraphs,closing:'Sincerely,',signer:signer.length?signer:[MISSING('Agent name')],carrierName:carrier,customerName:customer};
}

export function unresolved(doc:StatementDocument){
 const text=[doc.title,doc.recipient,...doc.references.map(item=>item.value),...doc.paragraphs,...doc.signer].join('\n');
 return Array.from(new Set(Array.from(text.matchAll(MISSING_PATTERN),match=>match[1])));
}

/** True when the rewritten text adds no names, numbers, dates or places that the owner did not give. */
export function addsNoFacts(source:string,rewrite:string,allowed:string[]=[]){
 const digits=(value:string)=>(value.match(/\d[\d,./-]*/g)||[]).map(item=>item.replace(/[.,]$/,''));
 const known=new Set(digits(source+' '+allowed.join(' ')));
 if(digits(rewrite).some(item=>!known.has(item)))return false;
 const words=new Set((source+' '+allowed.join(' ')).toLowerCase().match(/[\p{L}']+/gu)||[]);
 const common=new Set(['the','a','an','applicant','applicants','insured','insureds','homeowner','homeowners','they','their','our','agency','underwriting','this','i','we','he','she','it','in','at','on','according','advised','has','have','had','that','as','because','and','to','of','for','with','did','not','was','were','be','been','by','them','these','those','its','his','her','would','rather','than','instead','who','which','reported','reports','stated','states','explained','explains','confirmed','following','order','avoid','having','so','from','any','all','additional','remaining','other','gave','given','away','rehome','rehomed','rehoming','placed','new','homes','home','owners']);
 const proper=rewrite.match(/(?<=[a-z,;:]\s)[A-Z][\p{L}'-]+/gu)||[];
 if(proper.some(word=>!words.has(word.toLowerCase())&&!common.has(word.toLowerCase())))return false;
 // Every content word must come from the owner's words or a short list of neutral connective words.
 const content=(rewrite.toLowerCase().match(/[\p{L}']{4,}/gu)||[]).filter(word=>!words.has(word)&&!common.has(word)&&!words.has(word.replace(/(s|ed|ing|ly)$/,''))&&!Array.from(words).some(known=>known.length>4&&(word.startsWith(known.slice(0,5)))));
 return content.length<=Math.max(4,Math.round(source.split(/\s+/).length*.35));
}

// ---------- PDF ----------
const HELVETICA=[278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const HELVETICA_BOLD=[278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
export function pdfText(value:string){
 return String(value).replace(/[‘’‛]/g,"'").replace(/[“”‟]/g,'"').replace(/[–—]/g,'-').replace(/…/g,'...').replace(/•/g,'-').replace(/ /g,' ').replace(/[\r\t]/g,' ').replace(/[^\n\x20-\x7E¡-ÿ]/g,'?');
}
function widthOf(text:string,size:number,bold=false){const table=bold?HELVETICA_BOLD:HELVETICA;let total=0;for(const char of text){const code=char.charCodeAt(0);total+=code>=32&&code<=126?table[code-32]:556}return total*size/1000}
export function wrapText(text:string,size:number,width:number,bold=false){
 const lines:string[]=[];
 for(const paragraph of pdfText(text).split('\n')){
  let line='';
  for(const word of paragraph.split(/ +/)){
   const next=line?line+' '+word:word;
   if(widthOf(next,size,bold)<=width){line=next;continue}
   if(line)lines.push(line);
   let rest=word;while(widthOf(rest,size,bold)>width){let cut=rest.length;while(cut>1&&widthOf(rest.slice(0,cut),size,bold)>width)cut--;lines.push(rest.slice(0,cut));rest=rest.slice(cut)}
   line=rest;
  }
  lines.push(line);
 }
 return lines;
}
const escapePdf=(value:string)=>value.replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)');

type Run={text:string;x:number;y:number;size:number;bold?:boolean;color?:[number,number,number]};
/** Renders the statement to a real PDF (Helvetica, US Letter). Refuses while placeholders remain. */
export function renderStatementPdf(doc:StatementDocument,brand:{name:string;accent?:[number,number,number]}={name:''}):Uint8Array{
 const open=unresolved(doc);if(open.length)throw new Error(`Fill in or remove: ${open.join(', ')}.`);
 const W=612,H=792,M=72,width=W-2*M,accent=brand.accent||[0.13,0.29,0.36];
 const pages:Array<{runs:Run[];rules:Array<[number,number,number,number]>}>=[];
 let page:{runs:Run[];rules:Array<[number,number,number,number]>}={runs:[],rules:[]},y=0;
 const header=()=>{page={runs:[],rules:[]};pages.push(page);y=H-M+18;
  const name=pdfText(brand.name||doc.signer[1]||doc.signer[0]||'');
  if(name)page.runs.push({text:name,x:M,y,size:13,bold:true,color:accent});
  page.rules.push([M,y-10,W-M,y-10]);y-=40};
 const ensure=(height:number)=>{if(y-height<M+24)header()};
 const write=(text:string,size=11,bold=false,gap=4,color?:[number,number,number])=>{for(const line of wrapText(text,size,width,bold)){ensure(size+gap);page.runs.push({text:line,x:M,y,size,bold,color});y-=size+gap}};
 header();
 write(doc.date,11);y-=10;
 write(doc.recipient,11,true);y-=12;
 write(doc.title.toUpperCase(),14,true,6,accent);y-=4;
 for(const item of doc.references){const label=pdfText(item.label+':');const labelWidth=Math.max(118,widthOf(label,10.5,true)+8);
  const lines=wrapText(item.value,10.5,width-labelWidth);ensure(14*lines.length);
  page.runs.push({text:label,x:M,y,size:10.5,bold:true});lines.forEach((line,index)=>page.runs.push({text:line,x:M+labelWidth,y:y-index*14,size:10.5}));y-=14*lines.length+2}
 y-=14;
 for(const paragraph of doc.paragraphs.filter(item=>item.trim())){write(paragraph,11,false,5);y-=10}
 y-=4;write(doc.closing,11);y-=30;
 doc.signer.map(line=>line.trim()).filter(Boolean).forEach((line,index)=>write(line,11,index===0));
 const objects:string[]=[];
 const add=(body:string)=>{objects.push(body);return objects.length};
 const catalog=add(''),pagesId=add(''),regular=add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'),bold=add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
 const kids:number[]=[];
 pages.forEach((item,index)=>{
  const footer=`Page ${index+1} of ${pages.length}`;
  const ops=[`${accent.join(' ')} RG 0.75 w`,...item.rules.map(([x1,y1,x2,y2])=>`${x1} ${y1} m ${x2} ${y2} l S`),
   ...item.runs.map(run=>`BT ${(run.color||[0.1,0.1,0.1]).join(' ')} rg /${run.bold?'F2':'F1'} ${run.size} Tf ${run.x.toFixed(2)} ${run.y.toFixed(2)} Td (${escapePdf(pdfText(run.text))}) Tj ET`),
   `BT 0.45 0.45 0.45 rg /F1 9 Tf ${(W-M-widthOf(footer,9)).toFixed(2)} ${M-30} Td (${footer}) Tj ET`].join('\n');
  const stream=add(`<< /Length ${ops.length} >>\nstream\n${ops}\nendstream`);
  kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${regular} 0 R /F2 ${bold} 0 R >> >> /Contents ${stream} 0 R >>`));
 });
 objects[catalog-1]=`<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
 objects[pagesId-1]=`<< /Type /Pages /Kids [${kids.map(id=>`${id} 0 R`).join(' ')}] /Count ${kids.length} >>`;
 const info=add(`<< /Title (${escapePdf(pdfText(`${doc.title} - ${doc.customerName}`))}) /Producer (Pacifica Doxa) >>`);
 let out='%PDF-1.4\n%âãÏÓ\n';const offsets:number[]=[];
 objects.forEach((body,index)=>{offsets.push(out.length);out+=`${index+1} 0 obj\n${body}\nendobj\n`});
 const xref=out.length;
 out+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n${offsets.map(offset=>String(offset).padStart(10,'0')+' 00000 n \n').join('')}trailer\n<< /Size ${objects.length+1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
 const bytes=new Uint8Array(out.length);for(let index=0;index<out.length;index++)bytes[index]=out.charCodeAt(index)&255;
 return bytes;
}

export function documentFileName(doc:StatementDocument,date=new Date()){
 const clean=(value:string)=>value.replace(/\[Missing:[^\]]*\]/g,'').normalize('NFKD').replace(/[^\w &.-]+/g,'').replace(/\s+/g,' ').trim().slice(0,50);
 return [doc.title,clean(doc.customerName),clean(doc.carrierName),date.toISOString().slice(0,10)].filter(Boolean).join(' - ')+'.pdf';
}

/** Short, plain-English list of the carrier links worth reading for missing details. Same site only. */
export function helpfulLinks(page:CarrierPage|null,missing:FactKey[]){
 if(!page?.links?.length||!missing.length)return [];
 let origin='';try{origin=new URL(page.url).origin}catch{return []}
 const wanted=/\b(summary|overview|applicant|insured|policy (info|information|details)|application|quote (summary|details)|dwelling|property|location|customer|account)\b/i;
 return page.links.filter(link=>{try{const url=new URL(link.href);return url.origin===origin&&url.protocol==='https:'&&wanted.test(link.text)&&url.href!==page.url&&!/logout|sign.?out|delete|cancel|submit|bind|purchase|pay/i.test(link.text+' '+url.pathname)}catch{return false}}).slice(0,4);
}
