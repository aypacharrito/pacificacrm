'use client';
import {languageLocale} from '../lib/languages';
import Icon from "./Icon";
import {serviceNotice,useDeveloperTools} from './DeveloperTools';
import {useLanguage} from "./LanguageProvider";
import {memo,useCallback,useEffect,useMemo,useRef,useState,type ComponentProps} from 'react';
import type {CaseEntry} from '../lib/client-cases';
import {type OfficeItem} from '../lib/office-schedule';
import type {WorkspaceProfile} from '../lib/workspace-profile';
import {useDialogFocus} from '../hooks/use-dialog-focus';
import AutomationStudio from './AutomationStudio';
import CalendarConnection from './CalendarConnection';
import ConversationCalendarSettings from './ConversationCalendarSettings';
import {calendarAlertKey} from './CalendarAlerts';
import styles from './OfficeDesk.module.css';
import CalendarWeek from './CalendarWeek';
import Linkified from './Linkified';
import CalendarMonth from './CalendarMonth';
import CalendarAgenda from './CalendarAgenda';
import ConnectedCalendarChoices,{calendarChoiceKey} from './connected/ConnectedCalendarChoices';
import {connectedPost,connectedRequest,connectionChanged,watchCalendar,errorText,type AccountRow} from './connected/client';
import {providerNames,type Calendar,type CalendarEvent} from '../lib/connected/types';
import {calendarTitle,isTypingTarget,miniMonthDays,monthGridDays} from '../lib/calendar-navigation';
import type {NoteReminder} from '../lib/note-reminders';
import {readViewCache,writeViewCache} from '../lib/view-cache';

type CalendarCache={items?:OfficeItem[];tasks?:NoteReminder[];external?:{start:string;end:string;events:Entry[]}};

type Contact={id:number;name:string;phone:string;deletedAt?:string;followUp?:string};
type Entry=Omit<OfficeItem,'kind'> & {caseId?:string;caseLabel?:string;kind:OfficeItem['kind']|'task';external?:'google'|'outlook'|'icloud';allDay?:boolean;externalUrl?:string;cal?:CalendarEvent;endAt?:string;allDayEnd?:string;color?:string};
const dateKey=(d:Date)=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const localTime=(value:string)=>{const d=new Date(value);return `${dateKey(d)}T${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`};
const label=(kind:Entry['kind'])=>kind==='payment'?'Payment':kind==='task'?'Today task':'Appointment';
const blank=(date=new Date())=>({allDayDate:'',id:'',leadId:'0',kind:'appointment',title:'',dueAt:dateKey(date)+'T09:00',amount:'',durationMinutes:30,staffReminderMinutes:15,reminder:false,reminderAt:''});

