'use client';
import {useEffect,useRef,useState} from 'react';
import type {Reel} from '../lib/instagram';
import type {Pilot} from '../lib/inbound-ad';
import {friendlyState,ideaPrompt,readIdeas,starterIdeas,starterTopics,type Ideas} from '../lib/vyra-ideas';
import {downloadClip,makeVideo,messageLimit,paintScene,scenesFor} from '../lib/vyra-video';
import {exportTakes,inspectTake,type Take} from '../lib/vyra-takes';
import {useUnsavedMedia} from '../lib/unsaved-media';
import {LocalPreview} from './RecordingEditor';
import Icon from './Icon';
import css from './VyraHome.module.css';
import type {ReactNode} from 'react';

export type Topic={text:string,id:number|string,script?:boolean};
export const displayPhone=(n:string)=>n.replace(/^\+1(\d{3})(\d{3})(\d{4})$/,'($1) $2-$3');

/** The video itself, drawn the same way the finished file is. It plays while pointed at. */
function Scene({lines,brand,playing,tone=0}:{tone?:number,lines:string[],brand:string,playing:boolean}){
 const canvas=useRef<HTMLCanvasElement>(null);
 const words=lines.join('\n');
 useEffect(()=>{
  const node=canvas.current!,scenes=words.split('\n');
  let frame=0,start=0;
  const still=()=>paintScene(node,scenes,brand,1.4,tone);
  if(!playing||window.matchMedia?.('(prefers-reduced-motion: reduce)').matches){still();return}
  const draw=(now:number)=>{
   start||=now;const t=(now-start)/1000;
   if(t>=12){still();return}
   paintScene(node,scenes,brand,t,tone);frame=requestAnimationFrame(draw);
  };
  frame=requestAnimationFrame(draw);
  return ()=>cancelAnimationFrame(frame);
 },[words,brand,playing,tone]);
 return <canvas ref={canvas} width={360} height={640} aria-hidden="true"/>;
}
/** The owner's own recording with the words on top. */
function Recording({file,line,brand,playing}:{file:File,line:string,brand:string,playing:boolean}){
 const video=useRef<HTMLVideoElement>(null);
 useEffect(()=>{const node=video.current!,url=URL.createObjectURL(file);node.src=url;return ()=>{node.removeAttribute('src');URL.revokeObjectURL(url)}},[file]);
 useEffect(()=>{if(playing)void video.current?.play()?.catch(()=>{});else video.current?.pause()},[playing]);
 return <><video ref={video} muted playsInline loop preload="auto"/><span className={css.words}><b>{line}</b>{brand}</span></>;
}

