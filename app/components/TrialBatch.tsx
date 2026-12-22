'use client';
import {useEffect,useRef,useState} from 'react';
import {insuranceBanks,readPlan,variants,type Banks,type Cut} from '../lib/vyra-batch';
import {exportTakes,inspectTake,type Take} from '../lib/vyra-takes';
import {downloadClip,makeVideo} from '../lib/vyra-video';
import {LocalPreview} from './RecordingEditor';
import {useUnsavedMedia} from '../lib/unsaved-media';
import css from './InstagramWorkspace.module.css';

type Preview={id:string,file:File,caption:string};
type Transfer=(file:File,caption:string)=>void;
type Props={insurance:boolean,active:boolean,onAttach:Transfer,onFacebook:Transfer,username?:string,onStage:(clip:Preview,signal:AbortSignal)=>Promise<void>};
const groupSize=6;
const pageSize=10;
export default function TrialBatch({insurance,active,onAttach,onFacebook,username,onStage}:Props){
 const [banks,edit]=useState<Banks>(insurance?insuranceBanks:['','','']);
 const [identity,label]=useState(''),[page,turn]=useState(0);
 const [take,source]=useState<Take>(),[chosen,pick]=useState<string[]>([]);
 const [clips,save]=useState<Preview[]>([]),[index,review]=useState(0);
 const [checked,approve]=useState<File[]>([]);
 const [progress,report]=useState(''),[notice,say]=useState('');
 const task=useRef<AbortController|null>(null);
 const {issue,rows,counts}=variants(banks);
 const pages=Math.ceil(rows.length/pageSize),offset=page*pageSize;
 const preview=clips[index];
 const busy=!!progress;
 useUnsavedMedia(busy||!!take||clips.length>0);
 useEffect(()=>()=>task.current?.abort(),[active]);
 function clear(){
  if(clips.length&&!window.confirm('Clear the rendered previews? Download any clips you want to keep first.'))return false;
  save([]);review(0);approve([]);say('');return true;
 }
 function change(i:number,s:string){
  if(!clear())return;
  const next:Banks=[...banks];next[i]=s;edit(next);turn(0);pick([]);
 }
 async function run(message:string,work:(signal:AbortSignal)=>Promise<void>){
  if(task.current)return;
  const controller=new AbortController();task.current=controller;
  report(message);say('');
  try{await work(controller.signal)}
  catch(e){say(controller.signal.aborted?'Stopped. Completed clips are still here.':e instanceof Error?e.message:'Check the source and try again.')}
  finally{task.current=null;report('')}
 }
 function recording(file:File){
  void run('Checking MP4…',async signal=>{
   const t=await inspectTake(file,signal);
   signal.throwIfAborted();
   if(t.duration<10||t.duration>60)throw Error('Choose 10–60 seconds so all three titles have time to appear. Trim in Create video first.');
   if(clear())source({...t,tighten:false});
  });
 }
 function restore(file:File){
  void run('Checking plan…',async signal=>{
   const plan=await (async()=>{
    try{if(file.size>65536)throw Error();return readPlan(await file.text())}
    catch{throw Error('Choose a valid Vyra plan under 64 KB.')}
   })();
   signal.throwIfAborted();
   if(!clear())return;
   edit(plan.banks);label(plan.identity);turn(0);pick(plan.selected);source(undefined);
   say('Plan loaded. Reattach your recording if needed.');
  });
 }
 function toggle(id:string){
  pick(chosen.includes(id)?chosen.filter(x=>x!==id):[...chosen,id]);
 }
 function stage(){
  const reviewed=clips.filter(c=>checked.includes(c.file));
  if(!username||!reviewed.length||!window.confirm('Prepare '+reviewed.length+' drafts for @'+username+'? This uploads each checked MP4 to private staging and sends it to Instagram for processing. Nothing is published.'))return;
  void run('Preparing…',async signal=>{
   for(const [i,c] of reviewed.entries()){
    signal.throwIfAborted();
    report('Preparing '+(i+1)+' of '+reviewed.length+' · '+c.id);
    await onStage(c,signal);
    approve(list=>list.filter(file=>file!==c.file));
   }
   say('Open Reels to check processing. Approve publication there.');
  });
 }
 const nextCuts=rows.filter(r=>chosen.includes(r.id)&&!clips.some(c=>c.id===r.id));
 function render(cuts:Cut[]){
  void run('Starting…',async signal=>{
   const canvas=document.createElement('canvas');canvas.width=720;canvas.height=1280;
   let bytes=clips.reduce((sum,c)=>sum+c.file.size,0);
   for(const [i,{id,lines}] of cuts.entries()){
    signal.throwIfAborted();
    const progress=(n:number)=>report('Rendering '+(i+1)+' of '+cuts.length+' · '+id+' · '+n+'%');
    const video=take?await exportTakes([take],{opening:lines[0],detail:lines[1],action:lines[2],identity},signal,progress):
     await makeVideo(canvas,lines,identity,signal,progress);
    signal.throwIfAborted();
    bytes+=video.size;
    if(bytes>192*1024**2)throw Error('Preview memory limit reached. Download completed clips and start a new selection.');
    const file=new File([video],'vyra-'+id+'.mp4',{type:'video/mp4'});
    const caption=[...lines,identity.trim()].filter(Boolean).join('\n');
    save(prev=>[...prev,{id,file,caption}]);review(clips.length+i);
   }
   say('Review each export with sound. No files were uploaded.');
  });
 }
 return <div className={css.grid}>
  <section>
   <h2>Trial batches</h2>
   <p>Write one option per line. Test openings first and keep the detail and closing fixed. Make sure the titles match what you say in the recording.</p>
   <fieldset disabled={busy}>
    <label>Optional recording · 10–60 seconds<input type="file" accept=".mp4,video/mp4" onChange={e=>{
     const f=e.currentTarget.files?.[0];e.currentTarget.value='';if(f)recording(f);
    }}/></label>
    {take?<><p>{take.file.name} · {take.duration}s · Center crop with original audio</p>
     <button onClick={()=>{if(clear())source(undefined)}}>Switch to text scenes</button></>:<p>Without a recording, Vyra makes a 12-second video with three text scenes and music.</p>}
    <label>{insurance?'Agency and license line':'Business name or website'}<input maxLength={50} value={identity} onChange={e=>{if(clear())label(e.target.value)}}/></label>
    {['Openings','Details','Calls to action'].map((name,i)=><label key={name}>{name} · {counts[i]}
     <textarea aria-label={name} rows={4} maxLength={2200} value={banks[i]} onChange={e=>change(i,e.target.value)}/>
    </label>)}
    <small>Up to 20 unique lines per group, 56 characters per line. Duplicate lines count once.</small>
    <p>Download the plan before signing in or leaving. It saves the text and selection. Keep your original MP4 separately.</p>
    <button disabled={!!issue} onClick={()=>downloadClip(new File([JSON.stringify({format:'vyra-trials-v1',banks,identity,selected:chosen})],'vyra-plan.json',{type:'application/json'}))}>Save plan</button>
    <label>Open saved plan<input type="file" accept=".json" onChange={e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value='';if(f)restore(f)}}/></label>
   </fieldset>
  </section>
  <section className={css.batchReview}>
   <h2>{rows.length.toLocaleString('en-US')} variations</h2>
   {issue?<p role="alert">{issue}</p>:<p>{counts.join(' × ')} · Choose up to {groupSize} to render on this device. Instagram may limit trials separately. Each post needs approval.</p>}
   <fieldset disabled={busy}>
    <button className={css.primary} disabled={!nextCuts.length||clips.length+nextCuts.length>groupSize} onClick={()=>render(nextCuts)}>Render selected ({nextCuts.length})</button>
    <button disabled={!chosen.length&&!clips.length} onClick={()=>{if(clear())pick([])}}>Clear selection</button>
   </fieldset>
   {busy&&<button onClick={()=>task.current?.abort()}>Stop</button>}
   <p role="status">{progress||notice}</p>
   {preview&&<div className={css.take}>
    <nav aria-label="Rendered clips">{clips.map((c,i)=><button key={c.id} aria-pressed={index===i} onClick={()=>review(i)}>{c.id}</button>)}</nav>
    <LocalPreview file={preview.file} active={active&&!busy} label="Trial preview"/>
    <p>{preview.caption}</p>
    {insurance&&!identity.trim()&&<p>Add the approved agency name and license before publishing.</p>}
    <button onClick={()=>downloadClip(preview.file)}>Download MP4</button>
    <button disabled={busy} onClick={()=>onAttach(preview.file,preview.caption)}>Use in Reels</button>
    <button disabled={busy} onClick={()=>onFacebook(preview.file,preview.caption)}>Use for Facebook</button>
    {username?<><label><input type="checkbox" disabled={busy} checked={checked.includes(preview.file)}
      onChange={e=>approve(e.target.checked?[...checked,preview.file]:checked.filter(f=>f!==preview.file))}/>
      I reviewed {preview.id} and have rights to this video and audio.</label>
     <button disabled={busy||!checked.length} onClick={stage}>Prepare checked drafts ({checked.length}) for @{username}</button></>:
     <p>Connect Instagram and check private storage in Reels to prepare multiple drafts.</p>}
   </div>}
   {!issue&&<fieldset disabled={busy}>
    <div className={css.batchPager}>
     <button disabled={page===0} onClick={()=>turn(page-1)}>Previous</button>
     <label>Page<select value={page} onChange={e=>turn(Number(e.target.value))}>{Array.from({length:pages},(_,i)=><option key={i} value={i}>{i+1} / {pages}</option>)}</select></label>
     <button disabled={page+1>=pages} onClick={()=>turn(page+1)}>Next</button>
    </div>
    {rows.slice(offset,offset+pageSize).map(({id,lines})=><label className={css.batchRow} key={id}>
     <input type="checkbox" checked={chosen.includes(id)} disabled={clips.some(c=>c.id===id)||(!chosen.includes(id)&&chosen.length>=groupSize)} onChange={()=>toggle(id)}/>
     <span><strong>{id} · {lines[0]}</strong><small>{lines[1]} {lines[2]}</small></span>
    </label>)}
   </fieldset>}
  </section>
 </div>;
}
