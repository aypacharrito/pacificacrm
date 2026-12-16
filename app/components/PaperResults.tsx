import {useDeveloperTools} from './DeveloperTools';
import type {Outcome,Inputs} from '../lib/cove-paper';
import {savedOutcome} from '../lib/cove-paper';
import type {Scan} from '../lib/paper-scan';
import s from './PaperDesk.module.css';

const money=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
const precise=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:6});
export const usd=(v:number)=>Math.abs(v)<0.01 && v!==0?precise.format(v):money.format(v);
export const stamp=(at:number)=>new Date(at).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit'});
const tone=(v:number)=>v>0?s.gain:v<0?s.loss:'';

export function Bars({result,property,focus}:{result:Outcome;property:boolean;focus:string|null}){
 const {base,net,risk}=result;
 const rows:[string,number][] = property ?
  [['Estimated net',net],['Resale down 5%',risk]] :
  [['Gross spread',base],['Fees + slippage',net-base],['Paired net',net],['Missed sell',risk]];
 if(focus==='Fill risk')rows.unshift(rows.pop()!);
 const max=Math.max(0.000001,...rows.map(([,v])=>Math.abs(v)));
 return <div className={s.plot}>
  {rows.map(([label,v])=><div className={s.metric} key={label}>
   <span>{label}</span>
   <div className={s.track} aria-hidden="true"><i className={tone(v)} style={{
    width:Math.abs(v)/max*50+'%',left:(50+Math.min(0,v)/max*50)+'%'
   }}/></div>
   <strong className={tone(v)}>{usd(v)}</strong>
  </div>)}
 </div>;
}

export function QuoteTable({scan}:{scan:Scan}){
 return <div className={s.quotes}>
  <div><span>Buy → Sell</span><span>BTC size</span><span>Net</span></div>
  {scan.paths.map(p=><div key={p.buy.venue}>
   <span>{p.buy.venue} → {p.sell.venue}</span><span>{p.units.toFixed(8)}</span><strong className={tone(p.net)}>{usd(p.net)}</strong>
  </div>)}
  <small>Best modeled net shown above. Ask {usd(scan.paths[0].buy.ask)} · bid {usd(scan.paths[0].sell.bid)}. Both legs and the unwind are capped at displayed size.</small>
 </div>;
}

type Row={id:string;at:number;data:Inputs};
export function History({records,property,load,busy,storage}:{records:Row[];property:boolean;load:(data:Inputs)=>void;busy:boolean;storage:string}){
 const developerTools=useDeveloperTools();
 const items=records.map(r=>({...r,result:savedOutcome(property,r.data)})).sort((a,b)=>b.at-a.at);
 const recent=items.filter(r=>r.result).slice(0,16).reverse();
 const peak=Math.max(0.000001,...recent.map(r=>Math.abs(r.result!.net)));
 return <section>
  <header><h2>{property?'Saved properties':'Scan journal'}</h2><span className={s.subtle}>{storage||items.length+' saved'}</span></header>
  {items.length===0?<p>{storage||<>Save a snapshot to compare estimated net results here.{developerTools&&' Local tests are excluded.'}</>}</p>:<>
   <p>Last save {stamp(items[0].at)} · {recent.filter(r=>r.result!.net>0).length} of {recent.length} recent estimates above zero</p>
   <div className={s.history} aria-label="Estimated net by save time, oldest to newest">
    {recent.map(({id,data,at,result})=>{
     const value=result!.net, pct=Math.abs(value)/peak*48;
     const label=data.name+' · '+stamp(at)+' · '+usd(value);
     return <button key={id} disabled={busy} title={label} aria-label={label} onClick={()=>load(data)}>
       <i className={tone(value)} style={{height:'max(2px, '+pct+'%)',top:(value>0?50-pct:50)+'%'}}/>
     </button>;
    })}
   </div>
   <small>Each bar is one scenario, not cumulative profit. Select a bar to inspect its inputs.</small>
   <div className={s.list}>{items.map(({id,at,data,result})=>
    <button key={id} disabled={busy} onClick={()=>load(data)}>
     <span>{data.name}<small>{stamp(at)} · {data.snapshot?'Public snapshot':'Manual'}</small></span>
     {result?<strong className={tone(result.net)}>{usd(result.net)}</strong>:'Check inputs'}
    </button>)}</div>
  </>}
 </section>;
}
