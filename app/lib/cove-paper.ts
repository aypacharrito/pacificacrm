import model from './cove-paper.json';
import type {Scan} from './paper-scan';

export function routeBot(text:string){
 const words=text.toLowerCase().match(/[a-záéíóúñü]+/g)??[];
 const terms=[...words,...words.slice(1).map((w,i)=>words[i]+'_'+w),'#'];
 if(!words.some(w=>model.vocab.includes(w)))return null;
 const scores=model.weights.map(row=>terms.reduce((sum,t)=>sum+(row[model.vocab.indexOf(t)]??0),0));
 return Math.abs(scores[0]-scores[1])<0.5?null:model.labels[Number(scores[1]>scores[0])];
}

export const market=['Buy ask','Sell bid','Matched units','Total fees ($)','Total slippage ($)','Emergency resale bid'];
export const house=['Purchase price','Expected resale','Repairs','Financing and holding','Purchase closing costs','Selling costs'];
export type Inputs=Record<string,string>;
export type Outcome={base:number;net:number;risk:number};
export const rounded=(n:number)=>Number(n.toFixed(6)) || 0;

export function simulate(property:boolean,values:string[]):Outcome|null{
 if(values.length!==6 || values.some(v=>!/^\d{1,8}(\.\d{1,8})?$/.test(v)))return null;
 const [buy,sell,a,b,c,d]=values.map(Number);
 if(!buy||!sell)return null;
 if(property){
  const basis=buy+a+b+c+d;
  return {base:rounded(basis),net:rounded(sell-basis),risk:rounded(sell*.95-basis)};
 }
 if(!a||!d||a*Math.max(buy,sell,d)>1e9)return null;
 const gross=(sell-buy)*a;
 return {base:rounded(gross),net:rounded(gross-b-c),risk:rounded((d-buy)*a-b-c)};
}

export function evaluate(property:boolean,row:Inputs){
 return simulate(property,(property?house:market).map(k=>row[k]||''));
}

// Save an immutable copy of the directions and depth along with the editable inputs.
// The immediate unwind uses a different sell price, so store its separate costs.
export function fromScan(scan:Scan):Inputs{
 const {buy,sell,units,fees,slip,risk}=scan.paths[0];
 return {
  name:'BTC/USD · '+buy.venue+' → '+sell.venue,
  source:[buy,sell].map(b=>b.venue+' '+new Date(b.at).toISOString()).join(' · '),
  ...Object.fromEntries(market.map((key,i)=>[key,[buy.ask,sell.bid,units,fees,slip,buy.bid][i].toFixed(8)])),
  snapshot:JSON.stringify(scan),scanRisk:String(rounded(risk))
 };
}

export function savedOutcome(property:boolean,row:Inputs){
 const result=evaluate(property,row);
 if(!property && result && row.snapshot && row.scanRisk && Number.isFinite(Number(row.scanRisk)))
  return {...result,risk:Number(row.scanRisk)};
 return result;
}

export function diagnostics(){
 const marketTest=simulate(false,['100','102','2','1','2','98']);
 const propertyTest=simulate(true,['100000','120000','5000','3000','2000','6000']);
 return [
  {name:'Cove1 routing',ok:routeBot('net fees')==='Spread'&&routeBot('one leg fails')==='Fill risk'&&!routeBot('hello')},
  {name:'Spread bot',ok:marketTest?.net===1 && marketTest.base===4},
  {name:'Missed fill',ok:marketTest?.risk===-7},
  {name:'Resale math',ok:propertyTest?.net===4000 && propertyTest.risk===-2000}
 ];
}
