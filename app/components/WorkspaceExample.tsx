'use client';

import {useEffect, useMemo, useRef, useState} from 'react';
import {types, type PreviewProps, type PreviewType} from './WorkspaceGallery';
import {useLanguage} from './LanguageProvider';
import {caseCalendar} from '../lib/client-cases';
import {sidebarTabs, dealerTabs} from '../lib/workspace-layout';
import type {OfficeItem} from '../lib/office-schedule';
import type {WorkspaceProfile} from '../lib/workspace-profile';
import {cars, people, type Book} from '../lib/finance';
import WorkspaceSidebar from './WorkspaceSidebar';
import WorkspaceChromeMetrics from './WorkspaceChromeMetrics';
import MobileNavigation from './MobileNavigation';
import OfficeDesk from './OfficeDesk';
import TodayWorkspace from './TodayWorkspace';
import CallLogReport from './CallLogReport';
import WorkspaceProfileSettings from './WorkspaceProfileSettings';
import CoveMark from './connected/CoveMark';
import {useDialogFocus} from '../hooks/use-dialog-focus';
import {ClientCaseRecord, LegalClients, type CaseState} from './ClientCases';
import type {ClientCase, CaseFile} from '../lib/client-cases';
import type {Statement} from '../lib/client-balances';
import {defaultWorkspaceProfile} from '../lib/workspace-profile';
import {emptyBook, transition} from '../lib/finance';
import FinanceDesk from './FinanceDesk';
import Icon from './Icon';
import styles from './WorkspaceGallery.module.css';

// These examples have no workspace ID, user data, provider callbacks or transport.
const clients = ['Sofia Rivera','Jordan Ellis','Avery Chen','Daniel Garcia'].map((name,i)=>({
  id:i+1, name, importedAt:'sample', clientStatus:'active' as const,
  phone:'(202) 555-010'+i, email:'client'+i+'@example.invalid',
}));

function makeSamples(tax:boolean){
  const now=Date.now();
  const at=(days:number)=>new Date(now+days*86400000).toISOString();
  const day=(days:number)=>at(days).slice(0,10);
  const file=(name:string,kind:CaseFile['kind'],days:number):CaseFile=>({
    id:kind,name,kind,type:'application/pdf',size:182300+days*3500,added:at(days),sha256:'',
  });
  const entries=clients.map((c,i):ClientCase=>{
    const documents=tax?[file('Wage statement.pdf','W-2',-4),file('Intake organizer.pdf','Organizer',-5)]:
      [file('Hearing notice.pdf','Court notice',-3),file('Supporting records.pdf','Evidence',-5)];
    const titles=tax?['Review wage statements','Collect second W-2','Confirm mailing address','Review draft with client']:
      ['Prepare for hearing','Review family records','Request missing documents','Review petition'];
    const type:ClientCase['type']=tax?'Form 1040':i===0?'Removal proceedings':i===1?'I-485 · Family adjustment':i===2?'Other':'I-360 · SIJ';
    return {
      id:'example-'+i,leadId:c.id,contactStamp:c.importedAt,created:at(-6),updated:at(-1),
      title:tax?'2025 · Form 1040':['Immigration court','Family adjustment','Intake consultation','Juvenile petition'][i],
      owner:i%2?'Taylor Brooks':'Morgan Lee',type,year:tax?2025:undefined,
      stage:tax?(i===0?'Preparer review':i===2?'Intake':'Preparing'):(i===0?'Practitioner review':i===2?'Intake':'Gathering evidence'),
      files:i===2?[]:documents,
      tasks:[{id:'task'+i,title:titles[i],day:day(i+2),owner:i%2?'Taylor Brooks':'Morgan Lee',created:at(-1)}],
      hearings:!tax&&i===0?[{id:'hearing',at:day(18)+'T17:00:00.000Z',zone:'America/Los_Angeles',source:'Court notice',created:at(-2)}]:[],
      notes:[{text:tax?'Intake completed. Review outstanding documents.':'Intake completed. Follow-up scheduled.',at:at(-2)}],checks:[],
      draft:tax&&i===0?{filing:'Single',confirmed:true,updated:at(-1),w2:[{source:'W-2',wages:6575000,withheld:630000}]}:undefined,
    };
  });
  const balances=clients.map((_,i):Statement=>({
    revision:'example',branding:{recipient:'',link:'',logo:''},
    ledger:{entries:[
      {id:'paid',kind:'payment',amount:15000,description:'Initial payment',at:at(-3)},
      {id:'fee',kind:'fee',amount:(tax?45000:105000)+10000*i,description:tax?'Return preparation':'Legal services',at:at(-5)},
    ],plan:{first:day(7),monthly:15000,baseline:15000}},
  }));
  return {entries,balances};
}

