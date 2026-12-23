'use client';
import {useEffect,useRef,useState} from 'react';
import {downloadClip} from '../lib/vyra-video';
import {friendlyState} from '../lib/vyra-ideas';
import {useUnsavedMedia} from '../lib/unsaved-media';
import AppTab from './AppTab';
import Icon from './Icon';
import SocialConnect from './SocialConnect';
import VyraHome,{type Topic} from './VyraHome';
import RecordingEditor from './RecordingEditor';
import FacebookDesk from './FacebookDesk';
import GoogleAdsDesk from './GoogleAdsDesk';
import InboundDesk from './InboundDesk';
import {openableSite,type SidebarApp} from '../lib/workspace-layout';
import MemberStudio from './MemberStudio';
import ArchonExperiments from './ArchonExperiments';
import InstagramEditor from './InstagramEditor';
import TikTokWorkspace from './TikTokWorkspace';
import type {Reel} from '../lib/instagram';
import css from './InstagramWorkspace.module.css';

type State={ready?:boolean,account:{username:string,id:string,expires:number}|null,items:Reel[],storage:boolean,upload?:string,quota?:{used:number,total:number}};
const hash=async(file:File)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
// Home is the only page with everything on it. The rest open from there or by asking Cove, and lead back to it.
const titles:Record<string,string>={Reels:'Your Reels',Recordings:'Edit your recordings','Google Ads':'Google Ads','Inbound calls':'Get calls'};
function entry(brief:string){
 if(/^Inbound calls\b/i.test(brief))return 'Inbound calls';
 if(/\bgoogle ads\b/i.test(brief))return 'Google Ads';
 if(/\bmarketing studio\b/i.test(brief))return 'Marketing Studio';
 if(/\btik ?tok\b/i.test(brief))return 'TikTok';
 if(/\b(?:facebook|meta ads)\b/i.test(brief))return 'Facebook';
 return 'Home';
}
export default function InstagramWorkspace({brief,scope,owner,privateStudio,workspaceId,requestedSite,active=true,insurance=false,onOpenSite,topic}:{topic?:Topic,requestedSite?:{name:string},workspaceId?:string,active?:boolean,insurance?:boolean,onOpenSite?:(name:string)=>void,privateStudio?:string,scope:string,owner:boolean,brief:string}){
 const [tab,setTab]=useState(()=>entry(brief));
 const [site,setSite]=useState<SidebarApp|null>(null);
 const [returnTab,rememberTab]=useState(()=>entry(brief));
 const [visited,visit]=useState(()=>new Set([entry(brief)]));
 const [recordingCopy,setRecordingCopy]=useState(''),[script,setScript]=useState<Topic>(),[lastTopic,rememberTopic]=useState<Topic['id']>();
 const [ad,setAd]=useState<{file:File,copy:string}>();
 const [lastBrief,remember]=useState(brief);
 const [lastSite,rememberSite]=useState<typeof requestedSite>();
 const panel=useRef<HTMLDivElement>(null);
 function show(name:string){
  if(name!=='Instagram'&&!name.endsWith(' site'))rememberTab(name);
  if(!visited.has(name))visit(new Set([...visited,name]));
  setTab(name);
  if(panel.current)panel.current.scrollTop=0;
 }
 if(lastBrief!==brief||lastSite!==requestedSite){
  const dest=entry(brief);
  const target=requestedSite&&openableSite(requestedSite.name);
  remember(brief);rememberSite(requestedSite);
  if(target){
   setSite(target);setTab(target.name==='Instagram'?target.name:target.name+' site');
  }else{setTab(dest);rememberTab(dest);visit(new Set([...visited,dest]))}
 }
 if(topic&&topic.id!==lastTopic){
  rememberTopic(topic.id);setScript(topic);setTab('Home');rememberTab('Home');visit(new Set([...visited,'Home']));
 }
 function open(name:string){
  if(!workspaceId&&onOpenSite){onOpenSite(name);return}
  const next=name==='Ads Manager'?{id:'ads',name,url:'https://adsmanager.facebook.com/'}:openableSite(name);
  if(next){setSite(next);show(next.name==='Instagram'?'Instagram':next.name+' site')}
 }
 function compose(copy:string,recordings=false){
  if(recordings)setRecordingCopy(copy);else setScript({text:copy,id:crypto.randomUUID(),script:true});
  show(recordings?'Recordings':'Home');
 }
 const siteTab=site?.name==='Instagram'?'Instagram':site?.name+' site';
 const browsing=tab==='Instagram'||(site&&tab===siteTab);
 const fileInput=useRef<HTMLInputElement>(null);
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
 useUnsavedMedia(busy||!!file||!!ad);
 const lock=useRef(false);
 const draftIds=useRef(new WeakMap<File,{account:string,id:string}>());
 const polls=useRef(0);
 const [selected,pick]=useState<string[]>([]);
 const [history,archive]=useState<{page:number,more:boolean,items:Reel[],account:string}>();
 const stop=useRef(false);
 useEffect(()=>()=>{stop.current=true},[active,tab]);
 const ready=data?.items.filter(row=>row.state==='ready')||[];
 const group=ready.filter(row=>selected.includes(row.id));
 async function readHistory(page:number){
  const r=await fetch('/api/instagram/reels?history='+page,{cache:'no-store'});
  if(!r.ok)throw Error('Could not read archived trials.');
  const result=await r.json();
  if(!account||result.account!==account.id)throw Error('Instagram account changed. Refresh first.');
  archive({...result,page});
 }
 async function request(body?:object,quota=false){
  const response=await fetch('/api/instagram/reels'+(quota?'?quota=1':''),{cache:'no-store',...(body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})});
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
 // Instagram takes a minute to process a clip. Check for the owner instead of asking them to.
 const waiting=data?.items.find(row=>row.state==='processing');
 useEffect(()=>{
  if(!waiting){polls.current=0;return}
  if(!active||tab!=='Home'||busy||polls.current>=20)return;
  const timer=setTimeout(()=>{polls.current++;void run(()=>request({action:'status',id:waiting.id,account:waiting.account}))},8000);
  return ()=>clearTimeout(timer);
 });
 function update(f?:File){identity.current='';url('');render(f);change(false);consent(false)}
 async function prepare(){
  if(!account||!file||!rights||file.type!=='video/mp4'||file.size>128*1024**2)throw Error('Select or render an MP4 up to 128 MB and confirm rights.');
  identity.current ||= crypto.randomUUID();
  await stageFile(file,caption,identity.current);
  say('Draft saved. Check processing before publishing.');
 }
 async function stageFile(file:File,caption:string,id:string,signal?:AbortSignal){
  if(!account||!data?.storage)throw Error('Check Instagram and storage in Reels.');
  const fingerprint=await hash(file);
  signal?.throwIfAborted();
  const saved=await request({action:'draft',id,account:account.id,caption,rights:true,hash:fingerprint,size:file.size});
  if(saved.upload){
   const upload=await fetch(saved.upload,{method:'PUT',body:file,signal,credentials:'omit',referrerPolicy:'no-referrer',headers:{'Content-Type':'video/mp4','x-amz-content-sha256':fingerprint}});
   if(!upload.ok)throw Error('Upload failed. Retry with the same file.');
   signal?.throwIfAborted();
   await request({action:'prepare',account:account.id,id});
  }else if(!saved.items.some(r=>r.id===id&&['processing','ready'].includes(r.state))){
   throw Error('Check this draft in Reels before continuing.');
  }
 }
 async function stageBatchClip(clip:{file:File,caption:string},signal:AbortSignal){
  // A quick status check may be running. Let it finish first.
  for(let i=0;lock.current&&i<60;i++)await new Promise(done=>setTimeout(done,250));
  if(!account||lock.current)throw Error('Instagram is still busy. Try again in a moment.');
  lock.current=true;working(true);
  try{
   const prior=draftIds.current.get(clip.file);
   const id=prior?.account===account.id?prior.id:crypto.randomUUID();
   draftIds.current.set(clip.file,{account:account.id,id});
   await stageFile(clip.file,clip.caption,id,signal);
  }finally{lock.current=false;working(false)}
 }
 function action(row:Reel,action:string){
  if(action==='publish'&&!window.confirm('Publish this Trial Reel to @'+account?.username+' now?\n'+row.caption+'\nVideo '+row.hash.slice(0,12)))return;
  void run(()=>request({action,id:row.id,account:row.account,approval:action==='publish'?row.hash:undefined}));
 }
 function publishGroup(group:Reel[]){
  if(!account||!group.length||group.length>6||lock.current)return;
  if(new Set(group.map(r=>r.hash)).size!==group.length){say('Remove duplicate videos before publishing.');return}
  const list=group.map((r,i)=>(i+1)+'. Video '+r.hash.slice(0,12)+' · '+(r.caption||'No caption')).join('\n\n');
  if(!window.confirm('Approve these '+group.length+' Trial Reels for @'+account.username+' now?\n\n'+list+'\n\nThe group stops at the first issue. Published clips stay live.'))return;
  stop.current=false;
  void run(async()=>{
   const fresh=await request(undefined,true);
   if(fresh.account?.id!==account.id||!fresh.quota||fresh.quota.total-fresh.quota.used<group.length)throw Error('Check the account and remaining API quota before publishing this group.');
   if(!group.every(r=>fresh.items.some(x=>x.id===r.id&&x.state==='ready'&&x.hash===r.hash&&x.caption===r.caption)))throw Error('This group changed. Review the refreshed list.');
   let done=0;
   for(const row of group){
    if(stop.current)break;
    say('Publishing '+(done+1)+' of '+group.length+'…');
    try{
     const state=await request({action:'publish',id:row.id,account:row.account,approval:row.hash});
     if(!state.items.some(r=>r.id===row.id&&r.state==='published'))throw Error();
     done++;
    }catch{
     pick([]);throw Error(done+' confirmed. Group stopped. Check Instagram and refresh before retrying.');
    }
   }
   pick([]);say(done+' of '+group.length+' confirmed.');
  });
 }
 function attachAd(clip:File,copy:string){
  if(ad&&!window.confirm('Replace the recording currently attached to Facebook?'))return;
  setAd({file:clip,copy});show('Facebook');
 }
 function attach(clip:File,copy:string){
  if((file||caption.trim())&&!window.confirm('Replace the current clip and caption in Reels?'))return;
  if(fileInput.current)fileInput.current.value='';
  select(clip);update();write(copy);show('Reels');
 }
 return <div ref={panel} className={css.page} data-browsing={Boolean(browsing)}>
  {tab!=='Home'&&!browsing&&<header className={css.back}>
   <button className="vyra-return" onClick={()=>show('Home')}><Icon name="back" size={16} inline/>Vyra</button><h1>{titles[tab]??tab}</h1>
   {tab==='Reels'&&<button onClick={()=>void run(()=>request())} disabled={busy}>Refresh</button>}
  </header>}
  {visited.has('Home')&&<div hidden={tab!=='Home'}><VyraHome insurance={insurance} active={active&&tab==='Home'} topic={script} busy={busy} message={message}
   username={account?.username} storage={!!data?.storage} items={data?.items||[]} show={show} open={open} experiments={owner}
   connect={data?.ready&&!account&&active?<SocialConnect provider="Instagram" onRefresh={()=>void run(()=>request())}/>:null}
   onStage={stageBatchClip} onPublish={publishGroup} onStop={()=>{stop.current=true}} onRefresh={()=>void run(()=>request())}/></div>}
  {site&&active&&workspaceId&&<div className={css.browser} style={{display:browsing?undefined:'none'}}>
    <AppTab key={site.url} app={site} workspaceId={scope} visible={!!browsing} onReturn={()=>show(returnTab)}/>
  </div>}
  {tab==='Reels'&&<section className={css.account}>
   {account?<><div><strong>@{account.username}</strong><p>Connected until {new Date(account.expires).toLocaleDateString()}</p></div><button disabled={busy} onClick={()=>void run(async()=>{
    const res=await fetch('/api/instagram/connect',{method:'POST'});if(!res.ok)throw Error('Could not disconnect.');
    set(undefined);update();await request();
   })}>Disconnect</button></>:<><div><strong>Instagram account</strong><p>{data?.ready===false?'Publishing from here needs Pacifica’s Instagram app set up first. You can edit clips now, and post from Instagram itself.':'Connect a professional account to publish. You can edit locally first.'}</p></div>{data?.ready&&active&&<SocialConnect provider="Instagram" onRefresh={()=>void run(()=>request())}/>}</>}
   <button onClick={()=>open('Instagram')}>Open Instagram</button>
   {account&&<div><button disabled={busy} onClick={()=>void run(async()=>{
    const fresh=await request(undefined,true);
    if(!fresh.quota)say('Quota unavailable. Recheck your account.');
   })}>Check daily limit</button>
   {data?.quota&&<p>{data.quota.used} of {data.quota.total} posts used in the last 24 hours. Instagram may allow fewer trials.</p>}</div>}
   {data&&!data.storage&&<p>Private video storage is unavailable. You can still edit locally.</p>}
   <div role="status">{busy?'Working…':message}</div>
  </section>}
  {visited.has('TikTok')&&<div hidden={tab!=='TikTok'}><TikTokWorkspace active={active&&tab==='TikTok'} clip={dirty?undefined:file} caption={caption} onEdit={()=>show('Reels')} onOpenSite={open}/></div>}
  {visited.has('Inbound calls')&&<div hidden={tab!=='Inbound calls'}><InboundDesk active={active&&tab==='Inbound calls'} show={show} open={open}/></div>}
  {visited.has('Google Ads')&&<div hidden={tab!=='Google Ads'}><GoogleAdsDesk open={open}/></div>}
  {visited.has('Facebook')&&<div hidden={tab!=='Facebook'}><FacebookDesk active={active&&tab==='Facebook'} ad={ad} clearAd={()=>setAd(undefined)} insurance={insurance} clip={dirty?undefined:file} caption={caption} onVideo={compose} open={open}/></div>}
  {visited.has('Recordings')&&<div hidden={tab!=='Recordings'}><RecordingEditor active={active&&tab==='Recordings'} copy={recordingCopy} onAttach={attach} onFacebook={attachAd}/></div>}
  {visited.has('Marketing Studio')&&<div hidden={tab!=='Marketing Studio'}><MemberStudio area="marketing" privateStudio={owner?privateStudio:undefined} brief={entry(brief)==='Marketing Studio'&&brief!=='Marketing Studio'?brief:''} onVideo={compose} onDraft={value=>{identity.current='';write(value);show('Reels')}}/></div>}
  {owner&&tab==='Experiments'&&<ArchonExperiments scope={scope}/>}
  <div style={{display:tab==='Reels'?undefined:'none'}} className={css.grid}>
   <section><h2>Post your own video</h2>{brief&&<p>From Cove · {brief}</p>}
   <fieldset disabled={busy}>
    <label>Video<input ref={fileInput} type="file" accept="video/mp4,video/quicktime,video/webm" onChange={e=>{select(e.target.files?.[0]);update()}}/></label>
    <button onClick={()=>compose(caption,true)}>Join or trim recordings</button>
    {source&&<>
     <p>{source.name}</p>
     <InstagramEditor key={source.name+source.lastModified} file={source} hook="" onRender={update} onEdit={()=>{update();change(true)}}/>
     {edited&&preview&&<video controls playsInline aria-label="Final MP4" src={preview}/>}</>}
    {file&&!dirty&&file.type==='video/mp4'&&<button onClick={()=>downloadClip(file)}>Download MP4</button>}
    <label>Caption<textarea aria-label="Reel caption" placeholder="Write a caption…" rows={3} maxLength={2200} value={caption} onChange={e=>{identity.current='';write(e.target.value)}}/></label>
    {dirty&&<p>Choose Use edited MP4 before sending.</p>}
    <label><input type="checkbox" checked={rights} onChange={e=>consent(e.target.checked)}/> I have rights to this video and audio.</label>
    <button className={css.primary} disabled={dirty||!file||!rights||!account||!data?.storage} onClick={()=>void run(prepare)}>Send to Instagram</button>
    <p>Nothing goes public until you press Post. Followers may still come across a trial.</p>
   </fieldset></section>
   <section className={css.rail}><h2>Trials</h2>
    {account&&<div>
     <button disabled={busy} onClick={()=>void run(()=>readHistory(0))}>View archive</button>
     {data?.items.some(r=>['published','cancelled','failed'].includes(r.state))&&<button disabled={busy} onClick={()=>void run(async()=>{
      await request({action:'archive',account:account.id});archive(undefined);say('Finished trials moved to the archive.');
     })}>Archive finished</button>}
     {history&&history.account===account.id&&<div className={css.take}>
      <h3>Trial archive</h3>
      <p>Published, cancelled and failed trials. Metrics reflect the last refresh before archiving.</p>
      {!history.items.length&&<p>No archived trials yet.</p>}
      {history.items.map(r=><article key={r.id}><strong>{r.state} · {new Date(r.created).toLocaleDateString()}</strong>
       <p>{r.caption||'No caption'}</p><small>Video {r.hash.slice(0,12)} {r.media&&' · Media '+r.media}</small>
       {r.metrics&&<p>{Object.entries(r.metrics).map(([k,v])=>k+' '+(v??'unavailable')).join(' · ')}</p>}
      </article>)}
      <button disabled={busy||!history.page} onClick={()=>void run(()=>readHistory(history.page-1))}>Newer</button>
      <button disabled={busy||!history.more} onClick={()=>void run(()=>readHistory(history.page+1))}>Older</button>
      <button onClick={()=>archive(undefined)}>Close archive</button>
     </div>}
    </div>}
    {ready.length>1&&<p>Select up to six ready clips. Check the captions and videos before approving. Trial limits can be lower than the API quota.</p>}
    {group.length>0&&(busy?<button onClick={()=>{stop.current=true}}>Stop after current request</button>:
     <button onClick={()=>publishGroup(group)}>Review and publish selected ({group.length})</button>)}
    {!data?.items.length&&<p>Your saved drafts and published trials will appear here.</p>}
    {data?.items.map(row=><article key={row.id}><strong>{friendlyState[row.state]??row.state}</strong> · {new Date(row.created).toLocaleDateString()}
     <p>{row.caption||'No caption'}</p>
     <div>
      {row.state==='ready'&&(ready.length>1||group.length>0)&&<label><input type="checkbox" checked={selected.includes(row.id)}
       disabled={busy||(group.length>=6&&!selected.includes(row.id))}
       onChange={e=>pick(e.target.checked?[...group.map(r=>r.id),row.id]:selected.filter(id=>id!==row.id))}/>Include this Trial Reel</label>}
      {['ready','processing','publishing'].includes(row.state)&&<button disabled={busy} onClick={()=>action(row,'status')}>Check processing</button>}
      {row.state==='ready'&&<button className={css.primary} disabled={busy} onClick={()=>action(row,'publish')}>Post trial</button>}
      {['ready','processing','upload'].includes(row.state)&&<button disabled={busy} onClick={()=>action(row,'cancel')}>Cancel</button>}
      {row.state==='published'&&<button disabled={busy} onClick={()=>action(row,'insights')}>Update views</button>}
     </div>
     {['publishing','creating','check Instagram'].includes(row.state)&&<p>Delivery unconfirmed. Check Instagram before starting another upload.</p>}
     {row.metrics&&<p>{Object.entries(row.metrics).map(([k,v])=>k+' '+(v??'unavailable')).join(' · ')}{row.measured&&<><br/>{new Date(row.measured).toLocaleString()}</>}</p>}
    </article>)}
   </section>
  </div>
 </div>
}
