export const fields=[
 ['price','Purchase price',400000],['rent','Monthly rent',3000],['cash','Cash available',100000],['rate','Annual interest %',6.5],
 ['close','Closing and prepaids %',3],['repair','Initial repairs',18000],['reserve','Cash reserve',15000],['aid','Confirmed closing help',0],
 ['vac','Vacancy %',5],['tax','Annual property tax',5000],['ins','Annual insurance',2400],['hoa','Monthly HOA',0],
 ['util','Monthly utilities',100],['maint','Monthly upkeep and replacements',300],['manage','Monthly management',200],
 ['mi','Monthly loan insurance and other debt',0],['hap','Confirmed monthly ownership subsidy',0]
] as const;
export type Assumptions=Record<string,string>;
export const example=():Assumptions=>Object.fromEntries(fields.map(([key,,v])=>[key,String(v)]));
export const deposits=[0,3,3.5,5,10,20,25,30,50,100];
export function investment(inputs:Assumptions,pct:number,own=false){
 const x:Record<string,number>={};
 for(const [key] of fields){
  const v=key==='hap'&&!own?'0':inputs[key]?.trim();
  if(!v||!/^\d{1,10}(?:\.\d{1,6})?$/.test(v)||Number(v)>1e9)return null;
  x[key]=Number(v);
 }
 if(!x.price||x.rate>100||x.close>100||x.vac>=100||!Number.isFinite(pct)||pct<0||pct>100)return null;
 const monthly=x.rate/1200;
 const factor=monthly?monthly/-Math.expm1(-360*Math.log1p(monthly)):1/360;
 const down=x.price*pct/100;
 const debt=(x.price-down)*factor+x.mi;
 const required=Math.max(0,down+x.price*x.close/100-x.aid)+x.repair+x.reserve;
 const costs=(x.tax+x.ins)/12+x.hoa+x.util+x.maint+x.manage;
 const rent=x.rent*(1-x.vac/100),unassisted=rent-costs-debt,net=unassisted+x.hap;
 return {pct,down,debt,costs,rent,required,net,unassisted,gap:Math.max(0,required-x.cash),
  stress:net-rent*.1-250,year:net*12-rent-10000,breakEven:Math.max(0,(costs+debt-x.hap)/(1-x.vac/100))};
}
