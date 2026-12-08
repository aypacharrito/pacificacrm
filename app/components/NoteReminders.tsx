'use client';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {visibleNoteReminders,type NoteReminder} from '../lib/note-reminders';
import {createPortal} from 'react-dom';
import Icon from "./Icon";
import {useLanguage} from './LanguageProvider';
import {readViewCache,writeViewCache} from '../lib/view-cache';
type FollowupCache={items:NoteReminder[];reviewedAt?:number};
const reviewedLabel=(at?:number)=>at?new Date(at).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):'';
export type ReminderInspector = {selectedLeadId?:number|null; inspectorHost?:HTMLDivElement|null};
/** Shows a person's name the way Contacts does: "EMILY PINAL" and "charlotte roa" both read as "Emily Pinal" / "Charlotte Roa". */
export function displayName(name:string){
 return name.trim().split(/\s+/).map(word=>word.length>1&&(word===word.toUpperCase()||word===word.toLowerCase())?word.charAt(0).toUpperCase()+word.slice(1).toLowerCase():word).join(' ');
}
function initialsOf(name:string){return name.split(/\s+/).slice(0,2).map(word=>word[0]||'').join('').toUpperCase()}
function followupDue(task:NoteReminder,now:number){const due=task.dueAt?new Date(task.dueAt).getTime():NaN;return Number.isFinite(due)&&due<=now}
function followupMeta(task:NoteReminder,now:number,translate:(text:string)=>string){
 const source=task.sourceLabel||translate('Call notes');
 if(!task.dueAt)return source;
 const due=new Date(task.dueAt).getTime();
 if(!Number.isFinite(due))return source;
 const when=due<=now?translate('Due now'):new Date(due).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
 return `${when} · ${source}`;
}
export default function NoteReminders({leads,onOpen,selectedLeadId,inspectorHost,cacheScope=''}:ReminderInspector & {leads:Array<{id:number;name:string}>;onOpen:(id:number)=>void;cacheScope?:string}){
 const {t:translate}=useLanguage();
 // Last follow-ups this person saw on this device: on screen at once, replaced when the live list arrives.
 const [cached]=useState(()=>readViewCache<FollowupCache>('followups',cacheScope));
 const [items,setItems]=useState<NoteReminder[]>(()=>Array.isArray(cached?.items)?cached.items:[]),[error,setError]=useState(''),[busy,setBusy]=useState(''),[reviewing,setReviewing]=useState(false),[view,setView]=useState('due'),[now,setNow]=useState(Date.now),[pending,setPending]=useState(0),[reviewed,setReviewed]=useState(()=>reviewedLabel(cached?.reviewedAt));
 const running=useRef(false),mutating=useRef(false),generation=useRef(0),alive=useRef(true);
 const load=useCallback(async(action='',id?:string,hours?:number)=>{
  const mutation=Boolean(action&&!action.startsWith('review'));
  if(mutation?mutating.current:running.current)return;
  if(mutation){mutating.current=true;generation.current++;setBusy(id||action)}else{running.current=true;if(action)setReviewing(true)}
  const version=generation.current;
  try{const response=await fetch('/api/crm/note-reminders',action?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,id,hours})}:{cache:'no-store'});const data=await response.json();if(!response.ok)throw Error(data.error||'Today could not load.');if(alive.current&&version===generation.current){setItems(old=>JSON.stringify(old)===JSON.stringify(data.items)?old:data.items||[]);setError(data.error||data.review?.error||(!data.configured?'Connect OpenAI in Settings to review activity.':''));setNow(Date.now());setPending(data.pending||0);setReviewed(reviewedLabel(data.review?.lastRunAt));writeViewCache<FollowupCache>('followups',cacheScope,{items:Array.isArray(data.items)?data.items:[],reviewedAt:data.review?.lastRunAt||0})}}
  catch(e){if(alive.current)setError(e instanceof Error?e.message:'Today could not load.')}finally{if(mutation){mutating.current=false;if(alive.current)setBusy('')}else{running.current=false;if(alive.current)setReviewing(false)}}
 },[cacheScope]);
 useEffect(()=>{alive.current=true;const initial=window.setTimeout(()=>{void load().then(()=>{if(alive.current)void load('review')})},0);const timer=window.setInterval(()=>{if(document.visibilityState!=='hidden')void load('review')},20000);return()=>{alive.current=false;window.clearTimeout(initial);window.clearInterval(timer)}},[load]);
 useEffect(()=>{const refresh=()=>void load();window.addEventListener('pacifica:ai-review',refresh);return()=>window.removeEventListener('pacifica:ai-review',refresh)},[load]);
 const names=useMemo(()=>new Map(leads.map(l=>[l.id,l.name])),[leads]);
 const due=useMemo(()=>visibleNoteReminders(items,now),[items,now]);
 const shown=useMemo(()=>view==='done'?items.filter(t=>t.status==='done'):view==='dismissed'?items.filter(t=>t.status==='dismissed'):view==='later'?items.filter(t=>t.status==='open'&&!visibleNoteReminders([t],now).length):due,[items,view,now,due]);
 const groups=useMemo(()=>{const grouped=new Map<number,NoteReminder[]>();for(const item of shown.slice(0,60))grouped.set(item.leadId,[...(grouped.get(item.leadId)||[]),item]);return [...grouped.entries()]},[shown]);
 return <section className="note-reminders today-focus day-followups"><header className="day-section-heading"><div><h2>{translate("Follow-ups")}</h2>{(reviewing||pending>0||reviewed)&&<p>{reviewing?'Checking activity…':pending?'Reviewing recent conversations…':`Reviewed at ${reviewed}`}</p>}</div><button className="today-refresh" disabled={Boolean(busy)||reviewing} onClick={()=>void load('review-now')} aria-label="Review activity">{reviewing?'Reviewing…':translate('Review activity')}</button></header>
  <div className="note-reminder-tabs" role="group" aria-label="Reminder filter">{[['due','Today'],['later','Later'],['done','Done'],['dismissed','Removed']].map(([id,label])=><button key={id} aria-pressed={view===id} onClick={()=>setView(id)}>{translate(label)}{id==='due'&&due.length>0&&<span>{due.length}</span>}</button>)}</div>
  {error&&<p role="alert" className="today-notice">{error}</p>}
  <div className="followup-board">{groups.map(([leadId,tasks])=>{
    const name=names.get(leadId)||translate('Contact');
    return <button type="button" key={leadId} className="followup-card" aria-haspopup="dialog"
      data-selected={selectedLeadId===leadId} onClick={()=>onOpen(leadId)}>
      <span className="followup-person"><span className="followup-initial" aria-hidden="true">{initialsOf(displayName(name))}</span>
        <strong>{displayName(name)}</strong></span>
      <span className="followup-actions"><span>{tasks[0].title}</span></span>
      <small className="followup-meta" data-due={followupDue(tasks[0],now)||undefined}>{followupMeta(tasks[0],now,translate)}{tasks.length>1&&<> · +{tasks.length-1} {translate('more')}</>}</small>
    </button>;
  })}</div>
  {inspectorHost&&selectedLeadId!=null&&items.some(task=>task.leadId===selectedLeadId)&&createPortal(
    <section className="followup-inspector" aria-label={translate('Follow-ups')}>
      <h3>{translate('Follow-ups')}</h3>
      {items.filter(task=>task.leadId===selectedLeadId).map(task=><article className="inspector-task" key={task.id}>
        <h4>{task.title}</h4>
        {task.dueAt&&<time dateTime={task.dueAt}>{new Date(task.dueAt).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}</time>}
        {task.evidence&&<blockquote>{task.evidence}</blockquote>}
        <small>{task.sourceLabel||translate('Call notes')}</small>
        {task.resolution&&<p>{task.resolution}</p>}{task.resolutionEvidence&&<blockquote>{task.resolutionEvidence}</blockquote>}
        <div className="inspector-actions">{task.status!=='open'?
          <button type="button" disabled={Boolean(busy)} onClick={()=>void load('reopen',task.id)}>{translate('Restore')}</button>:
          <><button type="button" disabled={Boolean(busy)} aria-label={`Mark ${task.title} done`} onClick={()=>void load('done',task.id)}><Icon name="check"/>{translate('Done')}</button>
            <details className="today-task-menu"><summary aria-label={`More options for ${task.title}`}><Icon name="more"/></summary><div>
              <button type="button" disabled={Boolean(busy)} onClick={()=>void load('snooze',task.id,1)}>{translate('In one hour')}</button>
              <button type="button" disabled={Boolean(busy)} onClick={()=>void load('snooze',task.id,24)}>{translate('Tomorrow')}</button>
              <button type="button" disabled={Boolean(busy)} onClick={()=>void load('dismiss',task.id)}>{translate('Not a task')}</button>
            </div></details></>}</div>
      </article>)}
      {error&&<p role="status">{error}</p>}
    </section>,inspectorHost)}
  {!shown.length&&<div className="today-empty"><span aria-hidden="true">✦</span><p>{view==='done'?'Finished tasks will appear here.':view==='dismissed'?'Removed suggestions stay here for reference.':view==='later'?'Nothing set aside for later.':pending?'Checking what still needs your attention.':'No outstanding actions found.'}</p></div>}
  {shown.length>60&&<p className="today-notice">{shown.length-60} more actions. Finish or remove a few to see the rest.</p>}

 </section>;
}
