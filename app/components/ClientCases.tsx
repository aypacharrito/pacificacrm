'use client';
import {languageLocale} from '../lib/languages';
import {useCallback,useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react';
import {caseTypes,caseCalendar,casesFor,stages,checkResults,fileKinds,fileLimit,hearingLabel,type CaseBook,type ClientCase,type CaseFile,type CaseAction} from '../lib/client-cases';
import {isActiveClient,type ClientRecord} from '../lib/client-portfolio';
import {contactMatches} from '../lib/contact-sync';
import Icon from './Icon';
import {useLanguage} from './LanguageProvider';

import type {WorkspaceProfile} from '../lib/workspace-profile';
import {ClientBalance,useStatement} from './ClientBalance';
import {totals,money,type Statement} from '../lib/client-balances';
import {taxFiles,taxStages,supportedYears,taxTypes} from '../lib/tax-preparation';
import {TaxWorksheet} from './TaxWorksheet';
type Person=ClientRecord & {importedAt?:string};
const empty:CaseBook={revision:'0',cases:[]};
const endpoint='/api/crm/cases';
const short=(iso:string)=>new Date(iso).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
const message=(e:unknown)=>e instanceof Error?e.message:'Refresh the record and try again.';
async function verify(response:Response){
 if(!response.ok)throw Error((await response.json().catch(()=>({}))).error||'Case storage unavailable. Refresh before retrying.');
 return response;
}
export function useClientCases(workspace:string,enabled:boolean,industry='legal'){
 const scope=workspace+':'+industry;
 const [data,setData]=useState<{workspace:string;book:CaseBook}>();
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const serial=useRef(0);
 const book=enabled&&data?.workspace===scope?data.book:empty;
 const refresh=useCallback(async()=>{
  if(!enabled)return;
  const v=++serial.current;
  try{
   const response=await verify(await fetch(endpoint,{cache:'no-store',headers:{'x-pacifica-workspace':workspace,'x-pacifica-industry':industry}}));
   const next:CaseBook=await response.json();
   if(v===serial.current){setData({workspace:scope,book:next});setError('')}
  }catch(e){if(v===serial.current){setData(undefined);setError(message(e))}}
 },[enabled,workspace,industry,scope]);
 useEffect(()=>{
  const timer=setTimeout(()=>{if(enabled)void refresh();else{setData(undefined);setError('')}},0);
  return ()=>{clearTimeout(timer);serial.current+=1};
 },[enabled,refresh]);
 async function save(lead:Person,caseId:string,change:CaseAction){
  if(!enabled||busy||book===empty)throw Error('Wait for case storage to load.');
  const v=++serial.current;setBusy(true);
  try{
   const response=await verify(await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json','x-pacifica-workspace':workspace,'x-pacifica-industry':industry},body:JSON.stringify({leadId:lead.id,stamp:lead.importedAt||'',caseId,revision:book.revision,change})}));
   const next:CaseBook=await response.json();
   if(v===serial.current)setData({workspace:scope,book:next});
   return next;
  }catch(e){await refresh();throw e}
  finally{setBusy(false)}
 }
 async function original(m:ClientCase,f:CaseFile){
  const r=await verify(await fetch(endpoint+'?'+new URLSearchParams({matter:m.id,file:f.id}),{cache:'no-store',headers:{'x-pacifica-workspace':workspace,'x-pacifica-industry':industry}}));
  const blob=await r.blob();
  if(blob.size!==f.size||blob.type!==f.type)throw Error('The original file is unavailable.');
  return blob;
 }
 return {tax:industry==='tax',book,busy,error,refresh,save,original,loaded:book!==empty};
}
export type CaseState=ReturnType<typeof useClientCases>;
function Availability({state}:{state:CaseState}){
 if(state.error)return <div role="alert" className="case-notice">{state.error} <button type="button" onClick={()=>void state.refresh()}>Refresh</button></div>;
 return !state.loaded?<p className="case-notice" role="status">Loading files…</p>:null;
}
function nextDate(cases:ClientCase[]){
 const today=new Date();today.setHours(0,0,0,0);
 return caseCalendar(cases).filter(item=>item.allDayDate||Date.parse(item.dueAt)>=today.getTime()).sort((a,b)=>Date.parse(a.dueAt)-Date.parse(b.dueAt))[0];
}
export function LegalClients({leads,state,onOpen}:{leads:Person[];state:CaseState;onOpen:(id:number)=>void}){
 const tax=state.tax;
 const [search,setSearch]=useState(''),[filter,setFilter]=useState('Clients');
 const grouped=new Map<number,ClientCase[]>();
 for(const m of state.book.cases){
  if(!grouped.has(m.leadId))grouped.set(m.leadId,[]);
  grouped.get(m.leadId)!.push(m);
 }
 const contacts=leads.filter(l=>!l.deletedAt).map(l=>{
  const cases=(grouped.get(l.id)||[]).filter(m=>m.contactStamp===(l.importedAt||''));
  const open=cases.flatMap(m=>m.tasks).filter(t=>!t.done);
  return {lead:l,cases,next:nextDate(cases),open,client:isActiveClient(l)||cases.length>0};
 }).sort((a,b)=>a.lead.name.localeCompare(b.lead.name));
 const filters=[['Clients',contacts.filter(c=>c.client)],['Open tasks',contacts.filter(c=>c.open.length)],['Review',contacts.filter(c=>c.cases.some(m=>m.stage==='Practitioner review'||m.stage==='Preparer review'||m.stage==='Rejected externally'||m.hearings.length||(m.checks.length&&m.checks[0].result!=='Compared with notice')))],['All contacts',contacts]] as const;
 const rows=(filters.find(([name])=>name===filter)?.[1]||[]).filter(({lead,cases})=>contactMatches({name:[lead.name,...cases.flatMap(m=>[m.title,m.owner,m.type])].join(' '),email:lead.email||'',phone:lead.phone||''},search));
 return <div className="client-portfolio legal-clients">
  <header className="module-bar client-module-bar"><h1>Clients</h1><div><button type="button" className="secondary" disabled={state.busy} onClick={()=>void state.refresh()}>{tax?'Refresh returns':'Refresh cases'}</button></div></header>
  <Availability state={state}/>
  <div className="crm-summary client-summary">{filters.map(([name,list])=><button type="button" key={name} aria-pressed={filter===name} onClick={()=>setFilter(name)}><span>{name}</span><b>{state.loaded?list.length:'—'}</b></button>)}</div>
  <div className="client-list-toolbar"><label><Icon name="search"/><input type="search" aria-label="Search clients and cases" placeholder={tax?'Search clients, years or staff':'Search clients, cases or staff'} value={search} onChange={e=>setSearch(e.target.value)}/></label><span role="status">{rows.length} results</span></div>
  <section className="table-card client-table">
   <div className="client-table-head"><span>Client</span><span>{tax?'Tax return':'Case'}</span><span>Next date</span><span>Files</span><span>Open tasks</span><span/></div>
   {rows.map(({lead,cases,open,next})=><article key={lead.id} className="client-record"><div className="client-table-row">
    <button type="button" className="client-row-main" onClick={()=>onOpen(lead.id)}>
     <span className="client-person"><i>{lead.name.split(/\s+/).slice(0,2).map(p=>p[0]).join('')}</i><span><b>{lead.name}</b><small>{lead.phone||lead.email||'Contact'}</small></span></span>
     <span><b>{cases[0]?.title||(state.loaded?(tax?'No return yet':'No case yet'):'—')}</b><small>{cases.length>1?cases.length+(tax?' returns':' cases'):cases[0]?.stage}</small></span>
     <span><b>{next?short(next.dueAt):'—'}</b><small>{next?.title}</small></span>
     <span><b>{state.loaded?cases.reduce((n,m)=>n+m.files.length,0):'—'}</b><small>{cases[0]?.owner}</small></span>
     <span><b>{state.loaded?open.length:'—'}</b><small>{open.slice().sort((a,b)=>(a.day||'z').localeCompare(b.day||'z'))[0]?.title}</small></span>
    </button><button type="button" className="client-edit-button" aria-label={'Open '+lead.name} onClick={()=>onOpen(lead.id)}>Open</button>
   </div></article>)}
   {!rows.length&&state.loaded&&<div className="client-empty"><b>{search?'No matches':'No clients in this view'}</b><button type="button" onClick={()=>{setFilter('All contacts');setSearch('')}}>Show all contacts</button></div>}
  </section>
 </div>
}

type Editor='create'|'task'|'file'|'hearing'|'check'|'note';
function toBase64(file:File){
 return new Promise<string>((resolve,reject)=>{
  const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=()=>reject(Error('Cannot read this file.'));r.readAsDataURL(file);
 });
}
function Original({file,blob,close}:{file:CaseFile;blob:Blob;close:()=>void}){
 const [url,setUrl]=useState('');
 useEffect(()=>{
  const local=URL.createObjectURL(blob);
  const timer=setTimeout(()=>setUrl(local),0);
  return ()=>{clearTimeout(timer);URL.revokeObjectURL(local)};
 },[blob]);
 const extension=file.type==='application/pdf'?'pdf':file.type==='image/png'?'png':'jpg';
 return <div className="case-preview">
  <div className="case-line"><b>{file.name}</b><button onClick={close}>Close preview</button></div>
  {url&&(extension==='pdf'?<iframe title={file.name} src={url}/>:<img src={url} alt={file.name}/>)}
  <div className="case-line"><small>{file.kind} · {short(file.added)}</small>{url&&<a download={file.name.replace(/\.[^.]+$/,'')+'.'+extension} href={url}>Download original</a>}</div>
 </div>
}
export function ClientCaseRecord({enabled=true,lead,state,owner,initialCase,calendar,children,billingWorkspace,profile,sampleBalance}:{sampleBalance?:Statement;billingWorkspace?:string;profile?:WorkspaceProfile;enabled?:boolean;lead:Person;state:CaseState;owner:string;initialCase?:string;calendar:(id:string,due:string)=>void;children:ReactNode}){
 const {language:picked}=useLanguage(),language=languageLocale(picked),es=picked==='es';
 const liveBilling=useStatement(sampleBalance?undefined:billingWorkspace,lead);
 const billing=sampleBalance?{...liveBilling,state:sampleBalance}:liveBilling;
 const showBalance=!!(sampleBalance||billingWorkspace);
 const [tab,setTab]=useState(enabled?'file':'contact'),[chosen,choose]=useState(initialCase||'');
 if(!enabled&&!billingWorkspace)return children;
 const cases=casesFor(state.book,lead),current=cases.find(m=>m.id===chosen)||cases[0];
 const content=tab==='balance'&&showBalance&&profile?<ClientBalance model={billing} profile={profile} lead={lead}/>:tab==='contact'||!enabled?children:<div className="case-record">
   <Availability state={state}/>
   {state.loaded&&<MatterPanel key={current?.id||'empty'} {...{current,cases,choose,lead,state,owner,calendar,es}}/>}
  </div>;
 return <>
  <div className="case-tabs" role="group" aria-label="Client record">
   {enabled&&<button aria-pressed={tab==='file'} onClick={()=>setTab('file')}>{state.tax?(es?'Declaración':'Tax return'):es?'Expediente':'Case file'}</button>}
   {showBalance&&<button aria-pressed={tab==='balance'} onClick={()=>setTab('balance')}>{es?'Saldo':'Balance'}{billing.state?' · '+money(totals(billing.state.ledger).balance):''}</button>}
   <button aria-pressed={tab==='contact'} onClick={()=>setTab('contact')}>{es?'Contacto':'Contact'}</button>
  </div>
  {sampleBalance?<fieldset disabled aria-label="Read-only sample">{content}</fieldset>:content}
 </>
}
function MatterPanel({lead,current:m,cases,choose,state,owner,calendar,es}:{lead:Person;current?:ClientCase;cases:ClientCase[];choose:(id:string)=>void;state:CaseState;owner:string;calendar:(id:string,due:string)=>void;es:boolean}){
 const [editing,edit]=useState<Editor|null>(null),[feedback,say]=useState(''),[preview,show]=useState<{file:CaseFile;blob:Blob}>();
 const [pending,setPending]=useState(false);
 const tax=state.tax;
 const notices=m?.files.filter(f=>f.kind==='Court notice')||[];
 const busy=state.busy||pending;
 function begin(action:Editor|null){edit(action);say('');show(undefined)}
 async function save(change:CaseAction){
  say('');
  try{
   const next=await state.save(lead,m?.id||'',change);
   if(change.action==='create')choose(next.cases[0].id);
   edit(null);return true;
  }catch(e){say(message(e));return false}
 }
 async function open(file:CaseFile){
  if(!m)return;
  setPending(true);say('');
  try{show({file,blob:await state.original(m,file)})}catch(e){say(message(e))}
  finally{setPending(false)}
 }
 const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  const form=new FormData(e.currentTarget),get=(key:string)=>String(form.get(key)||'');
  switch(editing){
   case 'create':return save({action:'create',type:get('type'),title:get('title'),owner:get('owner'),...(tax?{year:Number(get('year'))}:{})});
   case 'task':return save({action:'task',owner:get('owner'),title:get('title'),day:get('day')});
   case 'hearing':{
    const date=new Date(get('at'));
    if(!Number.isFinite(date.getTime())||new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16)!==get('at')||new Date(date.getTime()+3600000).getHours()===date.getHours())return say('Check the local time for a daylight saving change.');
    return save({action:'hearing',at:date.toISOString(),zone,source:get('source')});
   }
   case 'note':return save({action:'note',text:get('text')});
   case 'check':return save({action:'check',result:get('result'),source:get('source')});
   case 'file':{
    const f=form.get('scan');
    if(!(f instanceof File)||!f.size||f.size>fileLimit)return say('Choose a PDF, JPEG or PNG up to 2 MB.');
    setPending(true);
    try{await save({action:'file',kind:get('kind'),name:f.name,bytes:await toBase64(f)})}
    catch(e){say(message(e))}finally{setPending(false)}
   }
  }
 }
 const select=(name:string,options:readonly string[],label:string)=><label>{label}<select name={name}>{options.map(s=><option key={s}>{s}</option>)}</select></label>;
 const last=m?.checks[0];
 const editor=editing&&<form className="case-editor" key={editing} onSubmit={submit}>
  <b>{{create:tax?'New return':'New case',task:'New task',hearing:'Provisional hearing',check:'Staff review',file:'Add file',note:tax?'Return note':'New case note'}[editing]}</b>
  {editing==='create'&&(tax?<>{select('type',taxTypes,'Federal return')}{select('year',supportedYears.map(String),'Tax year')}</>:select('type',caseTypes,'Filing or matter'))}
  {(editing==='create'||editing==='task')&&<>{(!tax||editing==='task')&&<label>{editing==='create'?'Case name':'Task'}<input name="title" required maxLength={120}/></label>}<label>Assigned to<input name="owner" required maxLength={80} defaultValue={m?.owner||owner}/></label></>}
  {editing==='task'&&<label>Internal due date<input type="date" name="day"/></label>}
  {editing==='file'&&<>{select('kind',tax?taxFiles:fileKinds,'Document type')}<label>PDF, JPEG or PNG · 2 MB maximum<input name="scan" type="file" accept="image/jpeg,image/png,application/pdf" required/></label></>}
  {editing==='note'&&<label>Private note<textarea rows={4} name="text" maxLength={2000} required/></label>}
  {editing==='check'&&select('result',checkResults,'Manual outcome')}
  {editing==='hearing'&&<label>Hearing time in {zone}<input type="datetime-local" name="at" required/><small>Convert the notice time to this zone first. This entry stays provisional.</small></label>}
  {(editing==='hearing'||editing==='check')&&<label>Source file<select name="source" defaultValue="" required><option disabled value="">Select a file</option>{(editing==='hearing'?notices:m?.files||[]).map(f=><option value={f.id} key={f.id}>{f.name} · {short(f.added)}</option>)}</select></label>}
  <div className="case-line"><button type="button" disabled={busy} onClick={()=>begin(null)}>Cancel</button><button className="case-save" type="submit" disabled={busy}>{busy?'Saving…':'Save'}</button></div>
 </form>;
 if(preview)return <Original {...preview} close={()=>show(undefined)}/>;
 return <>
  {m?<div className="case-line">
   {cases.length===1?<strong>{m.title}</strong>:<select disabled={busy} value={m.id} aria-label={tax?'Current return':'Current case'} onChange={e=>choose(e.target.value)}>{cases.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select>}
   <button disabled={busy} onClick={()=>begin('create')}>{tax?'New return':'New case'}</button>
  </div>:!editing&&<div className="case-empty"><b>{tax?'No tax returns yet':es?'Sin expediente':'No cases yet'}</b><p>{tax?'Start a return to organize tax documents and prepare a federal worksheet.':'Create a case to keep its documents, tasks and dates with this client.'}</p><button className="case-save" onClick={()=>begin('create')}>{tax?'New return':'New case'}</button></div>}
  {feedback&&<p role="alert">{feedback}</p>}
  {editor}
  {m&&!editing&&<>
   <div className="case-line"><span><b>{tax?'Preparer':m.type}</b><small>{m.owner}</small></span><select aria-label={tax?"Return stage":"Case stage"} disabled={busy} value={m.stage} onChange={e=>void save({action:'stage',stage:e.target.value})}>{(tax?taxStages:stages).map(s=><option key={s}>{s}</option>)}</select></div>
   <div className="case-group">
    <div className="case-line"><b>{es?'Archivos':'Files'} · {m.files.length}</b><button disabled={busy} onClick={()=>begin('file')}>Add file</button></div>
    {!m.files.length&&<small>{tax?'Add wage statements and supporting documents.':'Add the first scan, form draft or court notice.'}</small>}
    {m.files.map(f=><button className="case-row" key={f.id} disabled={busy} onClick={()=>void open(f)}><i>{f.type.split('/')[1].toUpperCase()}</i><span><b>{f.name}</b><small>{f.kind} · {short(f.added)} · {Math.ceil(f.size/1024)} KB</small></span></button>)}
   </div>
   <div className="case-group">
    <div className="case-line"><b>{es?'Tareas abiertas':'Open tasks'} · {m.tasks.filter(t=>!t.done).length}</b><button disabled={busy} onClick={()=>begin('task')}>Add task</button></div>
    {m.tasks.map(t=><div className="case-row" key={t.id}><input type="checkbox" aria-label={t.title} checked={!!t.done} disabled={busy} onChange={e=>void save({action:'resolve',task:t.id,done:e.target.checked})}/><span><b>{t.done?<s>{t.title}</s>:t.title}</b><small>{t.owner}</small></span>{t.day&&!t.done&&<button onClick={()=>calendar('case-task:'+t.id,t.day+'T12:00:00')}>{short(t.day+'T12:00:00')}</button>}</div>)}
   </div>
   {tax?<TaxWorksheet client={lead.name} m={m} save={save} open={open} busy={busy}/>:<div className="case-group">
    <div className="case-line"><b>{es?'Audiencias':'Hearings'}</b>{notices.length>0&&<button disabled={busy} onClick={()=>begin('hearing')}>Add hearing</button>}</div>
    {!notices.length&&<small>Attach a court notice to record a hearing.</small>}
    {m.hearings.map(h=><div className="case-row" key={h.id}><Icon name="calendar"/><span><b>{hearingLabel(h)}</b><small>{es?'Audiencia sin verificar':'Review required'} · {m.files.find(f=>f.id===h.source)?.name}</small></span><button onClick={()=>calendar('case-hearing:'+h.id,h.at)}>Calendar</button></div>)}
    <div className="case-line"><span><b>EOIR · Manual</b><small>{last?last.result+' · '+short(last.at):es?'EOIR sin consultar':'No check recorded'}</small></span>{!!m.files.length&&<button disabled={busy} onClick={()=>begin('check')}>Log review</button>}</div>
    <a target="_blank" rel="noreferrer" href="https://acis.eoir.justice.gov/en/">Check EOIR manually <Icon name="external" size={14} inline/></a>
   </div>}
   <div className="case-group">
    <div className="case-line"><b>{es?'Actividad':tax?'Return activity':'Case activity'}</b><button disabled={busy} onClick={()=>begin('note')}>Add note</button></div>
    {[...m.notes,...m.checks.map(c=>({at:c.at,text:'Staff review · '+c.result+' · '+m.files.find(f=>f.id===c.source)?.name})),{at:m.created,text:tax?'Return created':'Case created'}].sort((a,b)=>b.at.localeCompare(a.at)).map((n,i)=><p key={i}>{n.text}<small>{short(n.at)}</small></p>)}
   </div>
  </>}
 </>
}