type Props={
 insurance:boolean,active:boolean,topic?:Topic,busy:boolean,message:string,
 username?:string,storage:boolean,items:Reel[],connect:ReactNode,
 onStage:(clip:{file:File,caption:string},signal:AbortSignal)=>Promise<void>,
 onPublish:(rows:Reel[])=>void,onStop:()=>void,onRefresh:()=>void,show:(name:string)=>void,open:(name:string)=>void,experiments:boolean,
};
export default function VyraHome({insurance,active,topic,busy,message,username,storage,items,connect,onStage,onPublish,onStop,onRefresh,show,open,experiments}:Props){
 const [ideas,setIdeas]=useState<Ideas>(()=>starterIdeas(insurance)),[subject,setSubject]=useState('');
 const [chosen,choose]=useState([0,1,2]),[playing,play]=useState(0),[editing,edit]=useState(false);
 const [typedBrand,setBrand]=useState<string>(),[pilot,setPilot]=useState<Pilot>();
 const [take,setTake]=useState<Take>(),[clips,keep]=useState<Record<number,File>>({});
 const [work,report]=useState(''),[at,point]=useState<{index:number,percent:number}>(),[notice,say]=useState(''),[tooLong,suggestTrim]=useState(false);
 const [handled,handle]=useState<Topic['id']>();
 const job=useRef<AbortController|null>(null),rendering=useRef(false),written=useRef(''),seen=useRef<string[]>([]),picker=useRef<HTMLInputElement>(null);
 const brand=typedBrand??(pilot?.name&&pilot.license?pilot.name+' · CA Lic. '+pilot.license:'');
 const working=!!work||busy;
 useUnsavedMedia(!!work||!!take||Object.keys(clips).length>0);
 // Recording plays in real time and has to stay on screen. Cove can keep writing while you look elsewhere.
 useEffect(()=>()=>{if(rendering.current)job.current?.abort()},[active]);
 useEffect(()=>()=>job.current?.abort(),[]);
 useEffect(()=>{
  if(!active||!insurance)return;
  const controller=new AbortController();
  void fetch('/api/vyra/inbound',{cache:'no-store',signal:controller.signal}).then(async r=>{
   if(!r.ok)return;
   const info=await r.json();
   if(!controller.signal.aborted&&info?.line)setPilot(info);
  }).catch(()=>{});
  return ()=>controller.abort();
 },[active,insurance]);

 async function run(label:string,task:(signal:AbortSignal)=>Promise<void>){
  if(job.current)return;
  const controller=new AbortController();job.current=controller;
  report(label);say('');suggestTrim(false);
  try{await task(controller.signal)}
  catch(e){say(controller.signal.aborted?'Stopped.':e instanceof Error?e.message:'Check your connection and try again.')}
  finally{job.current=null;rendering.current=false;report('');point(undefined)}
 }
 function change(next:Ideas){setIdeas(next);keep({});say('')}
 function write(text:string){
  const about=text.trim();
  if(!about)return;
  void run('Cove is writing three ideas…',async signal=>{
   // Asking again about the same thing should bring different openings.
   if(written.current!==about)seen.current=[];
   const response=await fetch('/api/ai/studio?area=marketing',{method:'POST',signal,headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action:'ask',prompt:ideaPrompt(about,seen.current)})});
   const reply=await response.json();
   if(!response.ok)throw Error(reply.error||'Cove couldn’t write this one. Try again.');
   const next=readIdeas(String(reply.answer||''));
   if(!next)throw Error('Cove’s answer didn’t fit three short videos. Try again or say it another way.');
   written.current=about;seen.current=[...seen.current,...next.openings];
   change(next);choose([0,1,2]);play(0);
  });
 }
 const request=useRef(write);
 useEffect(()=>{request.current=write});
 // A request made to Cove, or words handed over from another Vyra screen.
 if(topic&&topic.id!==handled){
  handle(topic.id);
  if(topic.script){
   const [opening,detail,action]=scenesFor(topic.text);
   setIdeas({openings:[opening],detail,action});keep({});choose([0]);play(0);edit([opening,detail,action].some(l=>!l||l.length>messageLimit));
  }else if(topic.text)setSubject(topic.text);
 }
 useEffect(()=>{if(topic?.text&&!topic.script)request.current(topic.text)},[topic]);

 function addRecording(file:File){
  void run('Opening your video…',async signal=>{
   const next=await inspectTake(file,signal);
   if(next.duration<10||next.duration>60){suggestTrim(next.duration>60);throw Error(next.duration>60?'That video is over a minute.':'Use a video of at least 10 seconds.')}
   setTake({...next,tighten:false});keep({});
  });
 }
 const cards=ideas.openings.map(opening=>[opening,ideas.detail,ideas.action]);
 const picked=chosen.filter(i=>i<cards.length).toSorted((a,b)=>a-b);
 const incomplete=cards.some(lines=>lines.some(l=>!l.trim()||l.length>messageLimit))||brand.length>50;
 async function build(signal:AbortSignal){
  const done={...clips};rendering.current=true;
  const canvas=document.createElement('canvas');canvas.width=720;canvas.height=1280;
  for(const [n,index] of picked.entries()){
   if(done[index])continue;
   signal.throwIfAborted();
   report('Making video '+(n+1)+' of '+picked.length+'. Keep this screen open.');
   const lines=cards[index],progress=(percent:number)=>point({index,percent});
   const made=take?await exportTakes([take],{opening:lines[0],detail:lines[1],action:lines[2],identity:brand},signal,progress):
    await makeVideo(canvas,lines,brand,signal,progress,index);
   signal.throwIfAborted();
   done[index]=new File([made],'vyra-video-'+(index+1)+'.mp4',{type:'video/mp4'});
   keep({...done});
  }
  return done;
 }
 const caption=(index:number)=>[...cards[index],brand.trim()].filter(Boolean).join('\n');
 function save(){void run('Making your videos…',async signal=>{const files=await build(signal);for(const i of picked)downloadClip(files[i]);say('Saved to your Downloads.')})}
 function send(){
  if(!username)return;
  void run('Making your videos…',async signal=>{
   const files=await build(signal);
   for(const [n,index] of picked.entries()){
    signal.throwIfAborted();
    report('Sending '+(n+1)+' of '+picked.length+' to Instagram…');
    await onStage({file:files[index],caption:caption(index)},signal);
    keep(old=>{const next={...old};delete next[index];return next});
    choose(list=>list.filter(i=>i!==index));
   }
   say('Sent. They’ll be ready to post below in a minute. Nothing is public yet.');
  });
 }
 const ready=items.filter(r=>r.state==='ready').slice(0,6),views=(r:Reel)=>Number(r.metrics?.views??0);
 const live=items.filter(r=>r.state==='published'&&views(r)>0),best=live.length>1?live.reduce((a,b)=>views(b)>views(a)?b:a):undefined;
 const line=pilot?.line;
 return <div className={css.home}>
  <form className={css.ask} onSubmit={e=>{e.preventDefault();write(subject)}}>
   <h2>What should your next video be about?</h2>
   <div className={css.bar}>
    <input aria-label="Video idea" maxLength={400} value={subject} placeholder={insurance?'Someone’s renewal went up…':'Something your customers ask…'} onChange={e=>setSubject(e.target.value)}/>
    <button type="submit" className={css.go} disabled={!subject.trim()||working}><Icon name="spark" size={18}/>Make videos</button>
   </div>
   <div className={css.chips}>{starterTopics(insurance).map(name=><button type="button" key={name} disabled={working} onClick={()=>{setSubject(name);write(name)}}>{name}</button>)}</div>
  </form>

  <div className={css.columns}>
   <section className={css.studio} aria-label="Your videos">
    <div className={css.phones} data-count={cards.length} aria-busy={work.startsWith('Cove')}>
     {cards.map((lines,index)=>{
      const on=chosen.includes(index),clip=clips[index];
      return <article key={index} className={css.phone} data-on={on} onPointerEnter={()=>play(index)} onFocus={()=>play(index)}>
       {clip?<LocalPreview file={clip} active={active&&!work} label={'Finished video '+(index+1)}/>:
        take?<Recording file={take.file} line={lines[0]} brand={brand} playing={active&&!work&&playing===index}/>:
        <Scene tone={index} lines={lines} brand={brand} playing={active&&!work&&playing===index}/>}
       <button type="button" className={css.pick} aria-pressed={on} disabled={working} aria-label={(on?'Leave out: ':'Use: ')+lines[0]} title={on?'Leave this one out':'Use this one'}
        onClick={()=>choose(on?chosen.filter(i=>i!==index):[...chosen,index])}>{on&&<Icon name="check" size={16}/>}</button>
       {at?.index===index&&<span className={css.progress} style={{width:at.percent+'%'}}/>}
      </article>;
     })}
    </div>
    <div className={css.actions}>
     {work?<button type="button" onClick={()=>job.current?.abort()}>Stop</button>:<>
      {username&&storage?<button type="button" className={css.go} disabled={busy||!picked.length||incomplete} onClick={send}><Icon name="sendUp" size={16}/>Send {picked.length||''} to Instagram</button>:connect}
      <button type="button" disabled={busy||!picked.length||incomplete} onClick={save}><Icon name="download" size={16}/>Save</button>
      <button type="button" aria-expanded={editing} onClick={()=>edit(!editing)}><Icon name="edit" size={16}/>Edit words</button>
      {take?<button type="button" onClick={()=>{setTake(undefined);keep({})}}>Remove my video</button>:
       <button type="button" disabled={busy} onClick={()=>picker.current?.click()}><Icon name="camera" size={16}/>Use my own video</button>}
      <input ref={picker} hidden type="file" aria-label="Your own video" accept=".mp4,video/mp4" onChange={e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value='';if(f)addRecording(f)}}/>
     </>}
     <p role="status">{work||notice||message}{tooLong&&<> <button type="button" onClick={()=>show('Recordings')}>Trim it</button></>}</p>
    </div>
    {editing&&<fieldset className={css.words3} disabled={working}>
     {ideas.openings.map((text,i)=><label key={i}>{ideas.openings.length>1?'Opening '+(i+1):'Opening'}<input maxLength={messageLimit} value={text} onChange={e=>change({...ideas,openings:ideas.openings.map((old,j)=>j===i?e.target.value:old)})}/></label>)}
     <label>Middle<input maxLength={messageLimit} value={ideas.detail} onChange={e=>change({...ideas,detail:e.target.value})}/></label>
     <label>Ending<input maxLength={messageLimit} value={ideas.action} onChange={e=>change({...ideas,action:e.target.value})}/></label>
     <label>{insurance?'Agency name and license':'Business name'}<input maxLength={50} value={brand} onChange={e=>{setBrand(e.target.value);keep({})}}/></label>
    </fieldset>}
    {insurance&&!brand.trim()&&!work&&<p className={css.warn}>Add your agency name and license before posting. <button type="button" onClick={()=>edit(true)}>Add it</button></p>}
   </section>

   <aside className={css.side}>
    {pilot&&<section className={css.calls}>
     <span className={css.badge}><Icon name="dial" size={20}/></span>
     <h3>{pilot.receipt?'Your call ad is with Google':'Get people calling you'}</h3>
     <strong className={css.number}>{pilot.phone?displayPhone(pilot.phone):'No number found'}</strong>
     {line?.answered!==undefined&&<div className={css.tally}><span><b>{line.answered}</b>answered</span><span data-missed={!!line.missed}><b>{line.missed}</b>missed</span><small>last 48 hours</small></div>}
     <button type="button" className={css.go} onClick={()=>show('Inbound calls')}>{pilot.receipt?'See the ad':'Set up a call ad'}</button>
    </section>}
    <section>
     <h3>Accounts</h3>
     <button type="button" className={css.account} onClick={()=>open('Instagram')}><Icon name="camera" size={18}/><span>Instagram<small>{username?'@'+username:'Not connected'}</small></span><i data-on={!!username}/></button>
     {['TikTok','Facebook','Google Ads'].map(name=><button type="button" key={name} className={css.account} onClick={()=>show(name)}><Icon name={name==='TikTok'?'film':name==='Facebook'?'users':'search'} size={18}/><span>{name}</span><Icon name="chevron" size={16}/></button>)}
     {experiments&&<button type="button" className={css.account} onClick={()=>show('Experiments')}><Icon name="activity" size={18}/><span>Experiments</span><Icon name="chevron" size={16}/></button>}
    </section>
   </aside>
  </div>

  {(items.length>0||!!username)&&<section className={css.posted} aria-label="On Instagram">
   <header><h3>On Instagram</h3>
    <div>{busy&&message.startsWith('Publishing')?<button type="button" onClick={onStop}>Stop after this one</button>:
     ready.length>0&&<button type="button" className={css.go} disabled={working} onClick={()=>onPublish(ready)}>Post {ready.length} {ready.length===1?'trial':'trials'}</button>}
     <button type="button" disabled={working} aria-label="Refresh" title="Refresh" onClick={onRefresh}><Icon name="refresh" size={16}/></button>
     <button type="button" onClick={()=>show('Reels')}>Details</button></div>
   </header>
   <div className={css.strip}>{items.slice(0,12).map((row,index)=><article key={row.id}>
    <div><Scene lines={scenesFor(row.caption).map(s=>s.slice(0,messageLimit)||' ')} tone={index%3} brand="" playing={false}/>{row===best&&<em>Best so far</em>}</div>
    <strong data-state={row.state}>{friendlyState[row.state]??row.state}</strong>
    {row.metrics&&<small>{Number(row.metrics.views??0).toLocaleString()} views{row.metrics.likes!=null&&' · '+row.metrics.likes.toLocaleString()+' likes'}</small>}
   </article>)}</div>
   <p>{items.length?'Trials are shown to people who don’t follow you first. You approve every post.':'Videos you send show up here with their views.'}</p>
  </section>}
 </div>;
}
