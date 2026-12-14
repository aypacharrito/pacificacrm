'use client';

import {useRef,useState} from 'react';
import {assessOffer,costs,offerPrompt,usd,type Offer} from '../lib/arbitrage-offer';
import styles from './InstagramWorkspace.module.css';

type Props={
 brief:string;
 records:Array<{id:string,data:Record<string,string>,at:number}>;
 save:(data:Record<string,string>)=>Promise<void>;
 ask:(prompt:string)=>Promise<string>;
};
const fresh=(brief:string):Offer=>({offer:brief.slice(0,900),period:'project'});
export default function ArbitrageWorkspace({brief,records,save,ask}:Props){
 const [row,setRow]=useState<Offer>(()=>fresh(brief));
 const [busy,working]=useState(''),[message,say]=useState('');
 const lock=useRef(false);
 const result=assessOffer(row);
 function update(key:string,value:string){
  setRow({...row,[key]:value,analysis:'',...(key==='evidence'||key==='lead'||key==='location'?{verified:''}:{}),
   ...(['supplier','supplierCost','period','offer','terms'].includes(key)?{confirmed:''}:{})});
  say('');
 }
 function field(key:string,label:string,kind:'text'|'amount'|'notes'|'check'='text'){
  const change=(v:string)=>update(key,v);
  return <label key={key}>{kind==='check'&&<input type="checkbox" checked={row[key]==='yes'} onChange={e=>change(e.target.checked?'yes':'')}/>} {label}
   {kind==='notes'?<textarea rows={3} maxLength={900} value={row[key]||''} onChange={e=>change(e.target.value)}/>:
    kind!=='check'&&<input inputMode={kind==='amount'?'decimal':'text'} maxLength={kind==='amount'?11:140} value={row[key]||''} onChange={e=>change(e.target.value)}/>}
  </label>;
 }
 async function run(mode:'save'|'review'){
  if(lock.current)return;
  lock.current=true;working(mode);say('');
  try{
   if(mode==='save'){
    await save(row);say('Offer snapshot saved.');
   }else{
    const answer=(await ask(offerPrompt(row))).trim();
    if(!answer)throw Error();
    setRow({...row,analysis:answer.slice(0,4000)});
    say('Cove finished the analysis. Save a snapshot to keep it.');
   }
  }catch{say(mode==='save'?'Save unconfirmed. Check saved offers before retrying.':'Cove could not confirm a result. Your draft is unchanged.')}
  finally{working('');lock.current=false}
 }
 return <div className={styles.page}>
  <div className={styles.grid}>
   <section><fieldset disabled={!!busy}>
    <header><h2>Local opportunity</h2>
   <button type="button" disabled={!!busy} onClick={()=>{setRow(fresh(''));say('')}}>New offer</button>
  </header>
    <div className={styles.fields}>
    {field('lead','Business or prospect alias')}
    {field('location','City or service area')}
    </div>
    {field('evidence','Observed need, public source and date','notes')}
    {field('verified','I verified the need','check')}
    {field('offer','Service, deliverable and success measure','notes')}
    {field('supplier','Supplier or in-house delivery')}
    {field('terms','Timing, revisions and support terms','notes')}
    <h2>Price and costs</h2>
    <p>Enter USD for one period. Use 0 only when you know a cost is zero.</p>
    <div className={styles.fields}><label>Period <select value={row.period||'project'} onChange={e=>update('period',e.target.value)}>
      <option value="project">Per project</option><option value="month">Per month</option>
    </select></label>
    {field('price','Customer price','amount')}
    {costs.map(([k,label])=>field(k,label,'amount'))}
    {field('target','Target contribution margin (%)','amount')}</div>
    {field('confirmed','Delivery capacity, timing and cost confirmed','check')}
   </fieldset></section>
   <div className={styles.rail}>
    <section><h2>{result.missing.length?'Needs review':'Ready for a pilot discussion'}</h2>
     <dl className={styles.metrics}>
      <dt>Delivery and sales</dt><dd>{result.cost===null?'—':usd(result.cost)}</dd>
      <dt>Contribution</dt><dd>{result.profit===null?'—':usd(result.profit)}</dd>
      <dt>Margin</dt><dd>{result.margin===null?'—':result.margin.toFixed(2)+'%'}</dd>
      <dt>Minimum price at target</dt><dd>{result.floor===null?'—':usd(result.floor)}</dd>
     </dl>
     <small>Estimates exclude overhead and taxes.</small>
     {result.missing.length>0&&<div className={styles.next}><strong>Next step</strong><p>{result.missing[0]}</p></div>}
     <button type="button" className={styles.primary} disabled={!!busy||!(row.lead?.trim()||row.offer?.trim())} onClick={()=>void run('save')}>{busy==='save'?'Saving…':'Save snapshot'}</button>
     <button type="button" disabled={!!busy||!row.offer?.trim()||!!row.analysis} onClick={()=>void run('review')}>{busy==='review'?'Reviewing…':'Ask Cove to review'}</button>
     <p role="status">{message}</p>
     <small>Cove reviews your offer, terms and costs. Leave out private details.</small>
     {row.analysis&&<article><h2>Cove’s draft</h2><p>{row.analysis}</p></article>}
    </section>
    <section className={styles.saved}><h2>Saved offers</h2>
     {!records.length&&<p>Save a draft to compare it with a revised offer.</p>}
     {records.map(({id,data,at})=>{
      const metrics=assessOffer(data);
      return <article key={id}><button type="button" disabled={!!busy} onClick={()=>{setRow(data);say('Loaded saved offer. Changes can be saved as a new snapshot.')}}>{data.lead||data.offer?.slice(0,64)||'Draft'}</button>
       <p>{new Date(at).toLocaleString()} · {metrics.margin===null?'Costs or price incomplete':metrics.margin.toFixed(2)+'% margin'} · {metrics.missing.length} checks open</p></article>;
     })}
    </section>
   </div>
  </div>
 </div>;
}
