'use client';

import {useRef,useState} from 'react';
import {paperCritique,paperTrade,usd,type PaperInputs} from '../lib/paper-trade';
import css from './InstagramWorkspace.module.css';

type Props={brief:string,records:Array<{id:string,data:PaperInputs,at:number}>,save:(data:PaperInputs)=>Promise<void>,ask:(prompt:string)=>Promise<string>};
const fields=[['symbol','Symbol'],['quantity','Whole shares'],['entry','Entry price ($)'],['exit','Exit price ($)'],['entryFee','Entry fees ($)'],['exitFee','Exit fees ($)']] as const;
function initial(brief:string):PaperInputs{
 return {symbol:'',quantity:'',entry:'',exit:'',entryFee:'0',exitFee:'0',side:'long',notes:brief.slice(0,400)};
}
function result(row:PaperInputs){
 try{return {value:paperTrade(row)}}catch(e){return {error:e instanceof Error?e.message:'Check the inputs.'}}
}
export default function TradingWorkspace({brief,records,save,ask}:Props){
 const [draft,set]=useState(()=>initial(brief)),[review,critique]=useState(''),[status,say]=useState(''),[busy,start]=useState('');
 const lock=useRef(false);
 const {value,error}=result(draft);
 function update(key:string,text:string){
  set({...draft,[key]:text});critique('');say('');
 }
 async function run(action:'review'|'save'){
  if(!value||lock.current)return;
  lock.current=true;start(action);say('');
  try{
   if(action==='review'){
    const response=await ask(paperCritique(draft));
    if(!response.trim())throw Error('Cove returned no review. The calculation is still available.');
    critique(response.trim().slice(0,1000));
   }else{
    await save({...draft,review});
    set(initial(''));critique('');say('Paper trade saved in your journal.');
   }
  }catch(e){say(e instanceof Error?e.message:'Unable to finish. Your draft is still here.')}
  finally{start('');lock.current=false}
 }
 const rows=records.map(r=>({...r,...result(r.data)})).sort((a,b)=>b.at-a.at);
 const total=rows.reduce((sum,r)=>sum+(r.value?.net??0),0);
 return <div className={css.page}>
  <div className={css.grid}>
   <section><h2>Paper trade</h2><p>Simulation only. Enter your own prices. No orders are placed.</p>
    <form onSubmit={e=>{e.preventDefault();void run('save')}}>
     <fieldset disabled={!!busy}>
      <div className={css.segment} aria-label="Trade direction">{['long','short'].map(side=><button type="button" aria-pressed={draft.side===side} key={side} className={draft.side===side?css.primary:''} onClick={()=>update('side',side)}>{side==='long'?'Long':'Short'}</button>)}</div>
      <div className={css.fields}>{fields.map(([key,label])=><label key={key}>{label}
       <input data-cove-field={label} required inputMode={key==='symbol'?'text':key==='quantity'?'numeric':'decimal'} maxLength={key==='symbol'?15:11} placeholder={key==="symbol"?"Ticker":key==="quantity"?"Shares":"0.00"} value={draft[key]} onChange={e=>update(key,key==='symbol'?e.target.value.toUpperCase():e.target.value)}/>
      </label>)}</div>
      <label>Observations<textarea rows={3} maxLength={400} value={draft.notes} onChange={e=>update('notes',e.target.value)} placeholder="What evidence would challenge this idea?"/></label>
      {value?<div aria-live="polite"><h2>Net P&amp;L {usd(value.net)}</h2>
       <p>Gross {usd(value.gross)} − fees {usd(value.fees)} = {usd(value.net)}</p></div>:<p>{draft.quantity||draft.entry||draft.exit?error:""}</p>}
      <p>{draft.side==='long'?'Exit minus entry':'Entry minus exit'} × shares, less both fees. Include slippage and borrowing costs in fees. All amounts in USD.</p>
      <button type="submit" className={css.primary} disabled={!value}>{busy==='save'?'Saving…':'Save paper trade'}</button>
      <button type="button" disabled={!value||!!review} onClick={()=>void run('review')}>{busy==='review'?'Reviewing…':'Ask Cove to critique'}</button>
      <p>Cove reviews your inputs and notes. Leave out private details.</p>
     </fieldset>
    </form>
    {review&&<article><strong>Cove · educational review</strong><p>{review}</p></article>}
    <p role="status">{status}</p>
   </section>
   <section className={css.rail}><h2>Paper journal</h2>
    {!rows.length?<p>Save a paper trade to compare your results here.</p>:<>
     <p>{rows.length} saved · {rows.every(r=>r.value)&&Number.isSafeInteger(total)?'Combined simulated P&L '+usd(total):'Combined result unavailable'}</p>
     {rows.map(({id,at,data,value:v})=><article key={id}>
      <small>{new Date(at).toLocaleString()}</small>
      {v?<><h3>{data.symbol} · {data.side} · {usd(v.net)}</h3>
      <p>{data.quantity} shares · entry ${data.entry} · exit ${data.exit}</p>
      <p>Gross {usd(v.gross)} · fees {usd(v.fees)}</p>
      <p>{data.notes}</p>{data.review&&<p><strong>Cove review</strong> {data.review}</p>}
      <button type="button" disabled={!!busy} onClick={()=>{set({...data,review:''});critique('');say('Copied as a new simulation. The saved record is unchanged.')}}>Try a variation</button></>:<p>Incomplete simulation. Check saved inputs.</p>}
     </article>)}
    </>}
   </section>
  </div>
 </div>;
}
