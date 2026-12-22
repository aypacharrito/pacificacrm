'use client';
import {useEffect,useRef,useState} from 'react';
import {downloadClip,scenesFor} from '../lib/vyra-video';
import {exportTakes,inspectTake,maxTakes,plan,runTime,selected,toSeconds,type Take,type Titles} from '../lib/vyra-takes';
import {useUnsavedMedia} from '../lib/unsaved-media';
import css from './InstagramWorkspace.module.css';

export function LocalPreview({file,active,focus=50,label}:{file:File,active:boolean,focus?:number,label:string}){
 const player=useRef<HTMLVideoElement>(null);
 useEffect(()=>{
  const node=player.current!,url=URL.createObjectURL(file);node.src=url;
  return ()=>{node.pause();node.removeAttribute('src');node.load();URL.revokeObjectURL(url)};
 },[file]);
 useEffect(()=>{if(!active)player.current?.pause()},[active]);
 return <video className={css.takePreview} controls playsInline ref={player} aria-label={label}
  style={{objectPosition:focus+'% center'}}/>;
}

type Props={active:boolean,copy:string,onAttach:(file:File,caption:string)=>void,onFacebook:(file:File,copy:string)=>void};
export default function RecordingEditor({active,copy,onAttach,onFacebook}:Props){
 const [takes,setTakes]=useState<Take[]>([]),[current,select]=useState('');
 const [titles,setTitles]=useState<Titles>({opening:'',action:'',identity:''});
 const [output,keep]=useState<File>(),[review,showReview]=useState(false),[busy,working]=useState(false),[notice,say]=useState('');
 const [progress,report]=useState<number|null>(null);
 const job=useRef<AbortController|null>(null);
 useUnsavedMedia(busy||takes.length>0);
 const {duration,ready,shots}=plan(takes);
 const chosen=takes.find(t=>t.id===current)||takes[0];
 const completed=review&&output;
 const preview=completed||chosen?.file;
 const suggested=scenesFor(copy);
 const caption=copy.trim()||[titles.opening,titles.action,titles.identity].filter(Boolean).join('\n');
 useEffect(()=>()=>job.current?.abort(),[active]);
 function reset(){keep(undefined);showReview(false);say('')}
 function change(next:Take[]){setTakes(next);reset()}
 function patch(take:Take,fields:Partial<Take>){
  select(take.id);change(takes.map(t=>t===take?{...take,...fields}:t));
 }
 function move(i:number,step:number){
  const next=[...takes];
  [next[i],next[i+step]]=[next[i+step],next[i]];
  change(next);
 }
 async function run(task:(signal:AbortSignal)=>Promise<void>){
  if(job.current)return;
  const controller=new AbortController();job.current=controller;
  working(true);say('');
  try{await task(controller.signal)}
  catch(error){say(controller.signal.aborted?'Cancelled. Your originals are unchanged.':error instanceof Error?error.message:'Unable to process the recordings.')}
  finally{job.current=null;working(false);report(null)}
 }
 function add(files:File[]){
  if(!files.length)return;
  if(files.length+takes.length>maxTakes){say('Choose up to six takes in total.');return}
  void run(async signal=>{
   const added:Take[]=[];
   for(const file of files){
    say('Analyzing '+file.name+' on this device…');
    try{added.push(await inspectTake(file,signal))}
    catch(error){throw Error(file.name+' · '+(error instanceof Error?error.message:'Cannot open file.')+' No new recordings added.')}
   }
   signal.throwIfAborted();
   select(added[0].id);change([...takes,...added]);
  });
 }
 function encode(){
  void run(async signal=>{
   report(0);
   const file=await exportTakes(takes,titles,signal,report);
   signal.throwIfAborted();keep(file);showReview(true);say('Review the cut with sound. Download a copy before closing or signing in.');
  });
 }
 return <div className={css.grid}>
  <section>
   <h2>Build an ad from recordings</h2>
   <p>Record the opening, an example and the invitation to call. Add up to six MP4s in speaking order. Vyra finds quiet gaps using each recording’s sound levels. Check the cuts before sharing.</p>
   <fieldset disabled={busy}>
    <label>Upload MP4s<input type="file" accept=".mp4,video/mp4" multiple disabled={takes.length===maxTakes} onChange={e=>{
     const files=Array.from(e.currentTarget.files||[]);e.currentTarget.value='';add(files);
    }}/></label>
    <small>Originals stay on this device. Up to 128 MB and 3 minutes per take. Use an MP4 with sound.</small>
    {takes.map((take,i)=>{
     const ranges=selected(take),saved=toSeconds(take.end-take.start-runTime(ranges));
     return <article className={css.take} key={take.id} aria-label={'Take '+(i+1)}>
      <button aria-pressed={!completed&&chosen===take} onClick={()=>{select(take.id);showReview(false);say('')}}>{i+1} · {take.file.name}</button>
      <button disabled={i===0} onClick={()=>move(i,-1)} aria-label={'Move take '+(i+1)+' earlier'}>Earlier</button>
      <button disabled={i===takes.length-1} onClick={()=>move(i,1)} aria-label={'Move take '+(i+1)+' later'}>Later</button>
      <button onClick={()=>change(takes.filter(t=>t!==take))} aria-label={'Remove take '+(i+1)}>Remove</button>
      <div className={css.fields}>
       <label>Start (s)<input aria-label={'Start of take '+(i+1)} type="number" step=".01" min="0" max={take.duration} value={Number.isFinite(take.start)?take.start:''} onChange={e=>patch(take,{start:e.target.valueAsNumber})}/></label>
       <label>End (s)<input aria-label={'End of take '+(i+1)} type="number" step=".01" min="0" max={take.duration} value={Number.isFinite(take.end)?take.end:''} onChange={e=>patch(take,{end:e.target.valueAsNumber})}/></label>
      </div>
      <label><input type="checkbox" checked={take.tighten} onChange={e=>patch(take,{tighten:e.target.checked})}/>Trim quiet gaps automatically</label>
      {ranges.length?<small>{runTime(ranges)}s used of {take.duration}s · {saved>0?saved+'s trimmed':'No gaps removed'} · {ranges.map(r=>r.start+'–'+r.end+'s').join(' / ')}</small>
       :<p role="alert">Check the start and end or turn off automatic cuts.</p>}
      <label>Horizontal framing<input type="range" min={0} max={100} value={take.focus} onChange={e=>patch(take,{focus:e.target.valueAsNumber})}/></label>
     </article>;
    })}
    {takes.length>0&&<>
     <h3>On-screen text</h3>
     {copy.trim()&&<button onClick={()=>{reset();setTitles({...titles,opening:suggested[0].length<=56?suggested[0]:'',action:suggested[2].length<=56?suggested[2]:''});if(suggested[0].length>56||suggested[2].length>56)say('Write a shorter overlay for the blank line. The full ad text stays in the draft.')}}>Use draft as a starting point</button>}
     {(['opening','action','identity'] as const).map((field,i)=><label key={field}>{['Opening line','Call to action','Agency and license line'][i]}
      <input maxLength={field==='identity'?50:56} value={titles[field]} onChange={e=>{reset();setTitles({...titles,[field]:e.target.value})}}/></label>)}
    </>}
   </fieldset>
  </section>
  <section className={css.rail}>
   <h2>{completed?'Review your ad':chosen?'Original take':'Your ad preview'}</h2>
   <p>Vertical · 720 × 1280 · {duration}s · {shots.length} {shots.length===1?'segment':'segments'}</p>
   {preview?<LocalPreview file={preview} active={active&&!busy} focus={completed?50:chosen.focus} label={completed?'Completed ad':'Original take'}/>:
    <div className={css.shotGuide}><strong>01 · Opening</strong><p>Two quotes, two prices?</p><strong>02 · Explanation</strong><p>Compare one deductible.</p><strong>03 · Next step</strong><p>Invite a call for a review.</p></div>}
   {chosen&&!completed&&<p>{chosen.file.name} · Preview shows the original framing selection. Export to hear cuts and see titles.</p>}
   {!ready&&takes.length>0&&<p role="alert">Select between 3 and 60 seconds in total, with a valid range in each take.</p>}
   {busy?<button onClick={()=>job.current?.abort()}>Cancel {progress!==null?'export · '+progress+'%':'analysis'}</button>:
    output&&!completed?<button onClick={()=>showReview(true)}>Review exported ad</button>:
    completed?<><button className={css.primary} onClick={()=>onFacebook(completed,caption)}>Use for Facebook</button>
     <button onClick={()=>onAttach(completed,caption)}>Use in Reels</button>
     <button onClick={()=>downloadClip(completed)}>Download MP4</button></>:
    <button className={css.primary} disabled={!ready} onClick={encode}>Export ad MP4</button>}
   <p role="status">{progress!==null?'Exporting in real time. Keep this screen visible.':notice}</p>
   <small>Files are temporary. Saving ad text doesn’t save video. Nothing is sent to Meta here.</small>
  </section>
 </div>;
}
