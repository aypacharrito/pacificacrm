'use client';
import {useEffect,useRef,useState} from 'react';
import {TIKTOK_MAX_BYTES,tiktokPieces,type TikTokDraft,type TikTokVideo} from '../lib/tiktok';
import {useUnsavedMedia} from '../lib/unsaved-media';
import css from './InstagramWorkspace.module.css';
import SocialConnect from './SocialConnect';

type State={ready:boolean,account:{id:string,name:string}|null,items:TikTokDraft[]};
const route='/api/tiktok/videos';
const number=(value:number|null)=>value===null?'–':value.toLocaleString();

/** Sends a clip to the member's own TikTok drafts, where they add the caption, sound and audience and post it. */
export default function TikTokWorkspace({clip,caption,onEdit,onOpenSite,active=true}:{clip?:File,caption:string,onEdit:()=>void,onOpenSite?:(name:string)=>void,active?:boolean}){
 const [data,set]=useState<State>(),[videos,list]=useState<TikTokVideo[]>();
 const [busy,working]=useState(false),[message,say]=useState(''),[progress,step]=useState<number>();
 const [picked,pick]=useState<File>(),[accepted,consent]=useState<File>();
 const lock=useRef(false),file=picked||clip,account=data?.account,rights=!!file&&accepted===file;
 useUnsavedMedia(busy||!!picked);
 async function request(url=route,init?:RequestInit){
  const response=await fetch(url,{cache:'no-store',...init}),value=await response.json();
  if(!response.ok){if(response.status===403)set(undefined);throw Error(value.error||'Could not open TikTok.')}
  return value;
 }
 const act=async(body:object)=>set(await request(route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}));
 async function run(fn:()=>Promise<unknown>){
  if(lock.current)return;
  lock.current=true;working(true);say('');
  try{await fn()}catch(e){say(e instanceof Error?e.message:'Connection interrupted. Refresh to check the draft.')}
  finally{lock.current=false;working(false);step(undefined)}
 }
 async function load(){
  const next:State=await request();set(next);
  list(next.account?(await request(route+'?view=recent')).videos:undefined);
 }
 useEffect(()=>{const timer=setTimeout(()=>void run(load),0);return ()=>clearTimeout(timer)},[]); // eslint-disable-line react-hooks/exhaustive-deps
 async function send(){
  if(!account||!file||!rights)return;
  if(file.type!=='video/mp4'||file.size>TIKTOK_MAX_BYTES)throw Error('Choose an MP4 up to 128 MB. Other formats can be turned into one under Edit a clip.');
  const id=crypto.randomUUID(),pieces=tiktokPieces(file.size);
  step(0);await act({action:'start',id,account:account.id,name:file.name.slice(0,200),size:file.size,rights});
  for(let from=0;from<file.size;){
   const end=pieces.end(from);
   set(await request(route+'?id='+id+'&from='+from,{method:'PUT',headers:{'content-type':'video/mp4'},body:file.slice(from,end)}));
   from=end;step(Math.round(from/file.size*100));
  }
  pick(undefined);consent(undefined);
  say('Sent. TikTok will notify you when the draft is ready. Open that notification to add your caption and post.');
 }
 return <>
  <section className={css.account}>
   {account?<><div><strong>{account.name}</strong><p>TikTok connected</p></div><button disabled={busy} onClick={()=>void run(async()=>{
     await request('/api/tiktok/connect',{method:'POST'});list(undefined);await load();
    })}>Disconnect</button></>
    :<><div><strong>TikTok account</strong><p>{data?.ready===false?'Sending drafts from here needs Pacifica’s TikTok app set up first. You can edit clips now, and post from TikTok itself.':'Connect TikTok to send clips to your drafts and see how your videos are doing.'}</p></div>
     {data?.ready&&active&&<SocialConnect provider="TikTok" onRefresh={()=>void run(load)}/>}</>}
   {onOpenSite&&<button onClick={()=>onOpenSite('TikTok')}>Open TikTok</button>}
   <button disabled={busy} onClick={()=>void run(load)}>Refresh</button>
   <div role="status">{progress!==undefined?`Uploading ${progress}%`:busy?'Working…':message}</div>
  </section>
  <div className={css.grid}>
   <section><h2>Send to TikTok</h2>
   <fieldset disabled={busy}>
    {clip&&!picked&&<p>Using the clip from Reels · {clip.name}</p>}
    <label>{clip?'Use a different video':'Video'}<input type="file" accept="video/mp4" onChange={e=>{pick(e.target.files?.[0]);consent(undefined)}}/></label>
    <button onClick={onEdit}>Edit a clip</button>
    {caption&&<><p>{caption}</p><button onClick={()=>void run(async()=>{await navigator.clipboard.writeText(caption);say('Caption copied. Paste it in TikTok.')})}>Copy caption</button></>}
    <label><input type="checkbox" checked={rights} onChange={e=>consent(e.target.checked?file:undefined)}/> I have rights to this video and audio.</label>
    <button className={css.primary} disabled={!file||!rights||!account} onClick={()=>void run(send)}>{account?'Send to '+account.name+'’s drafts':'Send to TikTok drafts'}</button>
    <p>Nothing goes public from here. You add the caption, choose who can see it, and post in the TikTok app.</p>
   </fieldset></section>
   <section className={css.rail}><h2>Drafts sent</h2>
    {!data?.items.length&&<p>Clips you send will appear here.</p>}
    {data?.items.map(row=><article key={row.id}><strong>{row.state}</strong> · {new Date(row.created).toLocaleString()}
     <p>{row.name}{row.reason&&' · '+row.reason}</p>
     {['processing','in your TikTok inbox','check TikTok'].includes(row.state)&&<button disabled={busy} onClick={()=>void run(()=>act({action:'status',id:row.id,account:row.account}))}>Check status</button>}
     {row.state==='uploading'&&!busy&&<p>This upload stopped partway. Send the clip again.</p>}
    </article>)}
   </section>
  </div>
  {videos&&<section style={{marginTop:'var(--g-gap,16px)'}}><h2>Recent TikToks</h2>
   {!videos.length&&<p>No public videos yet.</p>}
   {videos.map(v=><article key={v.id}><strong>{v.title||'Untitled'}</strong>
    <p>{number(v.views)} views · {number(v.likes)} likes · {number(v.comments)} comments · {number(v.shares)} shares{v.created>0&&' · '+new Date(v.created).toLocaleDateString()}</p>
    {v.url&&<a href={v.url} target="_blank" rel="noreferrer">View on TikTok</a>}</article>)}
  </section>}
 </>;
}
