'use client';
import {useEffect,useRef,useState} from 'react';
import {drawVertical,recordingFormat,renderVertical} from '../lib/instagram-render';
import css from './InstagramEditor.module.css';
type Props={file:File;hook:string;onEdit?:()=>void,onRender:(file:File)=>void};

export default function InstagramEditor({file,hook,onRender,onEdit}:Props){
 const video=useRef<HTMLVideoElement>(null),canvas=useRef<HTMLCanvasElement>(null);
 const job=useRef<AbortController|null>(null);
 const [start,from]=useState(0),[end,to]=useState(0),[duration,length]=useState(0);
 const [draft,setDraft]=useState<{source:string,text:string}>();
 const title=draft?.source===hook?draft.text:hook.slice(0,120);
 const [notice,say]=useState(''),[supported,allow]=useState(false),[percent,progress]=useState<number|null>(null),[preview,play]=useState(false);
 const busy=percent!==null;
 const valid=start>=0&&end<=duration&&end-start>=3&&end-start<=60;
 useEffect(()=>{
  const player=video.current!,url=URL.createObjectURL(file);
  player.src=url;
  return ()=>{job.current?.abort();player.pause();player.removeAttribute('src');player.load();URL.revokeObjectURL(url)};
 },[file]);
 useEffect(()=>{
  if(busy)return;
  const player=video.current!,screen=canvas.current!;
  let frame=0;
  function update(){
   drawVertical(player,screen,title,player.currentTime-start);
   if(!preview)return;
   if(player.ended||player.currentTime>=end){player.pause();play(false)}
   else frame=requestAnimationFrame(update);
  }
  const refresh=()=>drawVertical(player,screen,title,player.currentTime-start);
  player.addEventListener('seeked',refresh);player.addEventListener('loadeddata',refresh);
  frame=requestAnimationFrame(update);
  return ()=>{cancelAnimationFrame(frame);player.removeEventListener('seeked',refresh);player.removeEventListener('loadeddata',refresh)};
 },[title,start,end,busy,preview,file]);
 function pause(){play(false);video.current!.pause()}
 async function exportClip(){
  if(job.current||!valid)return;
  pause();const controller=new AbortController();job.current=controller;progress(0);say('');
  try{
   const clip=await renderVertical(video.current!,canvas.current!,title,start,end,controller.signal,progress);
   if(!controller.signal.aborted){onRender(clip);say('MP4 ready for review. Nothing published.')}
  }catch(e){say(controller.signal.aborted?'Export cancelled.':e instanceof Error?e.message:'Cannot encode this clip.')}
  finally{job.current=null;progress(null)}
 }
 return <section className={css.editor} aria-label="Instagram video editor">
  <video ref={video} playsInline preload="auto" hidden onLoadedMetadata={e=>{
    const player=e.currentTarget,d=player.duration;
    if(!Number.isFinite(d)||!player.videoWidth){say('Use a playable video file.');return}
    length(d);from(0);to(Math.min(60,Math.floor(d*100)/100));play(false);say('');allow(!!recordingFormat(player,canvas.current!));
  }} onError={()=>{length(0);say('This video cannot be decoded here. Try an H.264 MP4 with AAC audio.')}}/>
  <canvas ref={canvas} width={720} height={1280} aria-label="Vertical video preview"/>
  <div>
   <strong>Reel · 9:16 center crop</strong>
   <label>Opening text · first 3 seconds<input disabled={busy} value={title} maxLength={120} onChange={e=>{onEdit?.();setDraft({source:hook,text:e.target.value})}}/></label>
   <label>Start in seconds<input type="number" step="any" min="0" max={duration} disabled={busy} value={start} onChange={e=>{onEdit?.();pause();const t=Number(e.target.value);from(t);if(t>=0&&t<=duration)video.current!.currentTime=t}}/></label>
   <label>End in seconds<input type="number" step="any" min="0" max={duration} disabled={busy} value={end} onChange={e=>{onEdit?.();pause();to(Number(e.target.value))}}/></label>
   <p>{duration?('Source '+duration.toFixed(2)+'s · '+(valid?(end-start).toFixed(2)+'s selected':'Choose 3–60 seconds within this source.')):'Waiting for video'}</p>
   <button type="button" disabled={busy||!valid} onClick={()=>{
    if(preview)return pause();
    const player=video.current!;player.currentTime=start;
    void player.play().then(()=>play(true)).catch(()=>say('Playback blocked. Try another clip.'));
   }}>{preview?'Pause':'Preview with sound'}</button>
   {busy?<button type="button" onClick={()=>job.current?.abort()}>Cancel export · {percent}%</button>:<button type="button" disabled={!valid||!supported} onClick={()=>void exportClip()}>Use edited MP4</button>}
   <p role="status">{busy?'Keep this tab visible. Export plays in real time with source audio.':notice||(!supported&&duration?'This browser cannot record H.264 and AAC MP4. Try current desktop Chrome or Edge.':'Original stays unchanged.')}</p>
  </div>
 </section>
}
