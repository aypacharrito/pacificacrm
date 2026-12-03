'use client';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {visibleNoteReminders,type NoteReminder} from '../lib/note-reminders';
import Icon from "./Icon";
import {useLanguage} from './LanguageProvider';
import type {DocumentInsight} from '../lib/review-context';
export default function NoteReminders({leads,onOpen}:{leads:Array<{id:number;name:string}>;onOpen:(id:number)=>void}){
 const {t:translate}=useLanguage();
 const [items,setItems]=useState<NoteReminder[]>([]),[documents,setDocuments]=useState<DocumentInsight[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(''),[reviewing,setReviewing]=useState(false),[view,setView]=useState('due'),[now,setNow]=useState(Date.now),[pending,setPending]=useState(0),[reviewed,setReviewed]=useState('');
 const running=useRef(false),mutating=useRef(false),generation=useRef(0),alive=useRef(true);
 const load=useCallback(async(action='',id?:string,hours?:number)=>{
  const mutation=Boolean(action&&!action.startsWith('review'));
  if(mutation?mutating.current:running.current)return;
  if(mutation){mutating.current=true;generation.current++;setBusy(id||action)}else{running.current=true;if(action)setReviewing(true)}
  const version=generation.current;
  try{const response=await fetch('/api/crm/note-reminders',action?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,id,hours})}:{cache:'no-store'});const data=await response.json();if(!response.ok)throw Error(data.error||'Today could not load.');if(alive.current&&version===generation.current){setItems(old=>JSON.stringify(old)===JSON.stringify(data.items)?old:data.items||[]);setDocuments(data.documents||[]);setError(data.error||data.review?.error||(!data.configured?'Connect OpenAI in Settings to review activity.':''));setNow(Date.now());setPending(data.pending||0);setReviewed(data.review?.lastRunAt?new Date(data.review.lastRunAt).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):'')}}
  catch(e){if(alive.current)setError(e instanceof Error?e.message:'Today could not load.')}finally{if(mutation){mutating.current=false;if(alive.current)setBusy('')}else{running.current=false;if(alive.current)setReviewing(false)}}
 },[]);
 useEffect(()=>{alive.current=true;const initial=window.setTimeout(()=>{void load().then(()=>{if(alive.current)void load('review')})},0);const timer=window.setInterval(()=>{if(document.visibilityState!=='hidden')void load('review')},20000);return()=>{alive.current=false;window.clearTimeout(initial);window.clearInterval(timer)}},[load]);
 useEffect(()=>{const refresh=()=>void load();window.addEventListener('pacifica:ai-review',refresh);return()=>window.removeEventListener('pacifica:ai-review',refresh)},[load]);
 const names=useMemo(()=>new Map(leads.map(l=>[l.id,l.name])),[leads]);
 const due=useMemo(()=>visibleNoteReminders(items,now),[items,now]);
 const shown=useMemo(()=>view==='done'?items.filter(t=>t.status==='done'):view==='dismissed'?items.filter(t=>t.status==='dismissed'):view==='later'?items.filter(t=>t.status==='open'&&!visibleNoteReminders([t],now).length):due,[items,view,now,due]);
 const groups=useMemo(()=>{const grouped=new Map<number,NoteReminder[]>();for(const item of shown.slice(0,60))grouped.set(item.leadId,[...(grouped.get(item.leadId)||[]),item]);return [...grouped.entries()]},[shown]);
 return <section className="note-reminders today-focus day-followups"><header className="day-section-heading"><div><h2>{translate("Follow-ups")}</h2>{(reviewing||pending>0||reviewed)&&<p>{reviewing?'Checking activity…':pending?'Reviewing recent conversations…':`Reviewed at ${reviewed}`}</p>}</div><button className="today-refresh" disabled={Boolean(busy)||reviewing} onClick={()=>void load('review-now')} aria-label="Review activity">{reviewing?'Reviewing…':translate('Review activity')}</button></header>
  <div className="note-reminder-tabs" role="group" aria-label="Reminder filter">{[['due','Today'],['later','Later'],['done','Done'],['dismissed','Removed']].map(([id,label])=><button key={id} aria-pressed={view===id} onClick={()=>setView(id)}>{translate(label)}{id==='due'&&due.length>0&&<span>{due.length}</span>}</button>)}</div>
  {error&&<p role="alert" className="today-notice">{error}</p>}
  {groups.map(([leadId,tasks])=><section className="today-contact-group" key={leadId}>
    <button type="button" className="note-contact" onClick={()=>onOpen(leadId)}>
      <span className="today-contact-initial" aria-hidden="true">{(names.get(leadId)||"C").slice(0,1)}</span>
      {names.get(leadId)||translate("Contact")}
    </button>
    <div>{tasks.map(task=><article className={`today-task ${task.status}`} key={task.id}>
      <details className="today-task-details">
        <summary><strong>{task.title}</strong>{task.dueAt&&<time className="today-due" dateTime={task.dueAt}>{new Date(task.dueAt).toLocaleString(undefined,{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"})}</time>}</summary>
        <div className="task-evidence">{task.evidence&&<p>{task.evidence}</p>}<small>{task.sourceLabel||translate("Call notes")}</small>
          {task.resolution&&<p>{task.resolution}</p>}{task.resolutionEvidence&&<blockquote>{task.resolutionEvidence}</blockquote>}
        </div>
      </details>
      <div className="note-task-actions">{task.status!=="open"
        ? <button type="button" disabled={Boolean(busy)} onClick={()=>void load("reopen",task.id)}>{translate("Restore")}</button>
        : <><button type="button" className="today-complete" disabled={Boolean(busy)} onClick={()=>void load("done",task.id)} aria-label={`Mark ${task.title} done`} title={translate("Done")}><Icon name="check"/></button>
          <details className="today-task-menu"><summary aria-label={`More options for ${task.title}`}><Icon name="more"/></summary><div>
            <button disabled={Boolean(busy)} onClick={()=>void load("snooze",task.id,1)}>{translate("In one hour")}</button>
            <button disabled={Boolean(busy)} onClick={()=>void load("snooze",task.id,24)}>{translate("Tomorrow")}</button>
            <button disabled={Boolean(busy)} onClick={()=>void load("dismiss",task.id)}>{translate("Not a task")}</button>
          </div></details></>}</div>
    </article>)}</div>
  </section>)}
  {!shown.length&&<div className="today-empty"><span aria-hidden="true">✦</span><p>{view==='done'?'Finished tasks will appear here.':view==='dismissed'?'Removed suggestions stay here for reference.':view==='later'?'Nothing set aside for later.':pending?'Checking what still needs your attention.':'No outstanding actions found.'}</p></div>}
  {shown.length>60&&<p className="today-notice">{shown.length-60} more actions. Finish or remove a few to see the rest.</p>}
  {documents.length>0&&<details className="today-documents"><summary>Document context <span>{documents.length}</span></summary>{documents.slice().reverse().slice(0,20).map(d=><article key={d.id}><b>{names.get(d.leadId)||'Contact'} · {d.name}</b><pre>{d.text}</pre><small>AI transcription · check the original</small></article>)}</details>}
 </section>;
}
