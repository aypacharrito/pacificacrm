'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import PaperDesk from './PaperDesk';

import css from './InstagramWorkspace.module.css';

type Row={id:string,data:Record<string,string>,at:number};
type Props={privateStudio?:string,area:'trading'|'arbitrage'|'marketing',brief:string,onVideo?:(script:string)=>void,onDraft?:(caption:string)=>void};
export default function MemberStudio({area,brief,onDraft,onVideo,privateStudio}:Props){
 const [extended,expand]=useState(false);
 const [writing,setWriting]=useState<boolean>();
 const [loading,setLoading]=useState(true);
 const [records,set]=useState<Row[]>([]),[error,warn]=useState(''),[busy,working]=useState(false);
 const [draft,write]=useState(''),[goal,describe]=useState(brief);
 const sequence=useRef(0),pending=useRef(new Map<string,string>());
 const call=useCallback(async(input?:object)=>{
  const res=await fetch('/api/ai/studio?area='+area,{cache:'no-store',...(input?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)}:{})});
  const reply=await res.json();
  if(!res.ok)throw Error(reply.error||'Could not verify storage.');
  return reply;
 },[area]);
 useEffect(()=>{
  let active=true;const id=++sequence.current;
  void call().then(v=>{if(active&&sequence.current===id){set(v.records.filter((row:Row)=>row.data.kind!=='facebook'));setWriting(v.writingConfigured)}}).catch(e=>{if(active&&sequence.current===id)warn(e.message)}).finally(()=>{if(active)setLoading(false)});
  return ()=>{active=false};
 },[call]);
 async function save(data:Record<string,string>){
  const key=JSON.stringify(data),id=pending.current.get(key)||crypto.randomUUID();
  pending.current.set(key,id);
  const seq=++sequence.current;
  const result=await call({id,data});
  pending.current.delete(key);
  if(seq===sequence.current){set(result.records.filter((row:Row)=>row.data.kind!=='facebook'));warn('')}
 }
 async function ask(prompt:string){return (await call({action:'ask',prompt})).answer as string}
 const shared={records,brief,save,ask};
 return <div className={area==="marketing"?css.marketing:css.frame}>
  {privateStudio&&<div><button type="button" aria-pressed={extended} onClick={()=>expand(!extended)}>{extended?'Close private tools':'More '+area+' tools'}</button>
   {extended&&<iframe title={'Private '+area+' tools'} src={privateStudio+'#'+area} style={{border:0,width:'100%',height:'60vh'}} sandbox={new URL(privateStudio).origin===location.origin?'allow-scripts allow-forms':'allow-scripts allow-forms allow-same-origin'} referrerPolicy="no-referrer"/>}
  </div>}
  {error&&<p role="alert">{error}</p>}
  {area!=='marketing'?<PaperDesk {...shared} storage={loading?'Loading history…':error?'History unavailable':''} propertyFirst={area==='arbitrage'}/>:
  <div className={css.grid}><section><h2>Campaign brief</h2>
   <p>Describe your audience, offer and goal. Leave out customer details. {writing===true?'Pacifica’s OpenAI key is configured for drafts.':writing===false?'OpenAI is unavailable. Write or reuse a draft below.':''}</p>
   <textarea aria-label="Campaign brief" rows={3} maxLength={1200} value={goal} onChange={e=>describe(e.target.value)}/>
   <button className={css.primary} disabled={!goal.trim()||busy||writing===false} onClick={async()=>{
    working(true);try{warn('');write(await ask('Write exactly three short lines for a 12-second vertical video. Open with a question, give one helpful detail, then invite a next step. No labels, maximum 65 characters per line. Brief: '+goal))}catch(e){warn(String(e))}finally{working(false)}
   }}>Draft with Cove</button>
   <label>Marketing copy<textarea aria-label="Marketing copy" rows={8} value={draft} maxLength={4500} onChange={e=>write(e.target.value)}/></label>
   <button disabled={!draft.trim()||busy} onClick={async()=>{working(true);try{await save({goal,draft})}catch(e){warn(String(e))}finally{working(false)}}}>Save campaign</button>
   <button disabled={!draft.trim()||draft.length>2200} onClick={()=>onDraft?.(draft)}>Use as Reel caption</button>
   {onVideo&&<button disabled={!draft.trim()||busy} onClick={()=>onVideo(draft)}>Make video from copy</button>}
   </section><section className={css.rail}><h2>Saved campaigns</h2>{!records.length&&<p>Save a draft here to reuse its copy in a Reel.</p>}
   {records.map(r=><article key={r.id}><strong>{r.data.goal}</strong><p>{r.data.draft}</p><button onClick={()=>{describe(r.data.goal);write(r.data.draft)}}>Reuse draft</button></article>)}
  </section></div>}
 </div>
}
