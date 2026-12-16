'use client';
import {useState} from 'react';
import {deposits,example,fields,investment,type Assumptions} from '../lib/investment';
import css from './InstagramWorkspace.module.css';
import s from './PaperDesk.module.css';
import p from './PropertyDesk.module.css';

const fmt=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0});
const money=(n:number)=>fmt.format(Math.round(n)||0);
type Scenario={name:string;price:string};
type Props={home?:Scenario;seed?:Assumptions;back:()=>void;openAssignment:()=>void;remember:(inputs:Assumptions)=>void};
export default function InvestmentCalculator({home,seed,back,openAssignment,remember}:Props){
 const [x,set]=useState<Assumptions>(()=>seed||{...example(),...(home?{price:home.price}:{}),down:'20',use:'rental'});
 const update=(data:Assumptions)=>{set(data);remember(data)};
 const own=x.use==='own',down=Number(x.down),a=investment(x,down,own);
 const metrics=a&&[['Cash needed incl. reserve',a.required],['Funding gap',a.gap],['Monthly debt and loan insurance',a.debt],['Monthly operating costs',a.costs],['Rent after vacancy',a.rent],['Gross break-even rent',a.breakEven],...(own?[['Without subsidy',a.unassisted]]:[])] as [string,number][];
 return <div className={css.grid} data-cove-page-label="Rental calculator">
  <div className={s.stack}>
   <section className={s.overview} aria-live="polite">
    <header><div className={s.kicker}>Rental calculator · USD</div><div><button onClick={openAssignment}>Back to assignment</button><button onClick={back}>Back to properties</button></div></header>
    <h2>{home?.name||'Example property'}</h2>
    <p>{home?'The initial price comes from this prospect. Verify the price and replace the example assumptions.':'Illustrative inputs · adjust the assumptions to model a property.'}</p>
    {a&&metrics?<><div className={s.total}><strong className={a.net<0?s.loss:s.gain}>{money(a.net)}</strong><span>{own?'Monthly balance before wages':'Monthly rental cash flow'}</span></div>
     <dl className={css.metrics}>{metrics.map(([label,value])=><div key={label} style={{display:'contents'}}><dt>{label}</dt><dd>{money(value)}</dd></div>)}</dl>
     <h3>Downside</h3><p>Rent down 10% and expenses up $250 · <b className={a.stress<0?s.loss:s.gain}>{money(a.stress)}/mo</b></p>
     <small>Separate first-year test · {money(a.year)} with an extra month of lost effective rent and a $10,000 repair.</small>
    </>:<p role="alert">Enter all amounts. Use a positive price, 0–100% for interest and closing costs, and under 100% vacancy.</p>}
   </section>
   {a&&<section><h2>Compare down payments</h2><p>Choose a row to update the full calculation.</p>
    <div className={p.compare}><div><span>Down</span><span>Cash needed</span><span>Per month</span></div>
    {deposits.map(pct=>{
     const v=investment(x,pct,own)!;
     return <button key={pct} aria-pressed={pct===down} onClick={()=>update({...x,down:String(pct)})}>
      <span>{pct}%</span><span>{money(v.required)}<i style={{width:(v.required/Math.max(1,investment(x,100,own)!.required)*100)+'%'}}/></span>
      <span className={v.net<0?s.loss:s.gain}>{money(v.net)}</span>
     </button>
    })}
    </div>
   </section>}
  </div>
  <div className={s.stack}>
   <section><header><h2>Financing</h2><button onClick={()=>update({...example(),...(home?{price:home.price}:{}),use:'rental',down:'20'})}>Reset inputs</button></header>
    <div className={css.fields}>
     <label>Use<select value={x.use} onChange={e=>update({...x,use:e.target.value})}><option value="rental">Investment rental</option><option value="own">My primary home</option></select></label>
     <label>Down payment<select data-cove-field="Down payment" value={x.down} onChange={e=>update({...x,down:e.target.value})}>{deposits.map(n=><option value={n} key={n}>{n===100?'100% · Cash':n+'%'}</option>)}</select></label>
     {fields.filter(([key])=>own||key!=='hap').map(([key,label])=><label key={key}>{label}<input data-cove-field={label} inputMode="decimal" maxLength={16} value={x[key]} onChange={e=>update({...x,[key]:e.target.value})}/></label>)}
    </div>
    <small>30-year fixed loan. Down payment choices are scenarios, subject to eligibility. Closing help is capped at down payment plus closing costs. Include debt payments on any repayable help.</small>
    <small>{own?'Count only rent from other rentable units and confirmed assistance.':'Include any voucher payment once in total monthly rent.'} Figures exclude sale costs and income taxes. Scenario edits stay in this tab.</small>
   </section>
  </div>
 </div>
}