const brands = {tax:'Harbor Tax Services',legal:'Rivera Legal Group',automotive:'Coastline Motors'};
const noop=()=>{};
const startBook=()=>[2,1,0].reduce((previous,i)=>transition(previous,{
  action:'new',person:i,co:-1,car:i,scenario:0,
},Date.now(),String(i+1).padStart(6,'0')),emptyBook());

function makeOffice(type:PreviewType){
  const dealer=type==='automotive', tax=type==='tax';
  const {entries,balances}=makeSamples(tax);
  const now=Date.now();
  const leads=clients.map((c,i)=>({
    ...c,name:dealer?people[i]:c.name,city:'Pasadena',stage:i===0?'Appointment':i===2?'New lead':'Follow-up',
    source:['Referral','Website','Walk-in','Referral'][i],assignedTo:entries[i].owner,
    product:dealer?cars[i%cars.length].name:entries[i].title,leadCost:0,attempts:i===2?0:1,
    followUp:new Date(now+i*86400000+3600000).toISOString(),received:new Date(now-i*86400000).toISOString(),
    doNotCall:false,lastContact:'',sourceDisposition:'',outcome:i===0?'Appointment set':i===2?'Not contacted':'Interested',
    task:dealer?['Schedule a test drive','Review financing options','Confirm trade-in value','Send vehicle details'][i]:entries[i].tasks[0].title,
  }));
  const appointments:OfficeItem[]=leads.map((lead,i)=>({
    id:'visit'+i,leadId:lead.id,kind:'appointment',status:'open',title:lead.name+' · '+(dealer?'Test drive':tax?'Return review':'Consultation'),
    dueAt:lead.followUp,durationMinutes:45,amount:0,reminderAt:'',reminderState:'off',createdAt:new Date(now).toISOString(),
  }));
  const logs=leads.filter(c=>c.attempts).map(c=>({
    id:'call'+c.id,name:c.name,phone:c.phone,startedAt:c.received,duration:120+c.id*22,
    outcome:c.outcome,status:'Completed',campaign:c.product,source:c.source,
  }));
  const profile:WorkspaceProfile={...defaultWorkspaceProfile,businessName:brands[type],industry:type,
    mode:'sales',businessTypeLabel:types.find(x=>x.id===type)!.name,agentName:'Morgan Lee',callbackNumber:'(202) 555-0190',
    replyToEmail:'team@example.invalid',emailSignature:'Morgan Lee · '+brands[type],
    onboardingCompleted:true,teamMembers:['Morgan Lee','Taylor Brooks']};
  const readOnly=async()=>{throw Error('This is a read-only example.')};
  const state:CaseState={tax,book:{revision:'example',cases:dealer?[]:entries},busy:false,loaded:true,error:'',
    refresh:async()=>{},save:readOnly,original:readOnly};
  return {profile,leads,appointments,logs,state,balances,dates:caseCalendar(state.book.cases),book:dealer?startBook():undefined};
}
type Sample=ReturnType<typeof makeOffice>;
type Lead=Sample['leads'][number];
type DirectoryProps={leads:Lead[];open:(id:number)=>void};

