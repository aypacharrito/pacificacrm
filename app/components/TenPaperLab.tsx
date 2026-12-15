'use client';
import {useState} from 'react';
import {bots,runTen,type TenReport} from '../lib/cove-ten';
import s from './TenPaperLab.module.css';
import css from './InstagramWorkspace.module.css';

const money=(cents:number)=>(cents<0?'−':'')+'$'+(Math.abs(cents)/100).toFixed(2);
const pct=(n:number)=>(n*100).toFixed(1)+'%';
const color=(c:number)=>c<0?s.down:c>0?s.up:'';
function Curve({values}:{values:number[]}){
 const low=Math.min(...values,5000),span=Math.max(...values,5000)-low||1;
 const y=(n:number)=>53-(n-low)/span*50;
 return <svg aria-label="Daily equity against the $50 starting line" role="img" viewBox="0 0 300 56" preserveAspectRatio="none">
  <path d={'M0 '+y(5000)+' H300'} stroke="currentColor" strokeDasharray="4 3" opacity=".35"/>
  <polyline fill="none" stroke="currentColor" strokeWidth="1.7" points={values.map((x,i)=>(i*300/(values.length-1)).toFixed(2)+','+y(x).toFixed(2)).join(' ')}/>
 </svg>
}

export default function TenPaperLab({initial}:{initial?:{windows:TenReport;hash:string}}){
 const [data,set]=useState(initial);
 const [stage,select]=useState(1);
 const [status,say]=useState('');
 const [busy,working]=useState(false);
 const windowData=data?.windows[stage];
 async function replay(file:File){
  working(true);say('Checking dates, prices and volume…');set(undefined);
  try{
   if(file.size>3_000_000)throw Error('Choose a daily CSV below 3 MB.');
   const bytes=await file.arrayBuffer();
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
   const windows=runTen(new TextDecoder().decode(bytes));
   set({hash,windows});select(1);say('Replay complete. All ten ledgers reconciled.');
  }catch(e){say(e instanceof Error?e.message:'Cannot verify this file.')}
  finally{working(false)}
 }
 function download(){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify({version:1,mode:'historical paper only',units:'USD cents / BTC satoshis',...data})],{type:'application/json'}));
  a.download='cove-ten-ledger.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
 }
 return <div className={s.lab}>
  <section>
   <header><h2>Ten paper bots</h2><div className={css.segment}>
    {['Development','Holdout'].map((v,i)=><button key={v} aria-pressed={stage===i} onClick={()=>select(i)}>{v}</button>)}
   </div></header>
   <p>BTC/USD · Offline simulation · No orders or accounts. Each rule starts with $50 and reinvests its own available cash. No refills or leverage.</p>
   <div className={s.controls}>
    <label>Replay a local CSV<input type="file" accept=".csv" disabled={busy} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void replay(f)}}/></label>
    <a href="https://www.cryptodatadownload.com/data/bitstamp/" target="_blank" rel="noreferrer">Bitstamp daily data</a>
    {data&&<button onClick={download}>Export ledger</button>}
   </div>
   <p>Use the CryptoDataDownload Bitstamp BTC/USD daily CSV. The replay uses 2017 for warm-up, 2018–21 for development, 2022 for separation and 2023–25 for testing. Rerunning the same dates gives no new evidence.</p>
   <div role="status">{status||(!data?'Waiting for a file. Data stays on this device.':'Historical results · no live connection')}</div>
   {data&&<small>SHA-256 · {data.hash}</small>}
   {windowData&&<div className={s.stats}>
    <div>Test dates<b>{windowData.start} – {windowData.end}</b></div>
    <div>Buy & hold net<b>{money(windowData.baseline.net)}</b></div>
    <div>Above cash<b>{windowData.rows.filter(r=>r.result.net>0).length} / 10</b></div>
    <div>Passed all checks<b>{windowData.rows.filter(r=>!r.reasons.length).length} / 10</b></div>
   </div>}
  </section>
  <div className={s.groups}>
   {['Short term · 1–5 days','Long term · 45–180 days'].map((title,g)=><section key={title}>
    <h2>{title}</h2>
    {bots.slice(g*5,g*5+5).map((bot,k)=>{
     const row=windowData?.rows[g*5+k],r=row?.result;
     return <article key={bot.id}>
      <header><strong>{bot.id} · {bot.name}</strong><strong className={color(r?.net||0)}>{r?money(r.net)+' net':'Awaiting replay'}</strong></header>
      <p>{bot.when} · {bot.days}d hold</p>
      {row&&r&&<>
       <div className={color(r.net)}><Curve values={r.curve}/></div>
       <div className={s.numbers}><span>{r.wins}/{r.count} wins</span><span>{pct(r.drawdown)} drawdown</span><span>{money(row.stress.net)} stressed net</span></div>
       <small>{row.reasons.length?'Flagged · '+row.reasons.join(' · '):'Ready for independent research only'}</small>
      </>}
     </article>;
    })}
   </section>)}
  </div>
  <section><h2>How the test works</h2>
   <p>Fixed rules use a completed close, enter at the following UTC open and exit after the stated days. Each side models 0.40% fees plus 0.05% slippage, increased to 0.15% slippage under stress. A historical open cannot prove a fill. Entry size is capped by the prior day’s volume. Curves show daily equity against $50. Drawdown is measured at daily closes.</p>
   <p>Require at least 30 round trips, drawdown no higher than 30%, better net than cash and holding, and a gain after higher slippage. One asset and ten comparisons cannot establish a reliable edge. These are directional tests, separate from the paired arbitrage scanner.</p>
  </section>
 </div>
}
