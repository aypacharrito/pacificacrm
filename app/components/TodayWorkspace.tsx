"use client";

import {languageLocale} from "../lib/languages";
import {useEffect, useMemo, useState} from "react";
import AttachmentReview from "./AttachmentReview";
import GmailTriagePanel from "./GmailTriagePanel";
import NoteReminders, {displayName, type ReminderInspector} from "./NoteReminders";
import Icon from "./Icon";
import {useLanguage} from "./LanguageProvider";
import {dateValue, leadPriority, rankLeads, type LeadPriorityInput} from "../lib/lead-priority";

type TodayLead = LeadPriorityInput & {name:string; phone:string; city:string; source:string; leadCost:number; product:string};
type Source = {name:string; count:number; cost:number; appointments:number};
type Props = ReminderInspector & {
  leads:TodayLead[]; assistantName:string; isOwner?:boolean;
  onOpen:(id:number)=>void; onCall:(id:number)=>void; onImport:()=>void; onAdd:()=>void;
  onAssistant:()=>void; onAssistantIntent:()=>void; cacheScope?:string; sampleTasks?:React.ReactNode;
};

const day = 24 * 60 * 60 * 1000;

function overview(leads:TodayLead[], now:number) {
  const open = leads.filter(lead=>lead.stage !== "Closed" && !lead.doNotCall);
  const sources = new Map<string,Source>();
  let due = 0, appointments = 0, untouched = 0, recent = 0;
  for (const lead of open) {
    const booked = lead.stage === "Appointment" || lead.outcome === "Appointment set";
    const arrival = dateValue(lead.received);
    if (leadPriority(lead, now).due) due++;
    if (booked) appointments++;
    if (lead.outcome === "Not contacted") untouched++;
    if (arrival <= now && now - arrival < day) recent++;
    const name = lead.source || "Unspecified";
    const row = sources.get(name) || {name, count:0, cost:0, appointments:0};
    row.count++;
    row.cost += lead.leadCost;
    if (booked) row.appointments++;
    sources.set(name,row);
  }
  return {
    total:open.length, ranked:rankLeads(open,now).slice(0,8),
    sources:[...sources.values()].sort((a,b)=>b.count-a.count).slice(0,4),
    metrics:[["New in 24h",recent],["Follow-ups due",due],["Uncontacted",untouched],["Appointments",appointments]] as const,
  };
}

export default function TodayWorkspace({sampleTasks,leads,onOpen,onCall,onImport,onAdd,isOwner,assistantName,onAssistant,onAssistantIntent,selectedLeadId,inspectorHost,cacheScope}:Props) {
  const {language: chosen,t} = useLanguage(), language = languageLocale(chosen);
  const dateFormat = useMemo(()=>new Intl.DateTimeFormat(language,{weekday:"long",month:"long",day:"numeric"}),[language]);
  const [now,setNow] = useState(Date.now);
  useEffect(()=>{
    const timer = window.setInterval(()=>setNow(Date.now()),60000);
    return ()=>window.clearInterval(timer);
  },[]);
  const {total,ranked,sources,metrics} = useMemo(()=>overview(leads,now),[leads,now]);

  return <div className="today-workspace daybook">
    <header className="day-cover">
      <div className="day-heading">
        <time dateTime={new Date(now).toISOString()} suppressHydrationWarning>{dateFormat.format(now)}</time>
        <h1>{t("Today")}</h1>
        <button type="button" className="day-ask" aria-haspopup="dialog" aria-controls="pacifica-assistant"
          onFocus={onAssistantIntent} onPointerEnter={onAssistantIntent} onPointerDown={onAssistantIntent} onClick={onAssistant}>
          <Icon name="spark"/> {t("Ask")} {assistantName}
        </button>
      </div>
    </header>
    <dl className="day-figures" aria-label="Workspace overview">
      {metrics.map(([label,count])=><div key={label}><dt>{t(label)}</dt><dd>{count.toLocaleString(language)}</dd></div>)}
    </dl>
    <div className="day-split">
      {sampleTasks??<NoteReminders leads={leads} onOpen={onOpen} selectedLeadId={selectedLeadId} inspectorHost={inspectorHost} cacheScope={cacheScope}/>}
      <aside className="day-secondary">
        <section className="day-tools" aria-label="Contact actions">
          <button type="button" disabled={!!sampleTasks} onClick={onAdd}><span><Icon name="plus"/></span>{t("New lead")}</button>
          <button type="button" disabled={!!sampleTasks} onClick={onImport}><span><Icon name="upload"/></span>{t("Import contacts")}</button>
          {!sampleTasks&&<AttachmentReview leads={leads}/>}
        </section>
        <section className="day-sources" aria-labelledby="day-sources-title">
          <header className="day-section-heading"><h2 id="day-sources-title">{t("Lead sources")}</h2></header>
          {sources.map(source=><article key={source.name}><div><strong>{source.name}</strong><span>{source.count.toLocaleString(language)} {t("open")}</span></div>
            <meter min={0} max={total} value={source.count} aria-label={source.name+" share of open leads"}/>
            <small>{source.appointments} appts · ${source.cost.toFixed(0)} spend</small>
          </article>)}
          {!sources.length&&<p className="day-empty">{t("Sources appear when you add a lead.")}</p>}
        </section>
        {isOwner&&!sampleTasks&&<GmailTriagePanel today/>}
      </aside>
    </div>
    <section className="day-queue" aria-labelledby="day-queue-title">
      <header className="day-section-heading"><h2 id="day-queue-title">{t("Priority queue")}</h2><span>{total.toLocaleString(language)} {t("open")}</span></header>
      {ranked.map(lead=>{
        const priority = leadPriority(lead,now);
        const name = displayName(lead.name);
        const initials = name.split(/\s+/).slice(0,2).map(word=>word[0]).join("").toUpperCase();
        return <article className="day-lead" data-contact-row={lead.id} key={lead.id}>
          <button className="day-contact" onClick={()=>onOpen(lead.id)}>
            <span aria-hidden="true" className="day-avatar">{initials}</span>
            <span><strong data-contact-label="">{name}</strong><small>{[lead.product,lead.source].filter(Boolean).join(" · ")}</small></span>
          </button>
          <span className="day-reason" title={priority.detail}>{priority.reason}</span>
          <button className="day-call" type="button" disabled={!!sampleTasks} aria-label={"Call "+lead.name} onClick={()=>onCall(lead.id)}><Icon name="dial"/></button>
        </article>;
      })}
      {!ranked.length&&<p className="day-empty">{t("Your queue is clear.")}</p>}
    </section>
  </div>;
}
