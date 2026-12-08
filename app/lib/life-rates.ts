/** Exact matches only. Rates are monthly, in cents, inclusive of policy fees.
 * Operators load only approved and dated carrier rows (see README).
 * The table stays on the server. No external requests or interpolation. */
import type {LifeFields} from './auto-worksheet';
export type RateRow={carrier:string;plan:string;reference:string;from:string;through:string;state:string;product:string;sex:string;nicotine:string;age:number;ageBasis:'last'|'nearest';tier:string;benefit:string;term:string;returnOfPremium:string;face:number;monthlyCents:number;assumption:string};
const iso=(s:unknown):s is string=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&new Date(s+'T12:00Z').toJSON()?.slice(0,10)===s;
const text=(s:unknown)=>typeof s==='string'&&s.trim().length>0&&s.length<=240;
export function approvedRows(raw:string|undefined):RateRow[]{
  if(!raw?.trim())return [];
  const data=JSON.parse(raw);
  if(!Array.isArray(data)||!data.every(r=>r&&[r.carrier,r.plan,r.reference,r.assumption,r.tier].every(text)
    &&iso(r.from)&&iso(r.through)&&r.from<=r.through&&/^[A-Z]{2}$/.test(r.state)
    &&['Final expense','Term life'].includes(r.product)&&['Male','Female'].includes(r.sex)&&['Yes','No'].includes(r.nicotine)
    &&Number.isInteger(r.age)&&r.age>=0&&r.age<=120&&['last','nearest'].includes(r.ageBasis)
    &&(r.product==='Term life'?r.benefit===''&&['10','15','20','25','30'].includes(r.term)&&['Yes','No'].includes(r.returnOfPremium):['Level','Graded','Modified'].includes(r.benefit)&&r.term===''&&r.returnOfPremium==='')
    &&Number.isSafeInteger(r.face)&&r.face>0&&Number.isSafeInteger(r.monthlyCents)&&r.monthlyCents>0)){
    throw Error('Invalid approved Life rate table.');
  }
  return data;
}
function insuranceAge(birth:string,on:string,basis:RateRow['ageBasis']){
  const [by,bm,bd]=birth.split('-').map(Number),[ty]=on.split('-').map(Number);
  const birthday=(year:number)=>new Date(Date.UTC(year,bm-1,bd));
  const day=new Date(on+'T00:00Z');
  const lastYear=+birthday(ty)>+day?ty-1:ty;
  if(basis==='last')return lastYear-by;
  // The table's nearest-birthday convention uses six calendar months before the next birthday.
  const next=birthday(lastYear+1);
  const boundaryDay=Math.min(next.getUTCDate(),new Date(Date.UTC(next.getUTCFullYear(),next.getUTCMonth()-5,0)).getUTCDate());
  const boundary=Date.UTC(next.getUTCFullYear(),next.getUTCMonth()-6,boundaryDay);
  return lastYear-by+(+day>=boundary?1:0);
}
export function compareLifeRates(life:LifeFields,rows:RateRow[],on:string){
  if(!iso(life.birthDate)||life.birthDate>on||!life.state||!life.sex||!life.nicotine||!life.tier||(life.product==='Final expense'&&!life.benefit)
    ||(life.product==='Term life'&&(!life.termLength||!life.returnOfPremium))
    ||!(life.amountBasis==='Face amount'?Number(life.faceAmount)>0:Number(life.premium)>0)){
    return {status:'incomplete',results:[]};
  }
  const matches=rows.filter(r=>r.from<=on&&on<=r.through&&r.product===life.product&&r.state===life.state&&r.sex===life.sex&&r.nicotine===life.nicotine
    &&r.benefit===life.benefit&&r.tier===life.tier&&r.term===life.termLength&&r.returnOfPremium===life.returnOfPremium&&insuranceAge(life.birthDate,on,r.ageBasis)===r.age
    &&(life.amountBasis==='Face amount'?r.face===Number(life.faceAmount):r.monthlyCents<=Math.round(Number(life.premium)*100)));
  matches.sort((a,b)=>life.amountBasis==='Face amount'?a.monthlyCents-b.monthlyCents:b.face-a.face||a.monthlyCents-b.monthlyCents);
  return {status:matches.length?'matched':'no-match',results:matches.map(({carrier,plan,reference,through,face,monthlyCents,assumption,tier})=>({carrier,plan,reference,through,face,monthlyCents,assumption,tier}))};
}
