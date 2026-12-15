export type Entry={id:string;kind:'fee'|'payment';amount:number;description:string;at:string;voided?:string};
export type Ledger={entries:Entry[];plan?:{first:string;monthly:number;baseline:number}};
export type Branding={recipient:string;link:string;logo:string};
export type Statement={revision:string;ledger:Ledger;branding:Branding};
export type BillingAction=
 |{action:'entry';kind:Entry['kind'];description:string;amount:number}
 |{action:'void';id:string}
 |{action:'plan';first:string;monthly:number}
 |{action:'end'}
 |{action:'branding';branding:Branding};
export const money=(cents:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
export function cents(v:string){
 const m=/^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(v.trim());
 return m?Number(m[1])*100+Number((m[2]||'').padEnd(2,'0')):NaN;
}
export function monthDate(first:string,offset:number){
 const [year,month,day]=first.split('-').map(Number);
 return new Date(Date.UTC(year,month-1+offset,Math.min(day,new Date(Date.UTC(year,month+offset,0)).getUTCDate()))).toISOString().slice(0,10);
}
export function totals(ledger:Ledger){
 let fees=0,paid=0;
 for(const entry of ledger.entries)if(!entry.voided){if(entry.kind==='payment')paid+=entry.amount;else fees+=entry.amount}
 const balance=fees-paid,p=ledger.plan;
 if(!p||balance<=0)return {fees,paid,balance,next:null};
 const credited=Math.max(0,paid-p.baseline),remaining=p.monthly-credited%p.monthly;
 return {fees,paid,balance,next:{day:monthDate(p.first,Math.floor(credited/p.monthly)),amount:Math.min(balance,remaining)}};
}
function check(ok:unknown,msg:string){if(!ok)throw Error(msg)}
export function changeStatement(state:Statement,change:BillingAction,now:string,id:string):Statement{
 const copy=structuredClone(state),book=copy.ledger,{paid,balance}=totals(book);
 const valid=(n:number)=>Number.isSafeInteger(n)&&n>0&&n<=999999999;
 switch(change.action){
  case 'entry':{
   const {kind,amount,description}=change;
   check(valid(amount)&&['fee','payment'].includes(kind),'Enter a positive amount in dollars and cents.');
   check(typeof description==='string'&&description.trim()&&description.trim().length<=100,'Add a short description.');
   if(kind==='payment')check(amount<=balance,'Payment exceeds the outstanding amount.');
   book.entries.unshift({id,kind,amount,description:description.trim(),at:now});break;
  }
  case 'void':{
   const item=book.entries.find(e=>e.id===change.id&&!e.voided);
   if(!item)throw Error('Entry unavailable.');
   item.voided=now;
   check(totals(book).balance>=0,'Correct the matching payment first.');
   if(item.kind==='payment'&&book.plan&&totals(book).paid<book.plan.baseline)delete book.plan;
   break;
  }
  case 'plan':{
   const {first,monthly}=change;
   check(typeof first==='string'&&/^20\d\d-\d\d-\d\d$/.test(first)&&monthDate(first,0)===first,'Choose a valid first due date.');
   check(valid(monthly)&&monthly<=balance&&Math.ceil(balance/monthly)<=600,'Choose an installment that covers the balance within 600 months.');
   book.plan={first,monthly,baseline:paid};break;
  }
  case 'end':delete book.plan;break;
  case 'branding':{
   const {recipient,link,logo}=change.branding;
   check(typeof recipient==='string'&&recipient.length<=140&&!/[\r\n]/.test(recipient),'Check the Zelle recipient.');
   check(typeof link==='string'&&link.length<1500&&(!link||/^https:\/\/(?:enroll\.|www\.)?zellepay\.com\/[^\s\\]*$/i.test(link)),'Use the exact HTTPS link issued by Zelle, or leave it blank.');
   check(typeof logo==='string'&&logo.length<=135000&&(!logo||/^data:image\/(png|jpeg);base64,[a-z0-9+/]+=*$/i.test(logo)),'Choose a PNG or JPEG under 98 KB.');
   copy.branding={recipient:recipient.trim(),link,logo};break;
  }
  default:throw Error('Unknown billing action.');
 }
 if(totals(book).balance===0)delete book.plan;
 copy.revision=id;
 return copy;
}
export function reminder(client:string,office:string,statement:Statement,letter:boolean){
 const {balance,next}=totals(statement.ledger),{recipient,link}=statement.branding;
 const date=next?new Date(next.day+'T12:00:00').toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric'}):'';
 const due=next?' Your next installment of '+money(next.amount)+' is due on '+date+'.':'';
 const pay=[recipient?'Zelle recipient: '+recipient:'',link].filter(Boolean).join(' · ');
 return ['Hello '+client+',','Your outstanding balance with '+office+' is '+money(balance)+'.'+due,pay,'If you have already paid or have questions, please contact our office.','Thank you, '+office].filter(Boolean).join(letter?'\n\n':' ');
}
