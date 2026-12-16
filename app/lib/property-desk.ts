import {estimateAssignment} from './assignment';
import {evaluate,house,type Inputs} from './cove-paper';

export const court='https://www.cacb.uscourts.gov/notice-of-sales';
export const pdfRoot='https://www.cacb.uscourts.gov/sites/cacb/files/documents/notice-of-sales/';
export const dayPT=(time=Date.now())=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(time);
export const hourPT=(time=Date.now())=>Number(new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',hour:'2-digit',hourCycle:'h23'}).format(time));
export function validDay(value:string){
 return /^\d{4}-\d\d-\d\d$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
}
export type Notice={file:string;date:string;posted:string};
export type Feed={at:number;cachedAt?:number;backup?:Inputs[];notices:Notice[];homes:Inputs[];courtOk:boolean;listings:'off'|'failed'|'ready'};
export const stages=['Research','Offer review','Under contract','Buyer review','Escrow','Closed','Passed'];
export const types=['House','Condo','Townhouse','Multi-family','Residential'];
export type Row={id:string;rev:number;data:Inputs;at:number;history:string[]};
export const amount=(value:string)=>/^\d{1,9}(\.\d{1,2})?$/.test(value)?Math.round(Number(value)*100):null;
export const closedNet=(d:Inputs)=>d.stage==='Closed'&&amount(d.received)!==null&&amount(d.spent)!==null?
 (amount(d.received)!-amount(d.spent)!)/100:0;
export function totals(rows:Row[],today:string){
 const deals=rows.filter(r=>r.data.kind==='deal'),closed=deals.filter(r=>r.data.stage==='Closed'&&r.data.closed===today);
 const open=deals.filter(r=>!['Passed','Closed'].includes(r.data.stage));
 const due=open.filter(r=>r.data.due&&r.data.due<=today).sort((a,b)=>a.data.due.localeCompare(b.data.due));
 const attempts=new Set(deals.filter(r=>r.data.attempt===today).map(r=>r.data.origin||r.data.name.trim().toLowerCase())).size;
 return {open,due,closed,attempts,net:closed.reduce((sum,r)=>sum+Math.round(closedNet(r.data)*100),0)/100};
}
export const businessBuyers=[
 {name:'Urban Street Ventures',region:'Southern California',focus:'Renovation projects and apartments',url:'https://urbansv.com/about-us/',zip:/^9(0|1|2)/},
 {name:'Dottco',region:'Sacramento and Yuba City area',focus:'Residential rehabilitation',url:'https://dottcohomes.com/acquisitions',zip:/^95[689]/},
 {name:'Assemble Capital',region:'Selected Southern California markets',focus:'Infill and redevelopment sites',url:'https://assemble.capital/submit-a-deal.html',zip:/^9(0|1|20|21|26|27|31)/}
];
export function matchReason(d:Inputs,b:Inputs,today:string){
 if(b.consent!=='yes')return 'Contact paused';
 if(!validDay(b.until)||b.until<today)return 'Recheck funds and permission';
 if(!d.zip||!b.zips?.split(/[,\s]+/).includes(d.zip))return 'Outside ZIP list';
 if(b.type!=='Any'&&b.type!==d.type)return 'Different property type';
 if(!amount(d[house[1]]))return 'Add buyer price';
 if(!amount(b.budget)||amount(d[house[1]])!>amount(b.budget)!)return 'Above budget';
 return '';
}
export function assignmentFor(d:Inputs){
 return estimateAssignment({seller:d[house[0]]||'',buyer:d[house[1]]||'',costs:d.assignmentCosts||'',target:'5000'});
}
function terms(d:Inputs,today:string){
 if(!d.name?.trim()||!/^9[0-6]\d{3}$/.test(d.zip)||!types.includes(d.type))return 'Confirm the property, type and California ZIP.';
 if(!d.source?.trim()||d.checked!==today||d.available!=='yes')return 'Check availability, investor eligibility and deadlines at the source today.';
 if(d.deadline&&(!validDay(d.deadline)||d.deadline<=today))return 'Recheck the notice date. Record an updated deadline before advancing.';
 if(d.strategy==='Assignment'){
  if(!d.comps?.trim()||!amount(d[house[0]])||!amount(d[house[1]])||amount(d.assignmentCosts)===null)return 'Add price evidence, seller price, buyer total and direct costs.';
  if(d.stage!=='Offer review'&&(!d.evidence?.trim()||d.signed!=='yes'))return 'Confirm the signed agreement, deadlines and assignment terms.';
  return '';
 }
 if(!d.comps?.trim()||house.some(k=>amount(d[k])===null)||!evaluate(true,d))return 'Add dated closed sales and complete all costs.';
 return '';
}
export function hold(d:Inputs,rows:Row[],today:string){
 const reason=terms(d,today);
 if(reason)return reason;
 if(d.rights!=='yes'||!d.evidence?.trim())return 'Verify title or contract rights, restrictions and authority to market with a qualified professional.';
 const buyer=rows.find(r=>r.id===d.buyer&&r.data.kind==='buyer');
 if(!buyer)return 'Choose a verified investor.';
 if(d.strategy==='Assignment'&&d.approval!=='yes')return 'Verify seller consent for this investor, fee disclosures and your continuing obligations.';
 return matchReason(d,buyer.data,today);
}
export function issue(d:Inputs,rows:Row[],today:string){
 if(d.kind==='settings')return ['1','2','10'].includes(d.limit)?'':'Select 1, 2 or 10.';
 if(!d.name?.trim())return 'Enter a name or property address.';
 if(d.kind==='buyer'){
  if(d.consent!=='yes')return '';
  if(!d.zips?.trim()||!d.zips.trim().split(/[,\s]+/).every(x=>/^9[0-6]\d{3}$/.test(x))||!amount(d.budget)||!['Any',...types].includes(d.type)||
    !d.channel?.trim()||!validDay(d.until)||d.until<today)return 'Add ZIPs, type, budget, contact method and a current verification expiry.';
  return '';
 }
 if(d.kind!=='deal'||!stages.includes(d.stage))return 'Check the deal stage.';
 if(d.attempt&&(!validDay(d.attempt)||d.attempt>today||!d.callRef?.trim()))return 'Check the call date and permission reference.';
 if(d.due&&!validDay(d.due))return 'Check the follow-up date.';
 if(d.stage==='Closed'){
  if(!validDay(d.closed)||d.closed>today||!d.receipt?.trim()||amount(d.received)===null||amount(d.spent)===null)return 'Enter the closing date, settlement reference, actual proceeds and all actual costs.';
 }else if(['Offer review','Under contract','Buyer review','Escrow'].includes(d.stage)){
  return ['Offer review','Under contract'].includes(d.stage)?terms(d,today):hold(d,rows,today);
 }
 return '';
}
// Only take a residential description tied to the property. Never infer it from an attorney or hearing address.
export function residence(text:string,notice:Notice):Inputs|null{
 const t=text.replace(/\s+/g,' ');
 if(/agricultural|vacant land|commercial property|fractional|undivided|\d+\s*%\s*(?:ownership\s*)?interest|sale (?:is )?cancell?ed/i.test(t))return null;
 const match=t.match(/\b(residential (?:real property|property|condominium|real estate)|single[- ]family (?:home|residence|dwelling)|residence|condominium)\s+(?:commonly known as|located at|at|known as|with (?:a |the )?street address of)[: ]+(\d{1,6} [\w .#,'’/-]{4,105}?,\s*(?:California|CA),?\s*(9[0-6]\d{3}))\b/i);
 if(!match)return null;
 const price=t.match(/(?:sales? price (?:of|is)|proposed (?:purchase |sale )?price\s*:)\s*\$\s*([\d,]+(?:\.\d{2})?)/i)?.[1]?.replace(/,/g,'');
 return {kind:'deal',stage:'Research',name:match[2],zip:match[3],type:/condo/i.test(match[1])?'Condo':/single/i.test(match[1])?'House':'Residential',
  origin:notice.file,source:pdfRoot+notice.file,deadline:notice.date,posted:notice.posted,quote:price&&amount(price)?price:''};
}
export function daily(homes:Inputs[],rows:Row[],today:string,limit:number){
 const count=limit===1||limit===2?limit:10;
 const known=new Set(rows.filter(r=>r.data.kind==='deal'&&r.data.picked!==today).flatMap(r=>[r.data.origin,r.data.name?.toLowerCase().trim()]).filter(Boolean));
 const byName=new Map<string,Inputs>(),origins=new Set<string>();
 for(const d of homes){
  const key=d.name.trim().toLowerCase();
  if(!origins.has(d.origin)&&!known.has(d.origin)&&!known.has(key)&&(!d.deadline||d.deadline>today)&&!byName.has(key)){byName.set(key,d);origins.add(d.origin)}
 }
 const list=[...byName.values()].sort((a,b)=>a.origin.localeCompare(b.origin));
 const start=(Date.parse(today)/86400000*(count===10?10:2))%Math.max(list.length,1);
 return list.slice(start).concat(list.slice(0,start)).slice(0,count)
  .filter(d=>!rows.some(r=>r.data.kind==='deal'&&(r.data.origin===d.origin||r.data.name.trim().toLowerCase()===d.name.trim().toLowerCase())));
}