function Directory({leads,open,title}:{title:string}&DirectoryProps){
  const [query,search]=useState('');
  const visible=leads.filter(l=>[l.name,l.email,l.phone,l.product].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="page-view crm-view">
    <header className="module-bar"><h1>{title}</h1></header>
    <div className="crm-summary five">
      <article><span>{title}</span><b>{leads.length}</b></article>
      <article><span>Lead spend</span><b>$0</b></article>
      <article><span>Follow-ups</span><b>{leads.filter(l=>l.stage==='Follow-up').length}</b></article>
      <article><span>Appointments</span><b>{leads.filter(l=>l.stage==='Appointment').length}</b></article>
      <article><span>Call attempts</span><b>{leads.reduce((n,l)=>n+l.attempts,0)}</b></article>
    </div>
    <div className="crm-tools"><div className="crm-search-shell"><Icon name="search"/>
      <input className="crm-search-input" value={query} onChange={e=>search(e.target.value)} type="search" aria-label="Search contacts" placeholder="Search name, phone or email"/>
    </div></div>
    <div className="table-card crm-table smart-table">
      <div className="table-head"><span>Contact</span><span>Source &amp; owner</span><span>Stage</span><span>Last result</span><span>Next follow-up</span></div>
      {visible.map(l=><button className="table-row" key={l.id} onClick={()=>open(l.id)}>
        <span><i>{l.name.split(' ').map(x=>x[0]).join('')}</i><span><b>{l.name}</b><small>{l.phone} · {l.email}</small><small>{l.product}</small></span></span>
        <span className="lead-source"><b>{l.source}</b><small>{l.assignedTo}</small></span>
        <span><em className={'stage '+l.stage.toLowerCase().replace(' ','-')}>{l.stage}</em></span>
        <span>{l.outcome}<small>{l.attempts} {l.attempts===1?'attempt':'attempts'}</small></span>
        <span>{new Date(l.followUp).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}</span>
      </button>)}
      {!visible.length&&<div className="empty-state">No matching contacts</div>}
    </div>
  </div>;
}

function SampleInbox({leads,open,mail}:DirectoryProps&{mail:boolean}){
  const [index,setIndex]=useState(0);
  const lead=leads[index];
  const replies=['Thanks for confirming!','See you then.','That time works for me.','Great, thank you!'];
  return <div className={'page-view '+styles.inbox}>
    <div><h2>{mail?'Inbox':'Messages'}</h2>
      {leads.map((l,i)=><button key={l.id} aria-pressed={i===index} onClick={()=>setIndex(i)}>
        <b>{l.name}</b><small>{mail?l.product:replies[i]}</small>
      </button>)}
    </div>
    <article>
      <button onClick={()=>open(lead.id)}><b>{lead.name}</b><small>{mail?lead.email:lead.phone}</small></button>
      {mail?<><h2>{lead.product}</h2><p>Hi Morgan,</p><p>Is there anything else I should bring to my appointment?</p><p>Thanks,<br/>{lead.name}</p></>:
        <><p className={styles.bubble}>Hi {lead.name.split(' ')[0]}, your appointment is confirmed for {new Date(lead.followUp).toLocaleDateString()}.</p>
          <p className={styles.reply}>{replies[index]}</p></>}
      <small>Sample conversation · Sending is off</small>
    </article>
  </div>;
}

function SampleRecord({lead,office,close,calendar}:{lead:Lead;office:Sample;close:()=>void;calendar:()=>void}){
  const ref=useRef<HTMLElement>(null);
  useDialogFocus(ref,true,close);
  const dealer=office.profile.industry==='automotive';
  const contact=<div className="case-record"><div className="case-group">
    <b>Contact information</b><p>{lead.phone}</p><p>{lead.email}</p><p>{lead.product}</p>
    <b>Next step</b><p>{lead.task}</p>
  </div></div>;
  return <div className="drawer-backdrop" onClick={close}>
    <aside ref={ref} role="dialog" tabIndex={-1} aria-modal="true" onClick={e=>e.stopPropagation()}
      className={'contact-drawer legal-drawer '+styles.record} aria-label={'Contact details for '+lead.name}>
      <header><div className="drawer-person"><i>{lead.name.split(' ').map(p=>p[0]).join('')}</i>
        <span><small>Sample {dealer?'customer':'client'} · Read only</small><h2>{lead.name}</h2><small>{lead.phone}</small></span>
      </div><button type="button" aria-label="Close contact" onClick={close}><Icon name="close" size={18}/></button></header>
      {dealer?contact:<ClientCaseRecord state={office.state} lead={lead} owner={office.profile.agentName}
        profile={office.profile} sampleBalance={office.balances[lead.id-1]} calendar={calendar}>{contact}</ClientCaseRecord>}
    </aside>
  </div>;
}

export default function WorkspaceExample({type,change,exit}:PreviewProps){
  const {t}=useLanguage();
  const [office]=useState(()=>makeOffice(type));
  const {leads,profile,state}=office;
  const tabs=useMemo(()=>sidebarTabs(undefined,undefined,type,false).filter(tab=>!tab.hidden),[type]);
  const [view,go]=useState(tabs[0].id);
  const [selected,select]=useState<number>();
  const [collapsed,collapse]=useState(false);
  const [book,updateBook]=useState<Book>();
  const lead=leads.find(l=>l.id===selected);
  const current=tabs.find(tab=>tab.id===view);
  const title=current?.label||(view==='cove'?'Cove':'Settings');
  const nav:[string,string,string][]=tabs.map(tab=>[tab.id,tab.label,tab.icon]);
  const mobile=[...nav,['cove','Cove','spark'],['settings','Settings','gear']].map(([id,label,icon])=>
    ({id,label:t(label),icon:id==='cove'?<CoveMark size={20}/>:<Icon name={icon}/>}));
  const open=(id:string)=>{select(undefined);go(id)};
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(e.key!=='Escape'||e.defaultPrevented||e.target instanceof HTMLSelectElement||document.querySelector('[role="dialog"],dialog[open]'))return;
      exit();
    };
    window.addEventListener('keydown',key);
    return ()=>window.removeEventListener('keydown',key);
  },[exit]);
  const controls=<div className={styles.controls}>
    <span>Sample workspace</span>
    <label>
      <select value={type} aria-label="Preview workspace type" onChange={event=>change(event.target.value as PreviewType)}>
        {types.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>
    <button type="button" onClick={exit} aria-label="Back to my workspace">
      <span>Back to my workspace</span><b>Back to mine</b>
    </button>
  </div>;
  const tasks=<section className={styles.tasks}><h2>Follow-ups</h2>{leads.map(l=>
    <button key={l.id} onClick={()=>select(l.id)}><b>{l.task}</b><small>{l.name} · {new Date(l.followUp).toLocaleDateString()}</small></button>)}</section>;
  return <main id="pacifica-sample" className={'app-shell '+styles.preview+(collapsed?' sidebar-collapsed':'')} data-pacifica-workspace="" data-view={view}
    data-workspace-preview={type} onDrop={event=>event.preventDefault()} onDragOver={event=>event.preventDefault()}>
    <WorkspaceChromeMetrics/>
    <MobileNavigation active={view} items={mobile} onNavigate={open} syncStatus="Sample workspace"/>
    <WorkspaceSidebar nav={nav} active={view} count={leads.length} visibleAssistantName="Cove" messageUnreadCount={0}
      sidebarCollapsed={collapsed} toggleSidebar={()=>collapse(!collapsed)} openTab={open}>
      <div className="sidebar-foot">
        <div className="agent"><span>ML</span><div><b>Morgan Lee</b><small><i/> owner</small></div></div>
        <button aria-label="Owner settings" title="Settings" onClick={()=>open('settings')}><Icon name="gear"/></button>
      </div>
    </WorkspaceSidebar>
    <section className="workspace">
      <header className="topbar">
        <div className="workspace-location"><Icon name={current?.icon||'gear'}/><span>{t(title)}</span></div>
        {controls}
      </header>
      {view==='clients'&&<div className="page-view clients-view"><LegalClients leads={leads} state={state} onOpen={select}/></div>}
      {view==='leads'&&<Directory title={title} leads={leads} open={select}/>}
      {view==='office'&&<div className="page-view calendar-page">
        <OfficeDesk sampleItems={office.appointments} caseDates={office.dates} onOpenCase={id=>select(id)} leads={leads}
          profile={profile} onProfile={noop} isOwner={false} onOpen={select} onOpenToday={()=>open('today')}/>
      </div>}
      {office.book&&dealerTabs.includes(view)&&<div className="page-view">
        <FinanceDesk key={view} workspace="" brand={profile.businessName} entry={view} admin={false}
          previewBook={office.book} sampleState={book} onSampleChange={updateBook}/>
      </div>}
      {view==='today'&&<TodayWorkspace leads={leads} sampleTasks={tasks} onOpen={select} onCall={noop} onImport={noop} onAdd={noop}
        assistantName="Cove" onAssistant={()=>open('cove')} onAssistantIntent={noop}/>}
      {view==='activity'&&<div className="page-view report-view"><header className="module-bar"><h1>{t('Reports')}</h1></header>
        <CallLogReport logs={office.logs} leadSpend={0} callerId="(202) 555-0190" agentName={profile.agentName}
          recordingEnabled={false} onOpenRecordingSettings={()=>open('settings')}/>
      </div>}
      {(view==='messages'||view==='connected-mail')&&<SampleInbox key={view} mail={view==='connected-mail'} leads={leads} open={select}/>}
      {view==='settings'&&<div className="page-view settings-page"><div className={styles.profile}>
        <fieldset disabled><WorkspaceProfileSettings profile={profile} onChange={noop}/></fieldset>
      </div></div>}
      {view==='cove'&&<div className={'page-view '+styles.cove}>
        <CoveMark size={52}/><h2>{profile.businessName}</h2>
        <p>Explore the sample workspace. Live Cove actions are off.</p>
        <div>{tabs.slice(0,3).map(tab=><button key={tab.id} onClick={()=>open(tab.id)}>Open {tab.label}</button>)}</div>
      </div>}
    </section>
    {lead&&<SampleRecord key={lead.id} lead={lead} office={office} close={()=>select(undefined)} calendar={()=>open('office')}/>}
  </main>;
}
