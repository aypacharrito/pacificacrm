'use client';
import {useEffect,useRef,useState} from 'react';
import {downloadClip,makeVideo,messageLimit,paintScene,scenesFor} from '../lib/vyra-video';
import RecordingEditor from './RecordingEditor';
import {useUnsavedMedia} from '../lib/unsaved-media';
import css from './InstagramWorkspace.module.css';

export default function VideoComposer({active,script,onAttach,onFacebook,onWrite}:{active:boolean,script?:{copy:string,recordings?:boolean},onFacebook:(file:File,caption:string)=>void,onAttach:(file:File,caption:string)=>void,onWrite:()=>void}){
 const [recording,mode]=useState(Boolean(script?.recordings));
 const [source,load]=useState(script);
 const [lines,edit]=useState(()=>scenesFor(script?.copy||''));
 const [brand,label]=useState(''),[scene,select]=useState(0);
 const [file,keep]=useState<File>(),[progress,report]=useState<number|null>(null),[notice,say]=useState('');
 const canvas=useRef<HTMLCanvasElement>(null),job=useRef<AbortController|null>(null);
 const busy=progress!==null;
 useUnsavedMedia(busy||!!file);
 if(script!==source){
  load(script);mode(Boolean(script?.recordings));
  if(!script?.recordings&&script?.copy){edit(scenesFor(script.copy));select(0);keep(undefined);say('')}
 }
 useEffect(()=>{if(active&&!busy&&canvas.current)paintScene(canvas.current,lines,brand,scene*4+1)},[active,busy,lines,brand,scene]);
 useEffect(()=>()=>job.current?.abort(),[active,source]);
 async function encode(){
  if(job.current||!canvas.current)return;
  const controller=new AbortController();job.current=controller;
  report(0);say('');
  try{
   const result=await makeVideo(canvas.current,lines,brand,controller.signal,report);
   if(!controller.signal.aborted){keep(result);say('MP4 ready. Review the video in Reels before sharing.')}
  }catch(e){say(e instanceof Error?e.message:'Could not make this video.')}
  finally{report(null);job.current=null}
 }
 return <>
  <nav className={css.segment} aria-label="Video source">
   <button aria-pressed={!recording} disabled={busy} onClick={()=>mode(false)}>Text scenes</button>
   <button aria-pressed={recording} disabled={busy} onClick={()=>mode(true)}>MP4 recordings</button>
  </nav>
  <div hidden={!recording}><RecordingEditor active={active&&recording} copy={script?.copy||''} onAttach={onAttach} onFacebook={onFacebook}/></div>
  <div hidden={recording} className={css.grid}>
  <section><h2>Make a short video</h2>
   <p>Three four-second scenes with animated text and original music. Export runs on this device.</p>
   <fieldset disabled={busy}>
    <button onClick={onWrite}>Write in Marketing Studio</button>
    <label>Business name or website<input value={brand} maxLength={52} onChange={e=>{label(e.target.value);keep(undefined);say('')}}/></label>
    {['Opening question','Helpful detail','Call to action'].map((name,i)=><label key={name}>{name} · {lines[i].length}/{messageLimit}
     <textarea aria-label={name} rows={2} value={lines[i]} onFocus={()=>select(i)} onChange={e=>{edit(lines.map((s,j)=>i===j?e.target.value:s));select(i);keep(undefined);say('')}}/>
    </label>)}
    {lines.some(l=>l.length>messageLimit)&&<p role="alert">Shorten each scene to {messageLimit} characters. Your original text is still in the draft.</p>}
    <button className={css.primary} disabled={lines.some(l=>!l.trim()||l.length>messageLimit)} onClick={()=>void encode()}>Create MP4</button>
    {file&&<><button onClick={()=>onFacebook(file,lines.join('\n'))}>Use for Facebook</button><button onClick={()=>onAttach(file,lines.join('\n'))}>Use in Reels</button><button onClick={()=>downloadClip(file)}>Download MP4</button></>}
   </fieldset>
   {busy&&<button onClick={()=>job.current?.abort()}>Cancel export · {progress}%</button>}
   <p role="status">{busy?'Keep this tab visible for 12 seconds.':notice}</p>
  </section>
  <section className={css.rail}><h2>Preview</h2>
   <p>Vertical · 720 × 1280 · 12 seconds</p>
   <canvas className={css.portrait} ref={canvas} width={720} height={1280} aria-label="Video preview"/>
   <nav className={css.segment}>{[0,1,2].map(i=><button key={i} disabled={busy} aria-pressed={i===scene} onClick={()=>select(i)}>Scene {i+1}</button>)}</nav>
  </section>
 </div>
 </>;
}
