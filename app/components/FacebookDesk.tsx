'use client';
import {useEffect,useRef,useState} from 'react';
import {downloadClip} from '../lib/vyra-video';
import {LocalPreview} from './RecordingEditor';
import FacebookAccess from './FacebookAccess';
import css from './InstagramWorkspace.module.css';

const ideas=[
 ['Compare quotes','Two auto quotes, two prices?','Check whether both list the same limits and deductibles.','Call our independent agency for a side-by-side review.'],
 ['Renewal','What changed on your renewal?','Line up the old and new policy dates, drivers and deductibles.','Call our independent agency to review your options.'],
 ['New car','Picking up a car this weekend?','Have the VIN and pickup date ready before asking for a quote.','Call our independent agency to request a quote.'],
 ['Quote help','Stuck on a question in an auto quote?','Tell us which part is unclear. Keep personal details out of comments.','Call our independent agency for help with your quote.']
];
type Result={goal:string,draft:string,spend:string,calls:string,qualified:string,quoted:string,issued:string,kind:string};
type Row={id:string,data:Result,at:number};
const route='/api/ai/studio?area=marketing';
const initial={spend:'',calls:'',qualified:'',quoted:'',issued:''};
const metrics={spend:'Spend ($)',calls:'Calls',qualified:'Qualified calls',quoted:'Quotes',issued:'Policies issued'};
function cost(data:typeof initial){
 return data.spend!==''&&Number(data.qualified)>0?'$'+(Number(data.spend)/Number(data.qualified)).toFixed(2)+' per qualified call':'';
}

