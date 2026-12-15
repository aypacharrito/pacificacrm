// Offline paper lab. All prices and balances are in cents, quantities in satoshis.
type Bar={day:string;open:number;close:number;volume:number};
type Rule={id:string;name:string;days:number;when:string;test:(bars:Bar[],i:number)=>boolean};
const mean=(a:number[])=>a.reduce((n,x)=>n+x,0)/a.length;
function deviation(a:number[]){
 const m=mean(a);
 return Math.sqrt(mean(a.map(x=>(x-m)**2)));
}
const closes=(b:Bar[],i:number,n:number)=>b.slice(i-n+1,i+1).map(x=>x.close);
const ma=(b:Bar[],i:number,n:number)=>mean(closes(b,i,n));
const vol=(b:Bar[],i:number,n:number)=>deviation(closes(b,i,n).map((x,k)=>x/b[i-n+k].close-1));
const high=(b:Bar[],i:number,n:number)=>Math.max(...closes(b,i-1,n));
export const bots:Rule[]=[
 {id:'S1',name:'Five-day high',days:1,when:'Close above the prior 5 closes',test:(b,i)=>b[i].close>high(b,i,5)},
 {id:'S2',name:'Dip reversal',days:2,when:'Daily drop greater than 3%',test:(b,i)=>b[i].close<b[i-1].close*.97},
 {id:'S3',name:'Fast crossover',days:3,when:'3-day mean crosses above 10-day mean',test:(b,i)=>ma(b,i,3)>ma(b,i,10)&&ma(b,i-1,3)<=ma(b,i-1,10)},
 {id:'S4',name:'Band reversal',days:4,when:'Close more than 2 standard deviations below the 20-day mean',test:(b,i)=>b[i].close<ma(b,i,20)-2*deviation(closes(b,i,20))},
 {id:'S5',name:'Quiet momentum',days:5,when:'5-day gain with 5-day volatility below 20-day volatility',test:(b,i)=>b[i].close>b[i-5].close&&vol(b,i,5)<vol(b,i,20)},
 {id:'L1',name:'Slow trend',days:90,when:'50-day mean above 200-day mean',test:(b,i)=>ma(b,i,50)>ma(b,i,200)},
 {id:'L2',name:'Quarterly high',days:60,when:'Close above the prior 90 closes',test:(b,i)=>b[i].close>high(b,i,90)},
 {id:'L3',name:'Six-month strength',days:180,when:'Positive 180-day return',test:(b,i)=>b[i].close>b[i-180].close},
 {id:'L4',name:'Drawdown recovery',days:45,when:'20% off a 180-day high and above the 20-day mean',test:(b,i)=>b[i].close<=.8*high(b,i,180)&&b[i].close>ma(b,i,20)},
 {id:'L5',name:'Calm trend',days:120,when:'Above 100-day mean with 30-day daily volatility below 4%',test:(b,i)=>b[i].close>ma(b,i,100)&&vol(b,i,30)<.04}
];
const DAY=86400000,SAT=1e8;
export function parseDaily(csv:string){
 const lines=csv.trim().split(/\r?\n/);
 const start=lines.findIndex(l=>/^unix,date,symbol,open,high,low,close,volume btc,/i.test(l.trim()));
 if(start<0)throw Error('Choose a Bitstamp BTC/USD daily CSV with UTC dates, OHLC and BTC volume.');
 const b:Bar[]=[];
 for(const line of lines.slice(start+1)){
  const [unix,date,symbol,o,h,l,c,v]=line.split(',');
  if(!date||!/^\d{4}-\d\d-\d\d( 00:00:00)?$/.test(date))throw Error('Invalid daily date.');
  const day=date.slice(0,10);
  if(day<'2017-01-01'||day>'2025-12-31')continue;
  const ts=Date.parse(day);
  if(!Number.isFinite(ts)||new Date(ts).toISOString().slice(0,10)!==day||Number(unix)*1000!==ts||symbol!=='BTC/USD')
   throw Error('Check BTC/USD and UTC timestamps at '+day);
  if(![o,h,l,c,v].every(x=>/^\d+(\.\d+)?$/.test(x)&&Number.isFinite(+x)&&+x>0)||
   +l>Math.min(+o,+c)||+h<Math.max(+o,+c)||+h>10000000||+l<1)
   throw Error('Missing volume or invalid OHLC at '+day);
  b.push({day,open:Math.round(+o*100),close:Math.round(+c*100),volume:+v});
 }
 if(b[0]?.day>b[1]?.day)b.reverse();
 if(b.length!==3287||b.some((x,i)=>Date.parse(x.day)!==Date.UTC(2017,0,1)+i*DAY))
  throw Error('Expected every UTC day of 2017–2025 exactly once, in order. Check gaps and duplicates.');
 return b;
}
type Event={id:string;day:string;signal:string;side:'in'|'out';reference:number;fill:number;sats:number;gross:number;fee:number;cash:number;position:number};
export function replay(b:Bar[],first:number,last:number,rule:Rule,slip=5){
 if(first<201||last>=b.length||last<=first||![5,15].includes(slip))throw Error('Invalid test window or slippage.');
 const events:Event[]=[],trades:number[]=[],curve:number[]=[];
 let cash=5000,position=0,peak=cash,drawdown=0,exit=-1,starting=cash,exposed=0,fees=0,slippage=0,blocked=0;
 const value=(q:number,price:number)=>Math.round(q*price/SAT);
 const fee=(n:number)=>Math.ceil(n*40/10000);
 for(let i=first;i<=last;i++){
  const {day,open,close}=b[i];
  const sell=i===exit;
  if(sell||(!position&&rule.test(b,i-1))){
   if(!sell&&i+rule.days>last){blocked++}
   else{
    const fill=sell?Math.floor(open*(10000-slip)/10000):Math.ceil(open*(10000+slip)/10000);
    const available=Math.floor(cash*10000/10040);
    const qty=sell?position:Math.floor(available*SAT/fill);
    if(!Number.isSafeInteger(qty*fill))throw Error('Balance too large for cent accounting.');
    const gross=value(qty,fill),charge=fee(gross);
    if(!sell&&(gross<1||qty/SAT>b[i-1].volume*.0001)){
     blocked++;
    }else{
     if(!sell){starting=cash;exit=i+rule.days}
     cash+=(sell?gross:-gross)-charge;
     fees+=charge;slippage+=Math.abs(value(qty,open)-gross);
     position+=sell?-qty:qty;
     if(cash<0||position<0||!Number.isSafeInteger(cash)||sell&&position!==0)throw Error('Ledger failed.');
     events.push({id:[b[first].day,rule.id,slip,day,sell?'out':'in'].join('/'),day,signal:b[sell?i-rule.days-1:i-1].day,side:sell?'out':'in',reference:open,fill,sats:qty,gross,fee:charge,cash,position});
     if(sell)trades.push(cash-starting);
    }
   }
  }
  if(position)exposed++;
  const equity=cash+value(position,close);
  peak=Math.max(peak,equity);
  drawdown=Math.max(drawdown,(peak-equity)/peak);curve.push(equity);
 }
 if(position||trades.reduce((a,x)=>a+x,5000)!==cash||events.length!==2*trades.length)throw Error('Unreconciled ledger.');
 return {events,curve,net:cash-5000,count:trades.length,wins:trades.filter(x=>x>0).length,
  worst:trades.length?Math.min(...trades):null,drawdown,fees,slippage,blocked,exposed};
}
export function runTen(csv:string){
 const b=parseDaily(csv);
 return [['2018-01-01','2021-12-31'],['2023-01-01','2025-12-31']].map(([start,end])=>{
  const first=b.findIndex(x=>x.day===start),last=b.findIndex(x=>x.day===end);
  const baseline=replay(b,first,last,{id:'BH',name:'Hold',when:'Always',days:last-first,test:()=>true});
  const rows=bots.map(rule=>{
   const result=replay(b,first,last,rule),stress=replay(b,first,last,rule,15);
   const reasons=[];
   if(result.count<30)reasons.push('under 30 trades');
   if(result.net<=0)reasons.push('no gain over cash');
   if(result.net<=baseline.net)reasons.push('did not beat holding');
   if(result.drawdown>.30)reasons.push('drawdown over 30%');
   if(stress.net<=0)reasons.push('nonpositive stress result');
   return {id:rule.id,name:rule.name,days:rule.days,when:rule.when,result,stress,reasons};
  });
  return {start,end,baseline,rows};
 });
}
export type TenReport=ReturnType<typeof runTen>;
