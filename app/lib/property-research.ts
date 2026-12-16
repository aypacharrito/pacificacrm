import {amount,types,validDay,type Row} from './property-desk';
import type {Inputs} from './cove-paper';

// Whitelist derived facts. Never pass a record, address, document, contact or note to the model.
export function researchBrief(leads:Inputs[], buyers:Row[], day:string) {
 const days=(date:string)=>validDay(date)?(Date.parse(date)-Date.parse(day))/86400000:null;
 return JSON.stringify({
  day,homes:leads.slice(0,10).map((d,index)=>{
   const price=amount(d.quote);
   const inArea=buyers.filter(({data:b})=>b.consent==='yes'&&validDay(b.until)&&b.until>=day&&
    b.zips?.split(/[,\s]+/).includes(d.zip)&&(b.type==='Any'||b.type===d.type));
   return {
    number:index+1,type:types.includes(d.type)?d.type:'Residential',
    source:d.deadline?'court notice':'listing',daysUntilSaleOrObjection:days(d.deadline),
    daysSincePosting:validDay(d.posted)?-days(d.posted)!:null,
    referencePriceAvailable:!!price,matchingAreasAndTypes:inArea.length,
    budgetsCoveringReferencePlus5000:price?inArea.filter(({data:b})=>(amount(b.budget)||0)>=price+500000).length:null
   };
  })
 });
}