export default function FacebookDesk({insurance,clip,caption,onVideo,open,active,ad,clearAd}:{active:boolean,ad?:{file:File,copy:string},clearAd:()=>void,insurance:boolean,clip?:File,caption:string,onVideo:(text:string,recordings?:boolean)=>void,open:(name:string)=>void}){
 const [name,rename]=useState(''),[copy,write]=useState(''),[results,update]=useState(initial);
 const [history,list]=useState<Row[]>([]),[busy,working]=useState(false),[message,say]=useState('');
 const pending=useRef(new Map<string,string>());
 const [loading,wait]=useState(true);
 useEffect(()=>{
  const controller=new AbortController();
  void fetch(route,{cache:'no-store',signal:controller.signal}).then(async r=>{
   if(!r.ok)throw Error();
   const value=await r.json();
   if(!controller.signal.aborted)list(value.records.filter((row:Row)=>row.data.kind==='facebook'));
  }).catch(()=>{if(!controller.signal.aborted)say('Saved ads are unavailable. You can still edit and copy a draft.')})
    .finally(()=>{if(!controller.signal.aborted)wait(false)});
  return ()=>controller.abort();
 },[]);
 function fill(goal:string,draft:string,values=initial){
  if(ad){
   if(!window.confirm('Switch drafts and detach this video? Your export stays in Create video.'))return;
   clearAd();
  }
  rename(goal);write(draft);update(values);say('');
 }
 const hasResults=Object.values(results).some(s=>s!=='');
 const counts=[results.calls,results.qualified,results.quoted,results.issued].map(Number);
 const invalid=hasResults&&(Object.values(results).some(v=>v===''||!Number.isFinite(Number(v))||Number(v)<0)||counts.some((n,i)=>!Number.isSafeInteger(n)||(i>0&&n>counts[i-1])));
 async function save(){
  const data={kind:'facebook',goal:name.trim(),draft:copy.trim(),...results};
  if(busy||invalid||!data.goal||!data.draft)return;
  const key=JSON.stringify(data),id=pending.current.get(key)??crypto.randomUUID();
  pending.current.set(key,id);working(true);say('');
  try{
   const response=await fetch(route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,data})});
   const value=await response.json();
   if(!response.ok)throw Error(value.error||'Unable to save.');
   list(value.records.filter((row:Row)=>row.data.kind==='facebook'));
   say('Saved for review. No ad was submitted.');
  }catch(e){say(e instanceof Error?e.message:'Check your connection and retry.')}
  finally{working(false)}
 }
 return <>
  <section className={css.account}>
   <div><strong>Facebook &amp; Instagram ads</strong><p>Sign in to Meta to choose a Page, upload a video or review a budget.</p></div>
   <div><button onClick={()=>open('Facebook')}>Open Facebook</button>
    <button onClick={()=>open('Meta Business Suite')}>Business Suite</button>
    <button onClick={()=>open('Ads Manager')}>Ads Manager</button></div>
  </section>
  <FacebookAccess/>
  <details className={css.launch}>
   <summary>Before you spend on a call ad</summary>
   <p>Vyra prepares drafts. Confirm the following in Meta before placing an ad.</p>
   <ol>
    <li>In Business Suite, confirm the Page and who can manage its ads.</li>
    <li>In Ads Manager, check the ad account, billing, account restrictions and destination.</li>
    {insurance&&<li>For a US auto quote ad, review the Financial products and services category in Meta. Keep the eligible adult audience broad. Compare quote shopping, renewal and first-policy messages in separate tests.</li>}
    <li>Call the advertised number from another phone. Check who answers and what happens after hours.</li>
    <li>Watch the exported video with sound. Verify the business name, rights{insurance?', license line and any carrier permissions':''}.</li>
    <li>Check the placement preview, call button, staffed schedule and total spend limit before approving.</li>
   </ol>
  </details>
  <div className={css.grid}><section><h2>Draft a call ad</h2>
   {insurance&&<><p>Start with a question from a driver. Change one thing per test.</p>
    {ideas.map(([title,...lines])=><button key={title} disabled={busy} onClick={()=>fill(title,lines.join('\n'))}>{title}</button>)}</>}
   <fieldset disabled={busy}>
    <label>Campaign and variation<input placeholder="Call ad A" maxLength={120} value={name} onChange={e=>rename(e.target.value)}/></label>
    <label>Ad text<textarea rows={5} maxLength={2200} value={copy} onChange={e=>write(e.target.value)}/></label>
    {caption&&<button onClick={()=>write(caption)}>Use Reel caption</button>}
    <button onClick={()=>onVideo(copy,true)}>Upload MP4s</button>
    <button disabled={!copy.trim()} onClick={()=>onVideo(copy)}>Make video from ad</button>
    <button disabled={!copy.trim()} onClick={async()=>{try{await navigator.clipboard.writeText(copy);say('Draft copied. Review before posting.')}catch{say('Select the ad text to copy it manually.')}}}>Copy ad text</button>
    {ad?<div>
     <LocalPreview file={ad.file} active={active} label="Facebook ad preview"/>
     <p>{ad.file.name} · Download this MP4 and select it in Ads Manager. Saving the draft keeps text and results only.</p>
     {ad.copy&&ad.copy!==copy&&<button onClick={()=>{if(!copy||window.confirm('Replace the current ad text with the video caption?'))write(ad.copy.slice(0,2200))}}>Use video caption</button>}
     <button onClick={()=>downloadClip(ad.file)}>Download MP4 for Meta</button>
     <button onClick={clearAd}>Detach video</button>
    </div>:clip?.type==='video/mp4'&&<div><p>From Reels · {clip.name}</p><button onClick={()=>downloadClip(clip)}>Download MP4 for Meta</button></div>}
    <p>{insurance?'Add the approved agency identity and license. Avoid carrier branding. ':''}Verify the Call Now number, staffed hours and budget before publishing in Meta.</p>
    <button className={css.primary} disabled={loading||invalid||!copy.trim()||!name.trim()} onClick={()=>void save()}>{hasResults?'Save results':'Save ad draft'}</button>
   </fieldset>
   <p role="status">{message}</p>
  </section>
  <div className={css.rail}><section><h2>Call results</h2>
   <p>Optional totals for this variation. Count unanswered calls in Calls. Count only people who requested a quote as qualified.</p>
   <fieldset className={css.fields} disabled={busy}>{(Object.keys(metrics) as (keyof typeof metrics)[]).map(k=>
    <label key={k}>{metrics[k]}<input type="number" min="0" step={k==='spend'?'0.01':1} value={results[k]} onChange={e=>update({...results,[k]:e.target.value})}/></label>)}</fieldset>
   {invalid?<p>Fill in all totals, including zeros. Each step can only count people from the preceding step.</p>:<strong>{cost(results)}</strong>}
   {hasResults&&<button disabled={busy} onClick={()=>update(initial)}>Clear totals</button>}
  </section>
  <section className={css.saved}><h2>Saved ads</h2>
   {!history.length&&<p>{loading?'Loading…':'Save a draft to track results here.'}</p>}
   {history.map(({id,at,data})=><article key={id}><strong>{data.goal}</strong>
    <small>{new Date(at).toLocaleString()} {cost(data)}</small>
    {data.calls!==''&&<p>{data.calls} calls · {data.qualified} qualified · {data.quoted} quotes · {data.issued} issued</p>}
    <button disabled={busy} onClick={()=>fill(data.goal,data.draft,{calls:data.calls,spend:data.spend,qualified:data.qualified,quoted:data.quoted,issued:data.issued})}>Load variation</button>
   </article>)}
  </section></div></div>
 </>
}