function OfficeDesk({sampleItems,caseDates,onOpenCase,leads,profile,onProfile,isOwner,onOpen,workspaceId='local',linked,initialDay,initialItem,canConnect=false,onConnectedSettings,onOpenToday,cacheScope='',visible:visibleTab=true}:{sampleItems?:OfficeItem[];caseDates?:CaseEntry[];onOpenCase?:(leadId:number,id:string)=>void;cacheScope?:string;visible?:boolean;workspaceId?:string;leads:Contact[];profile:WorkspaceProfile;onProfile:(profile:WorkspaceProfile)=>void;isOwner:boolean;onOpen:(id:number)=>void;linked?:string;initialDay?:string;initialItem?:string;canConnect?:boolean;onConnectedSettings?:()=>void;onOpenToday?:()=>void}){
  const developerTools = useDeveloperTools();
 const {t,language:chosen}=useLanguage(),language=languageLocale(chosen);
 const weekdays=Array.from({length:7},(_,i)=>new Date(2026,0,4+i).toLocaleDateString(language,{weekday:"short"}));
 // Last calendar this person saw on this device: shown at once, replaced when the live copy arrives.
 const [initialCache]=useState(()=>sampleItems?{items:sampleItems} as CalendarCache:readViewCache<CalendarCache>('calendar',cacheScope));
 const cached=useRef<CalendarCache|null>(initialCache);
 const remember=useCallback((patch:Partial<CalendarCache>)=>{if(!cacheScope)return;const next={...(cached.current||{}),...patch};cached.current=next;writeViewCache('calendar',cacheScope,next)},[cacheScope]);
 const [tasks,setTasks]=useState<NoteReminder[]>(()=>initialCache?.tasks||[]);
 const [loaded,setLoaded]=useState(()=>Boolean(initialCache?.items));
 const [items,setItems]=useState<OfficeItem[]>(()=>initialCache?.items||[]),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const [anchor,setAnchor]=useState(()=>initialDay?new Date(initialDay+'T12:00:00'):new Date()),[view,setView]=useState<'day'|'month'|'week'|'agenda'>(linked||initialItem?'day':'month'),[selected,setSelected]=useState(initialItem||''),[detailAt,setDetailAt]=useState<{left:number;top:number}|null>(null);
 const [editor,setEditor]=useState(false),[settings,setSettings]=useState(false),[deviceAlerts,setDeviceAlerts]=useState(false),[form,setForm]=useState(blank);
 const [external,setExternal]=useState<Entry[]>(()=>initialCache?.external?.events||[]),[externalMessage,setExternalMessage]=useState('');
 const [linkedEvents,setLinkedEvents]=useState<Entry[]>([]),[accountRows,setAccountRows]=useState<AccountRow[]>([]);
 const [calendarNotice,setCalendarNotice]=useState(''),[calendarPending,setCalendarPending]=useState(''),[calendarFocus,setCalendarFocus]=useState('');
 const autoOpen=useRef(false);
 const [filters,setFilters]=useState({appointment:true,payment:true,task:true,completed:false});
 const revision=useRef(0),mutating=useRef(false),dialog=useRef<HTMLDivElement>(null);
 useDialogFocus(dialog,editor||settings,()=>{if(!busy){setEditor(false);setSettings(false)}});
 const load=useCallback(async()=>{if(sampleItems||mutating.current)return;const version=++revision.current;const response=await fetch('/api/crm/office',{cache:'no-store'});const data=await response.json();if(!response.ok)throw Error(data.error||'Calendar could not load.');if(version===revision.current){setItems(data.items||[]);setLoaded(true);remember({items:data.items||[]})}},[remember,sampleItems]);
 useEffect(()=>{if(sampleItems)return;const requests=revision;const initial=setTimeout(()=>{void load().catch(e=>{setLoaded(true);setMessage(e.message)});try{setDeviceAlerts(localStorage.getItem(calendarAlertKey(workspaceId))==='on')}catch{}},0),timer=setInterval(()=>void load().catch(()=>undefined),30000);return()=>{clearTimeout(initial);clearInterval(timer);requests.current++}},[load,workspaceId,sampleItems]);
 // Kept ready in the background: coming back to Calendar refreshes at once instead of waiting for the 30 s poll.
 const shown=useRef(visibleTab);
 useEffect(()=>{if(visibleTab&&!shown.current)void load().catch(()=>undefined);shown.current=visibleTab},[visibleTab,load]);
 useEffect(()=>{
  if(!canConnect)return;
  const controller=new AbortController();
  void fetch('/api/crm/note-reminders',{cache:'no-store',signal:controller.signal}).then(async response=>{
   if(!response.ok)return;
   const data=await response.json() as {items?:NoteReminder[]};
   if(!controller.signal.aborted){const next=Array.isArray(data.items)?data.items:[];setTasks(next);remember({tasks:next})}
  }).catch(()=>undefined);
  return()=>controller.abort();
 },[canConnect,workspaceId,remember]);
 const contacts=useMemo(()=>new Map(leads.filter(x=>!x.deletedAt).map(x=>[x.id,x])),[leads]);
 const entries=useMemo<Entry[]>(()=>{
  const scheduled:Entry[]=tasks.filter(task=>task.status!=='dismissed'&&task.dueAt&&contacts.has(task.leadId)).map(task=>({
   id:'today:'+task.id,leadId:task.leadId,kind:'task',title:task.title,dueAt:task.snoozedUntil&&Date.parse(task.snoozedUntil)>Date.parse(task.dueAt)?task.snoozedUntil:task.dueAt,
   status:task.status==='done'?'done':'open',durationMinutes:15,amount:0,reminderAt:'',reminderState:'off',createdAt:task.createdAt,
  }));
  return [...(caseDates||[]).filter(x=>contacts.has(x.leadId)).map(x=>({...x,allDay:Boolean(x.allDayDate)})),...scheduled,...items.filter(x=>x.leadId===0||contacts.has(x.leadId)).map(x=>({...x,allDay:Boolean(x.allDayDate)})),...external,...linkedEvents].sort((a,b)=>Date.parse(a.dueAt)-Date.parse(b.dueAt));
 },[items,contacts,external,linkedEvents,tasks,caseDates]);
 const filtered=entries.filter(x=>filters[x.kind]&&(filters.completed||x.status==='open')&&(!calendarFocus||!x.cal||calendarChoiceKey(x.cal.connection,x.cal.calendar)===calendarFocus));
 const monthDays=useMemo(()=>monthGridDays(anchor),[anchor]);
 const [mini,setMini]=useState(()=>new Date(anchor.getFullYear(),anchor.getMonth(),1));
 // The small month follows the main calendar when it moves to another month, and can be browsed on its own in between.
 const anchorMonth=anchor.getFullYear()*12+anchor.getMonth(),[miniFor,setMiniFor]=useState(anchorMonth);
 if(miniFor!==anchorMonth){setMiniFor(anchorMonth);setMini(new Date(anchor.getFullYear(),anchor.getMonth(),1))}
 const miniDays=useMemo(()=>miniMonthDays(mini),[mini]);
 const days=view==='day'?[anchor]:view==='week'?Array.from({length:7},(_,i)=>new Date(anchor.getFullYear(),anchor.getMonth(),anchor.getDate()-anchor.getDay()+i)):monthDays;
 const rangeStart=new Date(days[0].getFullYear(),days[0].getMonth(),days[0].getDate()).toISOString(),lastDay=days[days.length-1],rangeEnd=new Date(lastDay.getFullYear(),lastDay.getMonth(),lastDay.getDate()+1).toISOString();
 useEffect(()=>{if(sampleItems)return;let active=true;let controller:AbortController|undefined;
  const refresh=async()=>{if(document.hidden)return;controller?.abort();controller=new AbortController();try{const r=await fetch(`/api/calendar/external?${new URLSearchParams({start:rangeStart,end:rangeEnd})}`,{cache:'no-store',signal:controller.signal}),d=await r.json();if(!r.ok)throw Error('Calendar events could not load.');if(active){setExternal(d.events||[]);setExternalMessage((d.errors||[]).join(' '));remember({external:{start:rangeStart,end:rangeEnd,events:d.events||[]}})}}catch(e){if(active&&!(e instanceof Error&&e.name==='AbortError'))setExternalMessage('Connected calendar events could not load. Open Calendar settings to retry.')}};
  void refresh();const timer=setInterval(()=>void refresh(),300000),update=()=>void refresh();window.addEventListener('pacifica:external-calendar-changed',update);document.addEventListener('visibilitychange',update);return()=>{active=false;controller?.abort();clearInterval(timer);window.removeEventListener('pacifica:external-calendar-changed',update);document.removeEventListener('visibilitychange',update)};
 },[rangeStart,rangeEnd,workspaceId,remember,sampleItems]);
 const firstDay=dateKey(days[0]),lastDate=dateKey(new Date(lastDay.getFullYear(),lastDay.getMonth(),lastDay.getDate()+1));
 useEffect(()=>{
  if(!canConnect)return;
  let active:AbortController|undefined,revision='';
  function refresh(force=false){
   if(!force&&active)return;
   active?.abort();
   const controller=new AbortController();active=controller;
   const query=new URLSearchParams({start:rangeStart,end:rangeEnd,first:firstDay,last:lastDate});
   if(!force&&revision)query.set('since',revision);
   if(linked&&!autoOpen.current)query.set('source',linked);
   void connectedRequest<{events:CalendarEvent[];accounts:AccountRow[];errors:string[];open?:string;revision?:string;unchanged?:boolean}>('calendars?'+query,{signal:controller.signal}).then(data=>{
    if(controller.signal.aborted||data.unchanged)return;
    revision=data.errors.length?'':data.revision||'';
    const rows=data.events.map((event):Entry=>({
     id:'linked:'+JSON.stringify([event.connection,event.calendar,event.id]),leadId:0,kind:'appointment',title:event.title,
     dueAt:event.allDay?event.start+'T12:00:00':event.start,endAt:event.allDay?undefined:event.end,
     allDay:event.allDay,allDayDate:event.allDay?event.start:undefined,allDayEnd:event.allDay?event.end:undefined,
     durationMinutes:event.allDay?undefined:(Date.parse(event.end)-Date.parse(event.start))/60000,
     amount:0,status:'open',reminderAt:'',reminderState:'off',createdAt:'',staffReminderMinutes:-1,
     external:event.provider==='microsoft'?'outlook':event.provider,externalUrl:event.link,cal:event,color:event.color,
    }));
    setLinkedEvents(rows);setAccountRows(data.accounts);setCalendarNotice(data.errors.join(' '));
    if(!autoOpen.current&&data.open){const target=rows.find(row=>row.cal?.source===data.open);if(target){autoOpen.current=true;setSelected(target.id);}}
   }).catch(error=>{if(!controller.signal.aborted)setCalendarNotice(errorText(error));}).finally(()=>{if(active===controller)active=undefined;});
  }
  if(!visibleTab)return;
  refresh();
  const stop=watchCalendar(refresh);
  return()=>{active?.abort();stop();};
 },[canConnect,firstDay,lastDate,linked,rangeStart,rangeEnd,workspaceId,visibleTab]);
 async function calendarPreference(account:AccountRow,calendar:Calendar,visible:boolean,color?:string){
  if(calendarPending)return;
  setCalendarPending(calendarChoiceKey(account.id,calendar.id));setCalendarNotice('');
  try{
   const updated=await connectedPost<AccountRow>('accounts',{action:'options',id:account.id,calendar:calendar.id,visible,color});
   setAccountRows(rows=>rows.map(row=>row.id===updated.id?updated:row));
   if(!visible&&calendarFocus===calendarChoiceKey(account.id,calendar.id))setCalendarFocus('');
   window.dispatchEvent(new Event(connectionChanged));
  }catch(error){setCalendarNotice(errorText(error));}
  finally{setCalendarPending('');}
 }
 const active=entries.find(x=>x.id===selected),today=dateKey(new Date());
 function move(direction:number){setAnchor(date=>view==='day'||view==='week'?new Date(date.getFullYear(),date.getMonth(),date.getDate()+direction*(view==='day'?1:7)):new Date(date.getFullYear(),date.getMonth()+direction,1))}
 function openDay(day:Date){setAnchor(day);setView('day')}
 // Google Calendar's keys: T today, D/W/M/A views, J/N next, K/P previous, C create.
 const shortcut=useRef<(event:KeyboardEvent)=>void>(()=>undefined);
 useEffect(()=>{shortcut.current=event=>{if(!visibleTab||editor||settings||event.metaKey||event.ctrlKey||event.altKey||isTypingTarget(event.target))return;const key=event.key.toLowerCase(),views:Record<string,typeof view>={d:'day',w:'week',m:'month',a:'agenda'};if(key==='t')setAnchor(new Date());else if(views[key])setView(views[key]);else if(key==='j'||key==='n')move(1);else if(key==='k'||key==='p')move(-1);else if(key==='c')create();else return;event.preventDefault()}});
 useEffect(()=>{const key=(event:KeyboardEvent)=>shortcut.current(event);window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)},[]);
 function create(date=anchor,hour=9,minute=0){if(sampleItems){setAnchor(date);return}const next=blank(date);next.dueAt=dateKey(date)+`T${String(hour).padStart(2,'0')}:${String(minute).padStart(2,'0')}`;setForm(next);setSelected('');setSettings(false);setEditor(true);setMessage('')}
 function edit(item:Entry){if(item.caseId||item.external||item.kind==='task')return;setForm({allDayDate:item.allDayDate||'',id:item.id,leadId:String(item.leadId),kind:item.kind,title:item.title,dueAt:localTime(item.dueAt),amount:String(item.amount),durationMinutes:item.durationMinutes??30,staffReminderMinutes:item.staffReminderMinutes??15,reminder:item.reminderState==='pending',reminderAt:item.reminderAt?localTime(item.reminderAt):''});setEditor(true);setMessage('')}
 async function save(body:Record<string,unknown>){
  if(sampleItems||mutating.current)return;mutating.current=true;revision.current++;setBusy(true);setMessage('');
  try{const response=await fetch('/api/crm/office',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const data=await response.json();if(!response.ok)throw Error(data.error||'Could not save.');setItems(data.items);remember({items:data.items||[]});setEditor(false);setMessage('Saved.');window.dispatchEvent(new Event('pacifica:calendar-changed'))}
  catch(e){setMessage(e instanceof Error?e.message:'Could not save.')}finally{mutating.current=false;setBusy(false)}
 }
 async function toggleAlerts(){const enabled=!deviceAlerts;try{if(enabled&&typeof Notification!=='undefined'&&Notification.permission==='default')await Notification.requestPermission();localStorage.setItem(calendarAlertKey(workspaceId),enabled?'on':'off');setDeviceAlerts(enabled);setMessage(enabled?(typeof Notification!=='undefined'&&Notification.permission==='granted'?'Desktop and in-app reminders enabled. Keep Pacifica running.':'In-app reminders enabled. Allow browser notifications for desktop pop-ups.'):'Device reminders disabled.');window.dispatchEvent(new Event('pacifica:calendar-changed'))}catch{setMessage('Check your browser notification permissions.')}}
 // Event details open beside the event that was clicked, on a solid card, always inside the window.
 function agendaDetail(item:Entry){return [item.leadId>0?contacts.get(item.leadId)?.name:'',item.cal?.calendarName||(item.external==='icloud'?'iCloud':item.external==='google'?'Google':item.external==='outlook'?'Outlook':''),item.kind==='payment'?`$${Number(item.amount||0).toFixed(2)} due`:''].filter(Boolean).join(' · ')}
 function openDetail(id:string,from:Element|null){const r=from instanceof HTMLElement?from.getBoundingClientRect():null,w=400,h=340;const left=r?(r.right+12+w<=window.innerWidth?r.right+12:Math.max(12,r.left-12-w)):window.innerWidth-w-32;const top=r?Math.min(Math.max(72,r.top-20),Math.max(72,window.innerHeight-h-16)):110;setDetailAt({left,top});setSelected(id);setMessage('')}
 useEffect(()=>{if(!selected)return;const key=(event:KeyboardEvent)=>{if(event.key==='Escape')setSelected('')};const down=(event:PointerEvent)=>{const el=event.target instanceof Element?event.target:null;if(el&&!el.closest('[data-part="event-details"]')&&!el.closest('button')&&!el.closest('[role="dialog"]'))setSelected('')};window.addEventListener('keydown',key);window.addEventListener('pointerdown',down);return()=>{window.removeEventListener('keydown',key);window.removeEventListener('pointerdown',down)}},[selected]);
 return <section className={styles.calendar} aria-busy={!loaded}>
  <header className={styles.toolbar} data-calendar-toolbar><h1>{t("Calendar")}</h1><button title="Today (T)" onClick={()=>setAnchor(new Date())}>{t("Today")}</button><div className={styles.arrows}><button aria-label={`Previous ${view==='agenda'?'month':view}`} title="Previous (K)" onClick={()=>move(-1)}><Icon name="back" size={18}/></button><button aria-label={`Next ${view==='agenda'?'month':view}`} title="Next (J)" onClick={()=>move(1)}><Icon name="forward" size={18}/></button></div><h2 aria-live="polite">{calendarTitle(view,anchor,days,language)}</h2><div className={styles.toolbarEnd}><div className={styles.viewSwitch} role="group" data-part="calendar-view" aria-label="Calendar view">{(['day','week','month','agenda'] as const).map(id=><button key={id} type="button" aria-pressed={view===id} title={`${t(id[0].toUpperCase()+id.slice(1))} (${id[0].toUpperCase()})`} onClick={()=>setView(id)}>{t(id==='day'?'Day':id==='week'?'Week':id==='month'?'Month':'Agenda')}</button>)}</div><button disabled={!!sampleItems} onClick={()=>{setSettings(true);setEditor(false)}}>{t("Settings")}</button><button disabled={!!sampleItems} className={styles.primary} onClick={()=>create()}><Icon name="plus" size={16} inline/> {t("Create")}</button></div></header>
  <div className={styles.workspace}>
   <aside className={styles.sidebar}><div className={styles.miniHeader}><span>{mini.toLocaleDateString(language,{month:'long',year:'numeric'})}</span><div><button aria-label="Previous mini month" onClick={()=>setMini(day=>new Date(day.getFullYear(),day.getMonth()-1,1))}><Icon name="back" size={14}/></button><button aria-label="Next mini month" onClick={()=>setMini(day=>new Date(day.getFullYear(),day.getMonth()+1,1))}><Icon name="forward" size={14}/></button></div></div><div className={styles.miniMonth} aria-label="Choose a date">{weekdays.map((d,i)=><b key={i}>{d}</b>)}{miniDays.map(day=>{const key=dateKey(day),inRange=(view==='week'||view==='day')&&days.some(d=>dateKey(d)===key);return <button key={key} className={[key===today?styles.today:day.getMonth()!==mini.getMonth()?styles.outside:'',inRange?styles.inRange:'',key===dateKey(anchor)?styles.picked:''].filter(Boolean).join(' ')} aria-pressed={key===dateKey(anchor)} aria-label={`Go to ${day.toDateString()}`} onClick={()=>setAnchor(day)}>{day.getDate()}</button>})}</div><h3>{t("My calendar")}</h3>{(['appointment','payment','task'] as const).map(kind=><label className={styles.filter} key={kind}><input type="checkbox" checked={filters[kind]} onChange={e=>setFilters(f=>({...f,[kind]:e.target.checked}))}/><i className={styles[kind]}/>{t(kind==="payment"?"Payments":kind==="task"?"Tasks":"Appointments")}</label>)}<label className={styles.filter}><input type="checkbox" checked={filters.completed} onChange={e=>setFilters(f=>({...f,completed:e.target.checked}))}/>{t("Show completed")}</label><p className={styles.timezone}>{Intl.DateTimeFormat().resolvedOptions().timeZone}</p><p className={styles.hint}>{sampleItems?'Select a sample event for details.':'Click a date to create an event. Click an event for details.'}</p>{canConnect&&<ConnectedCalendarChoices accounts={accountRows} focus={calendarFocus} pending={calendarPending} onFocus={setCalendarFocus} onChange={(...args)=>void calendarPreference(...args)} onSettings={onConnectedSettings}/>}</aside>
   <main className={styles.board}>
    {view==='week'||view==='day'?<CalendarWeek days={days} entries={filtered} language={language} onCreate={create} onSelect={openDetail} onOpenDay={openDay}/>
    :view==='agenda'?<CalendarAgenda days={monthDays.filter(day=>day.getMonth()===anchor.getMonth())} entries={filtered} language={language} onSelect={openDetail} onOpenDay={openDay} detail={item=>agendaDetail(item as Entry)} empty={t("No events this month. Create an appointment to get started.")}/>
    :<CalendarMonth days={monthDays} month={anchor.getMonth()} entries={filtered} language={language} onCreate={day=>create(day)} onSelect={openDetail} onOpenDay={openDay} moreLabel={count=>`+${count} ${t("more")}`}/>}
   </main>
  </div>
  {active&&!editor&&!settings&&<section className={styles.detail} style={detailAt?{position:'fixed',left:detailAt.left,top:detailAt.top,right:'auto'}:undefined} role="dialog" data-part="event-details" aria-label="Event details" onKeyDown={event=>{if(event.key==='Escape')setSelected('')}}><header><span>{active.caseId?'Case file':active.cal?active.cal.calendarName+' · '+active.cal.account:active.external?`${active.external==='icloud'?'iCloud':active.external==='google'?'Google':'Outlook'} Calendar`:label(active.kind)}</span><button aria-label="Close event details" onClick={()=>setSelected('')}><Icon name="close" size={18}/></button></header><h2>{active.title}</h2><p>{active.allDayDate?`${active.allDayDate} · All day`:new Date(active.dueAt).toLocaleString()}{active.kind==='payment'?` · $${active.amount.toFixed(2)}`:''}</p>{active.leadId>0&&<p>{contacts.get(active.leadId)?.name}</p>}{active.cal&&<>{active.cal.busyOnly?<p>Free/busy</p>:<>{active.cal.privacy&&<p>Privacy · {active.cal.privacy}</p>}{active.cal.timezone&&<p>Event time zone · {active.cal.timezone}</p>}{active.cal.location&&<p className={styles.location}><Linkified text={active.cal.location}/></p>}{active.cal.meeting&&<p><a href={active.cal.meeting} target="_blank" rel="noreferrer">Join meeting</a></p>}</>}</>}{active.caseId?<p>{active.caseLabel}</p>:active.kind==='task'?<p>Manage this scheduled task in Today.</p>:active.external?<p>Read-only · {active.allDay?'All-day event':'Managed in your connected calendar'}</p>:<><p>{active.status==='done'?(active.kind==='payment'?'Marked paid':'Completed'):`Your reminder: ${active.staffReminderMinutes===-1?'off':(active.staffReminderMinutes??15)+' minutes before'}`}</p>{active.reminderState!=='off'&&<p>Customer text: {active.reminderState}</p>}{active.reminderError&&<p role="status">{active.reminderError}</p>}</>}<div className={styles.actions}>{active.caseId?<button type="button" onClick={()=>{setSelected('');onOpenCase?.(active.leadId,active.caseId!)}}>Open case</button>:active.kind==='task'?(onOpenToday&&<button type="button" onClick={onOpenToday}>Open Today</button>):active.external?(active.externalUrl&&<a href={active.externalUrl} target="_blank" rel="noreferrer">Open in {active.cal?providerNames[active.cal.provider]:active.external==='icloud'?'iCloud':active.external==='google'?'Google':'Outlook'} <Icon name="external" size={14} inline/></a>):<>{active.leadId>0&&<button onClick={()=>onOpen(active.leadId)}>Contact</button>}{!sampleItems&&active.status==='open'&&<button disabled={busy||active.reminderState==='sending'} onClick={()=>edit(active)}>Edit</button>}{!sampleItems&&<>{active.status==='open'&&<button disabled={busy} onClick={()=>void save({action:'complete',id:active.id})}>{active.kind==='payment'?'Mark paid':'Complete'}</button>}{active.reminderState==='pending'&&<button disabled={busy} onClick={()=>void save({action:'cancel-reminder',id:active.id})}>Cancel customer text</button>}<button disabled={busy||active.reminderState==='sending'} onClick={()=>{if(window.confirm('Remove this event and its synced calendar copies?'))void save({action:'delete',id:active.id})}}>Remove</button></>}</>}</div></section>}
  {!sampleItems&&(editor||settings)&&<div className={styles.backdrop} onMouseDown={e=>{if(e.target===e.currentTarget&&!busy){setEditor(false);setSettings(false)}}}><div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="calendar-dialog-title" className={styles.dialog}><header><h2 id="calendar-dialog-title">{settings?'Calendar settings':form.id?'Edit event':'New event'}</h2><button disabled={busy} aria-label="Close calendar dialog" onClick={()=>{setEditor(false);setSettings(false)}}><Icon name="close" size={18}/></button></header>
   {settings?<><ConversationCalendarSettings/><CalendarConnection/><section><h3>Your device reminders</h3><p>In-app and desktop alerts while Pacifica is running. Phone reminders are in More → Calendar in the Pacifica app.</p><button aria-pressed={deviceAlerts} onClick={()=>void toggleAlerts()}>{deviceAlerts?'Turn off device reminders':'Enable device reminders'}</button><small>Use Google or Pacifica reminders to avoid receiving both.</small></section>{isOwner&&<details><summary>Customer text automation</summary><AutomationStudio profile={profile} onChange={onProfile}/></details>}</>:<form id="calendar-editor" className={styles.form} onSubmit={e=>{e.preventDefault();void save({action:form.id?'edit':'create',...form,leadId:Number(form.leadId),amount:Number(form.amount)||0,dueAt:form.allDayDate?form.allDayDate+'T12:00:00Z':new Date(form.dueAt).toISOString(),reminderAt:form.reminder?new Date(form.reminderAt).toISOString():'',reminderState:form.reminder?'pending':'off'})}}>
    <label className={styles.wide}>Title<input required autoFocus maxLength={100} placeholder="Add a title" value={form.title} onChange={e=>setForm(f=>({...f,title:e.target.value}))}/></label>
    <label>Type<select value={form.kind} onChange={e=>setForm(f=>({...f,kind:e.target.value}))}><option value="appointment">Appointment</option><option value="payment">Payment due</option></select></label><label>Contact<select value={form.leadId} onChange={e=>setForm(f=>({...f,leadId:e.target.value,reminder:e.target.value==='0'?false:f.reminder}))}><option value="0">Personal / no contact</option>{[...contacts.values()].map(lead=><option key={lead.id} value={lead.id}>{lead.name}</option>)}</select></label>
    <label>{form.allDayDate?"Date (all day)":"Date and time"}<input required type={form.allDayDate?"date":"datetime-local"} value={form.allDayDate||form.dueAt} onChange={e=>setForm(f=>form.allDayDate?{...f,allDayDate:e.target.value}:{...f,dueAt:e.target.value})}/></label><label>Duration<select value={form.durationMinutes} onChange={e=>setForm(f=>({...f,durationMinutes:Number(e.target.value)}))}>{[15,30,45,60,90,120].map(minutes=><option key={minutes} value={minutes}>{minutes} minutes</option>)}</select></label>
    <label>Remind me<select value={form.staffReminderMinutes} onChange={e=>setForm(f=>({...f,staffReminderMinutes:Number(e.target.value)}))}>{[[-1,'No reminder'],[0,'At the start'],[5,'5 minutes before'],[15,'15 minutes before'],[30,'30 minutes before'],[60,'1 hour before'],[1440,'1 day before']].map(([value,text])=><option key={value} value={value}>{text}</option>)}</select></label>{form.kind==='payment'&&<label>Amount due ($)<input type="number" min="0" max="10000000" step="0.01" value={form.amount} onChange={e=>setForm(f=>({...f,amount:e.target.value}))}/></label>}
    <details className={styles.wide}><summary>Customer text reminder</summary><label className={styles.check}><input type="checkbox" disabled={form.leadId==='0'} checked={form.reminder} onChange={e=>setForm(f=>({...f,reminder:e.target.checked}))}/>Schedule a customer text</label>{form.reminder&&<label>Remind at<input required type="datetime-local" max={form.dueAt} value={form.reminderAt} onChange={e=>setForm(f=>({...f,reminderAt:e.target.value}))}/></label>}<small>Requires a saved contact, text permission, connected texting, and active automation. Cloud checks must be active for reminders to run while the app is closed.</small></details>
    <footer className={styles.wide}><button type="button" disabled={busy} onClick={()=>setEditor(false)}>Cancel</button><button className={styles.primary} disabled={busy}>{busy?'Saving…':form.id?'Save changes':'Save to calendar'}</button></footer>
   </form>}<p role="status">{message}</p>
  </div></div>}
  {calendarNotice&&<p role="status" className={styles.status}>{serviceNotice(calendarNotice,developerTools,'Some calendar events may be missing. Check your accounts in Settings.')}</p>}
  {externalMessage&&<p role="status" className={styles.status}>{serviceNotice(externalMessage,developerTools,'Some calendars couldn’t be checked. Check your connections in Calendar settings.')}</p>}
  {!editor&&!settings&&message&&<p role="status" className={styles.status}>{message}</p>}
 </section>;
}

/** While the calendar is hidden nobody can press its buttons, so new callbacks alone don't redraw it.
 *  Opening it changes `visible`, which draws it with everything current. */
function sameWhileHidden(before:ComponentProps<typeof OfficeDesk>,after:ComponentProps<typeof OfficeDesk>){
  if(before.visible!==false||after.visible!==false)return false;
  const names=new Set([...Object.keys(before),...Object.keys(after)]) as Set<keyof typeof after>;
  return [...names].every(name=>before[name]===after[name]||typeof before[name]==='function'&&typeof after[name]==='function');
}
export default memo(OfficeDesk,sameWhileHidden);
