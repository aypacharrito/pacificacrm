'use client';
import {useEffect,useState,useRef} from 'react';
import {summary,validBrief,type Experiment,type Brief} from '../lib/archon-experiments';
import css from './archon-experiments.module.css';

const route='/api/ai/archon/experiments';
function download(data:unknown,name:string){
  const href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  const anchor=document.createElement('a');
  anchor.href=href; anchor.download=name+'.json'; anchor.click();
  setTimeout(()=>URL.revokeObjectURL(href),5000);
}
export default function ArchonExperiments({scope}:{scope:string}){
  return <Review key={scope}/>;
}
function Review(){
  const [items,setItems]=useState<Experiment[]>([]);
  const [active,setActive]=useState('');
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  const [denied,setDenied]=useState(false);
  const [creating,setCreating]=useState(false);
  const identity=useRef('');
  const item=items.find(i=>i.brief.id===active)??items[0];
  const intake=item?.report?.analysis?.intake;
  async function run(work:()=>Promise<unknown>){
    setBusy(true);setNotice('');
    try{await work()}catch(e){setNotice(e instanceof Error?e.message:'Could not save changes.')}
    finally{setBusy(false)}
  }
  async function load(body?:object){
    const response=await fetch(route,{cache:'no-store',...(body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})});
    if(response.status===403){setDenied(true);setItems([]);return}
    const data=await response.json();
    if(!response.ok)throw Error(data.error || 'Refresh to check the saved experiment.');
    setItems(data.items);
  }
  useEffect(()=>{const timer=setTimeout(()=>void run(()=>load()),0);return ()=>clearTimeout(timer)},[]);
  if(denied)return null;
  return <section className={css.panel} aria-label="Trial Reels">
    <header><h2>Trial Reels</h2>
      <button type="button" disabled={busy} onClick={()=>setCreating(!creating)}>{creating?'Close brief':'New experiment'}</button>
      <button type="button" disabled={busy} onClick={()=>void run(()=>load())}>Refresh</button>
    </header>
    <span role="status">{busy?'Checking saved work…':notice}</span>
    {creating && <form onSubmit={e=>{
      e.preventDefault();
      const f=new FormData(e.currentTarget);
      const get=(key:string)=>String(f.get(key)??'').trim();
      void run(async()=>{
        const file=f.get('asset') as File;
        if(file.size>128*1024**2 || !file.size)throw Error('Choose a file up to 128 MB.');
        const source=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
        identity.current ||= crypto.randomUUID();
        const brief:Brief={id:identity.current,source,account:get('account'),audience:get('audience'),project:get('project'),
          hypothesis:get('hypothesis'),language:get('language'),strategy:get('strategy') as Brief['strategy'],
          caption:get('caption'),duration:Number(get('duration')),interval:Number(get('interval')),
          start:Date.parse(get('start'))/1000,hooks:get('hooks').split(/\r?\n/).map(h=>h.trim()).filter(Boolean),
          audio:'original',authorized:true};
        if(!validBrief(brief))throw Error('Enter one to six unique hooks, each at most 120 characters. Check all required fields.');
        await load({action:'create',id:brief.id,brief});
        setActive(brief.id); setCreating(false); identity.current='';
      });
    }}>
      <p>Choose up to five minutes of authorized media. Pacifica saves a fingerprint. Keep the original for Vyra.</p>
      <label>Original media<input type="file" name="asset" accept="video/mp4,video/quicktime,audio/mpeg,audio/wav,audio/mp4" required/></label>
      <label>Project ID<input name="project" required maxLength={120}/></label>
      <label>Professional Instagram account ID<input name="account" inputMode="numeric" pattern="[0-9]{1,32}" required/></label>
      <label>Audience<input name="audience" required maxLength={300}/></label>
      <label>Hypothesis<input name="hypothesis" required maxLength={300}/></label>
      <label>Language<input name="language" required defaultValue="English"/></label>
      <label>Opening hooks · one per line, two layouts each<textarea name="hooks" required rows={3}/></label>
      <label>Caption<textarea name="caption" maxLength={2200}/></label>
      <label>Seconds · original audio<input type="number" name="duration" min={4} max={60} defaultValue={8}/></label>
      <label>Earliest start · device time<input type="datetime-local" name="start" required/></label>
      <label>Minutes between variants<input type="number" name="interval" min={1} max={10080} defaultValue={1440}/></label>
      <label>Graduation<select name="strategy"><option value="MANUAL">Manual in Instagram</option><option value="SS_PERFORMANCE">Automatic by performance</option></select></label>
      <label><input type="checkbox" required/> I have rights to the media and audio.</label>
      <button disabled={busy}>Save private brief</button>
    </form>}
    {item && !creating && <article key={item.brief.id}>
      <label>Experiment<select value={item.brief.id} onChange={e=>setActive(e.target.value)}>{items.map(({brief:b})=>
        <option key={b.id} value={b.id}>{b.project} · {b.hypothesis}</option>)}</select></label>
      <p>{item.brief.audience} · Instagram {item.brief.account} · {item.brief.strategy} · {item.brief.duration}s</p>
      <small>Experiment {item.brief.id} · Source SHA-256 · {item.brief.source}</small>
      <h3>Project · {item.brief.project}</h3>
      {items.filter(r=>r.brief.project===item.brief.project).map(r=><p key={r.brief.id}>
        <button type="button" onClick={()=>setActive(r.brief.id)}>{r.brief.hypothesis}</button>
        {r.report?r.report.variants.filter(v=>v.media).length+' media IDs · '+r.cards.length+' evidence cards':'Awaiting worker report'}
      </p>)}
      <p>Download the brief and prepare it with Vyra. Preview and approve each render locally. Trial Reels may still reach followers.</p>
      <button type="button" onClick={()=>download(item.brief,'trial-'+item.brief.id)}>Download Vyra brief</button>
      <label>Load local report.json<input type="file" disabled={busy} accept=".json" onChange={e=>{
        const f=e.target.files?.[0]; e.target.value='';
        if(f)void run(async()=>{
          if(f.size>127000)throw Error('Report exceeds 127 KB.');
          await load({action:'report',id:item.brief.id,report:JSON.parse(await f.text())});
        });
      }}/></label>
      <h3>{item.report?'Imported snapshot · revision '+item.report.revision:'Planned variants'}</h3>
      {item.report?item.report.variants.map(v=><div key={v.id}>
        <strong>{v.id} · {v.hook}</strong> · {v.state} {v.media}
        <p>{new Date(v.due*1000).toLocaleString()}</p>
        {v.observations.length?v.observations.map(o=><p key={o.window}>{summary(o)}</p>):'No observations yet'}
      </div>):item.brief.hooks.map(h=><p key={h}>{h} · classic and reaction</p>)}
      <p>Compare the same layout and age. Organic reach varies. Retest before adopting a rule.</p>
      <button type="button" disabled={busy} onClick={()=>void run(()=>load({action:'propose',id:item.brief.id,useDirection:true}))}>Ask hosted Cove with reference notes for {item.brief.project}</button>
      <button type="button" disabled={busy} onClick={()=>void run(()=>load({action:'propose',id:item.brief.id}))}>Ask hosted Cove for a retest using this brief and metrics</button>
      {item.proposal && <p>{item.proposal}</p>}
      {intake && <><h3>Speech · {intake.speech}</h3>
        {intake.spans.map((s,i)=><p key={i}>{s.start}s · {s.text}</p>)}
        <small>Local frames · {intake.frames.join(', ')||'none'}</small></>}
      <h3>Evidence and lessons</h3>
      <form onSubmit={e=>{
        e.preventDefault();
        const form=e.currentTarget;
        const card=Array.from(new FormData(form),([label,v])=>label+' · '+v).join('\n');
        void run(async()=>{await load({action:'card',id:item.brief.id,card});form.reset()});
      }}>
        <label>Seconds<input type="number" required min="0" max={intake?.seconds??300} step="any" name="Seconds"/></label>
        {['Claim','Visible captions','On-screen text','Demonstrated behavior','Uncertainty','Reviewer inference','Proposed application','Attribution record IDs'].map(label=>
          <label key={label}>{label}<input name={label} maxLength={250} required={label==='Claim' || label==='Uncertainty'}/></label>)}
        <button disabled={busy}>Save evidence</button>
      </form>
      {item.cards.map(card=><p key={card}>{card}</p>)}
      <button type="button" onClick={()=>download(item,'evidence-'+item.brief.id)}>Export evidence for Bedrock review</button>
    </article>}
  </section>
}
