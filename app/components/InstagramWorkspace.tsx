'use client';
import {useEffect,useRef,useState} from 'react';
import MemberStudio from './MemberStudio';
import ArchonExperiments from './ArchonExperiments';
import InstagramEditor from './InstagramEditor';
import TikTokWorkspace from './TikTokWorkspace';
import type {Reel} from '../lib/instagram';
import css from './InstagramWorkspace.module.css';

type State={ready?:boolean,account:{username:string,id:string,expires:number}|null,items:Reel[],storage:boolean,upload?:string};
const hash=async(file:File)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
export default function InstagramWorkspace({brief,scope,owner,privateStudio,onOpenSite}:{onOpenSite?:(name:string)=>void,privateStudio?:string,scope:string,owner:boolean,brief:string}){
 const [tab,show]=useState(/\bmarketing studio\b/i.test(brief)?'Marketing Studio':/\btik ?tok\b/i.test(brief)?'TikTok':'Reels');
 const [data,set]=useState<State>(),[busy,working]=useState(false),[message,say]=useState('');
 const [source,select]=useState<File>(),[edited,render]=useState<File>(),[caption,write]=useState('');
 const [rights,consent]=useState(false),identity=useRef('');
 const [dirty,change]=useState(false);
 const [preview,url]=useState('');
 useEffect(()=>{
  if(!edited)return;
  const src=URL.createObjectURL(edited);const timer=setTimeout(()=>url(src),0);return ()=>{clearTimeout(timer);URL.revokeObjectURL(src)};
 },[edited]);
 const account=data?.account;
 const file=edited||source;
 const lock=useRef(false);
 async function request(body?:object){
  const response=await fetch('/api/instagram/reels',{cache:'no-store',...(body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})});
  const value=await response.json();
  if(!response.ok){if(response.status===403)set(undefined);throw Error(value.error||'Could not open Instagram.')}
  set(value);return value as State;
 }
 async function run(fn:()=>Promise<unknown>){
  if(lock.current)return;
  lock.current=true;working(true);say('');
  try{await fn()}catch(e){say(e instanceof Error?e.message:'Connection interrupted. Refresh to check the saved draft.')}
  finally{lock.current=false;working(false)}
 }
 useEffect(()=>{const timer=setTimeout(()=>void run(()=>request()),0);return ()=>clearTimeout(timer)},[]);
 function update(f?:File){identity.current='';url('');render(f);change(false);consent(false)}
 async function prepare(){
  if(!account||!file||!rights||file.type!=='video/mp4'||file.size>128*1024**2)throw Error('Select or render an MP4 up to 128 MB and confirm rights.');
  const fingerprint=await hash(file);
  identity.current ||= crypto.randomUUID();
  const id=identity.current;
  const saved=await request({action:'draft',id,account:account.id,caption,rights,hash:fingerprint,size:file.size});
  if(saved.upload){
   const upload=await fetch(saved.upload,{method:'PUT',body:file,credentials:'omit',referrerPolicy:'no-referrer',headers:{'Content-Type':'video/mp4','x-amz-content-sha256':fingerprint}});
   if(!upload.ok)throw Error('Upload failed. Retry with the same file.');
   await request({action:'prepare',account:account.id,id});
  }
  say('Draft saved. Check processing before publishing.');
 }
 function action(row:Reel,action:string){
  if(action==='publish'&&!window.confirm('Publish this Trial Reel to @'+account?.username+' now?\n'+row.caption+'\nVideo '+row.hash.slice(0,12)))return;
  void run(()=>request({action,id:row.id,account:row.account,approval:action==='publish'?row.hash:undefined}));
 }
 return <div className={css.page}>
  <header>
   <nav className={css.segment}>{['Reels','TikTok','Marketing Studio',...(owner?['Experiments']:[])].map(name=><button key={name} aria-pressed={name===tab} onClick={()=>show(name)}>{name}</button>)}</nav>
   {tab!=='TikTok'&&<button onClick={()=>void run(()=>request())} disabled={busy}>Refresh</button>}
  </header>
  {tab!=='TikTok'&&<section className={css.account}>
   {account?<><strong>@{account.username}</strong> · connected until {new Date(account.expires).toLocaleDateString()} <button disabled={busy} onClick={()=>void run(async()=>{
    const res=await fetch('/api/instagram/connect',{method:'POST'});if(!res.ok)throw Error('Could not disconnect.');
    set(undefined);update();await request();
   })}>Disconnect</button></>:<><div><strong>Instagram account</strong><p>{data?.ready===false?'Publishing from here needs Pacifica’s Instagram app set up first. You can edit clips now, and post from Instagram itself.':'Connect a professional account to publish. You can edit locally first.'}</p></div>{data?.ready!==false&&<a href="/api/instagram/connect">Connect Instagram</a>}</>}
   {onOpenSite&&<button onClick={()=>onOpenSite('Instagram')}>Open Instagram</button>}
   {data&&!data.storage&&<p>Private video storage is unavailable. You can still edit locally.</p>}
   <div role="status">{busy?'Working…':message}</div>
  </section>}
  {tab==='TikTok'&&<TikTokWorkspace clip={dirty?undefined:file} caption={caption} onEdit={()=>show('Reels')} onOpenSite={onOpenSite}/>}
  {tab==='Marketing Studio'&&<MemberStudio area="marketing" privateStudio={owner?privateStudio:undefined} brief={brief==="Marketing Studio"?"":brief} onDraft={value=>{identity.current='';write(value);show('Reels')}}/>}
  {owner&&tab==='Experiments'&&<ArchonExperiments scope={scope}/>}
  <div style={{display:tab==='Reels'?undefined:'none'}} className={css.grid}>
   <section><h2>Trial Reel</h2>{brief&&<p>From Cove · {brief}</p>}
   <fieldset disabled={busy}>
    <label>Original video<input type="file" accept="video/mp4,video/quicktime,video/webm" onChange={e=>{select(e.target.files?.[0]);update()}}/></label>
    {source&&<>
     <InstagramEditor key={source.name+source.lastModified} file={source} hook="" onRender={update} onEdit={()=>{update();change(true)}}/>
     {edited&&preview&&<video controls playsInline aria-label="Final MP4" src={preview}/>}</>}
    <label>Caption<textarea placeholder="Write a caption…" rows={3} maxLength={2200} value={caption} onChange={e=>{identity.current='';write(e.target.value)}}/></label>
    <p>{dirty?'Choose Use edited MP4 before uploading.':edited?'Edited MP4':'Original video'} · Manual graduation in Instagram</p>
    <label><input type="checkbox" checked={rights} onChange={e=>consent(e.target.checked)}/> I have rights to this video and audio.</label>
    <button className={css.primary} disabled={dirty||!file||!rights||!account||!data?.storage} onClick={()=>void run(prepare)}>Prepare Trial Reel</button>
    <p>You approve publication separately. Followers may still see a trial Reel.</p>
   </fieldset></section>
   <section className={css.rail}><h2>Your Reels</h2>
    {!data?.items.length&&<p>Your saved drafts and published trials will appear here.</p>}
    {data?.items.map(row=><article key={row.id}><strong>{row.state}</strong> · {new Date(row.created).toLocaleString()}
     <p>{row.caption||'No caption'}</p><small>Video {row.hash.slice(0,12)} · {Math.ceil(row.size/1048576)} MB</small>
     <div>
      {['ready','processing','publishing'].includes(row.state)&&<button disabled={busy} onClick={()=>action(row,'status')}>Check processing</button>}
      {row.state==='ready'&&<button className={css.primary} disabled={busy} onClick={()=>action(row,'publish')}>Publish Trial Reel</button>}
      {['ready','processing','upload'].includes(row.state)&&<button disabled={busy} onClick={()=>action(row,'cancel')}>Cancel</button>}
      {row.state==='published'&&<button disabled={busy} onClick={()=>action(row,'insights')}>Refresh Insights</button>}
     </div>
     {['publishing','creating','check Instagram'].includes(row.state)&&<p>Delivery unconfirmed. Check Instagram before starting another upload.</p>}
     {row.media&&<small>Media {row.media}</small>}
     {row.metrics&&<p>{Object.entries(row.metrics).map(([k,v])=>k+' '+(v??'unavailable')).join(' · ')}<br/>{new Date(row.measured!).toLocaleString()}</p>}
    </article>)}
   </section>
  </div>
 </div>
}
