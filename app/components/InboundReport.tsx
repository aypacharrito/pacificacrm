"use client";
import {useEffect,useMemo,useState} from "react";
import {channelLabel,cleanSlug,inboundSummary,UNATTRIBUTED,type PageStats,type ReportCall,type ReportLead} from "../lib/inbound";
import styles from "./InboundReport.module.css";

type Page={id:string;slug:string;enabled:boolean;licenseNumber:string;stats:PageStats};
type Setup={pages:Page[];business:string;phone:string;textReady:boolean;canEdit:boolean};

const pct=(part:number,whole:number)=>whole?`${Math.round(part/whole*100)}%`:"—";
function minutes(value:number|null){if(value===null)return "—";if(value<60)return `${value} min`;const hours=value/60;return hours<48?`${Math.round(hours*10)/10} h`:`${Math.round(hours/24)} d`}
function ago(iso:string){const diff=Date.now()-Date.parse(iso),m=Math.round(diff/60000);if(m<60)return `${Math.max(1,m)} min ago`;const h=Math.round(m/60);if(h<48)return `${h} h ago`;return new Date(iso).toLocaleDateString(undefined,{month:"short",day:"numeric"})}

/**
 * Reports → Inbound: the workspace's offer page (address, on/off, license) and, for the last 30 days, every inbound
 * contact grouped by how it arrived and where from, with how many were reached, quoted and won and how fast.
 */
export default function InboundReport({leads,calls,onOpenLead}:{leads:ReportLead[];calls:ReportCall[];onOpenLead:(id:number)=>void}){
  const summary=useMemo(()=>inboundSummary(leads,calls),[leads,calls]);
  const [setup,setSetup]=useState<Setup|null>(null),[error,setError]=useState(""),[editing,setEditing]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const [slug,setSlug]=useState(""),[license,setLicense]=useState("");
  async function load(){
    try{const response=await fetch("/api/crm/inbound",{cache:"no-store"}),data=await response.json();if(!response.ok)throw Error(data.error);setSetup(data);const page=data.pages[0];setSlug(page?.slug||cleanSlug(data.business)||"");setLicense(page?.licenseNumber||"");setError("")}
    catch(e){setError(e instanceof Error&&e.message?e.message:"Inbound page settings could not load.")}
  }
  useEffect(()=>{void load()},[]);
  async function save(enabled:boolean){
    setBusy(true);setMessage("");
    try{const response=await fetch("/api/crm/inbound",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({slug,licenseNumber:license,enabled})}),data=await response.json();if(!response.ok)throw Error(data.error);setEditing(false);setMessage(enabled?"Your page is live.":"Your page is off. Visitors see “not found”.");await load()}
    catch(e){setMessage(e instanceof Error?e.message:"Could not save.")}finally{setBusy(false)}
  }
  const page=setup?.pages[0],url=page&&typeof location!=="undefined"?`${location.origin}/go/${page.slug}`:"";
  const stats=page?.stats;
  return <section className={styles.inbound} aria-labelledby="inbound-heading">
    <header className={styles.head}><div><h2 id="inbound-heading">Inbound</h2><p>People who reached out to you in the last 30 days: web requests, calls and texts.</p></div></header>

    <div className={styles.metrics}>
      <article><span>Inbound contacts</span><b>{summary.total}</b></article>
      <article><span>Reached</span><b>{summary.reached}</b><small>{pct(summary.reached,summary.total)}</small></article>
      <article><span>Waiting for you</span><b className={summary.waiting?styles.warn:""}>{summary.waiting}</b></article>
      <article><span>Median first reply</span><b>{minutes(summary.medianMinutes)}</b></article>
      <article><span>Quoted</span><b>{summary.quoted}</b><small>{pct(summary.quoted,summary.total)}</small></article>
      <article><span>Won</span><b>{summary.won}</b><small>{pct(summary.won,summary.total)}</small></article>
    </div>

    <div className={styles.grid}>
      <section className={styles.card} aria-label="Your inbound page">
        <div className={styles.cardHead}><div><span className={styles.label}>Offer page</span><h3>Auto renewal review</h3></div>{page&&<span className={page.enabled?styles.live:styles.off}>{page.enabled?"Live":"Off"}</span>}</div>
        {error&&<p className={styles.muted} role="alert">{error}</p>}
        {setup&&page&&!editing&&<>
          <p className={styles.url}><a href={`/go/${page.slug}`} target="_blank" rel="noreferrer">{url.replace(/^https?:\/\//,"")}</a><span> · </span><a href={`/go/${page.slug}/es`} target="_blank" rel="noreferrer">Español</a></p>
          {stats&&<div className={styles.funnel} aria-label="Page activity, last 30 days">
            <div><b>{stats.view}</b><span>Visits</span><small>{stats.es?`${stats.es} in Spanish`:"\u00a0"}</small></div>
            <div><b>{stats.call}</b><span>Call taps</span></div>
            <div><b>{stats.text}</b><span>Text taps</span></div>
            <div><b>{stats.request}</b><span>Requests</span><small>{pct(stats.request,stats.view)} of visits</small></div>
          </div>}
          <p className={styles.muted}>{setup.phone?`Call${setup.textReady?" and text":""} buttons use your Pacifica number.${setup.textReady?"":" Text us appears once texting is approved."}`:"Add a Pacifica number in Settings → Calling to show Call and Text buttons."} Texts that start with REVIEW or REVISION are credited to this page.</p>
          <nav className={styles.row}>
            <button type="button" onClick={()=>{void navigator.clipboard.writeText(url).then(()=>setMessage("Link copied."),()=>setMessage(url))}}>Copy link</button>
            {setup.canEdit&&<button type="button" onClick={()=>setEditing(true)}>Edit</button>}
            {setup.canEdit&&<button type="button" disabled={busy} onClick={()=>void save(!page.enabled)}>{page.enabled?"Turn off":"Turn on"}</button>}
          </nav>
          <p className={styles.muted}>Tip: add <code>?utm_source=instagram</code> (or google, flyer, partner name) to the link where you share it, so Reports shows where each request came from.</p>
        </>}
        {setup&&(!page||editing)&&(setup.canEdit?<form className={styles.form} onSubmit={event=>{event.preventDefault();void save(true)}}>
          <p className={styles.muted}>A public page in English and Spanish where drivers ask for a renewal review, call or text you. Requests come into Contacts with where they came from. Nothing is sent or advertised for you.</p>
          <label>Web address<span className={styles.prefix}><i>{typeof location!=="undefined"?location.host:""}/go/</i><input value={slug} required maxLength={40} onChange={event=>setSlug(cleanSlug(event.target.value)||event.target.value.toLowerCase())}/></span></label>
          <label>Agency license number<input value={license} required maxLength={20} placeholder="e.g. 0K12345" onChange={event=>setLicense(event.target.value.toUpperCase())}/></label>
          <p className={styles.muted}>Shown on the page: {setup.business||"your agency name (add it in Settings → Workspace)"}{license?` · CA license ${license}`:""}.</p>
          <nav className={styles.row}><button type="submit" className={styles.primary} disabled={busy}>{busy?"Saving…":page?"Save":"Create my page"}</button>{page&&<button type="button" onClick={()=>setEditing(false)}>Cancel</button>}</nav>
        </form>:<p className={styles.muted}>The workspace owner or a manager can create the inbound page.</p>)}
        {!setup&&!error&&<p className={styles.muted}>Loading…</p>}
        <p className={styles.muted} role="status">{message}</p>
      </section>

      <section className={styles.card} aria-label="Where inbound contacts came from">
        <div className={styles.cardHead}><div><span className={styles.label}>Routes</span><h3>Where they came from</h3></div></div>
        {summary.rows.length?<table className={styles.table}><thead><tr><th scope="col">Route</th><th scope="col">Contacts</th><th scope="col">Reached</th><th scope="col">First reply</th><th scope="col">Quoted</th><th scope="col">Won</th></tr></thead>
          <tbody>{summary.rows.map(row=><tr key={row.key}><th scope="row"><span>{channelLabel[row.channel]}</span><small className={row.source===UNATTRIBUTED?styles.dim:""}>{row.source}</small></th><td>{row.leads}</td><td>{row.reached}</td><td>{minutes(row.medianMinutes)}</td><td>{row.quoted}</td><td>{row.won}</td></tr>)}</tbody></table>
          :<p className={styles.muted}>No inbound contacts in the last 30 days yet. Web requests, calls from new numbers and texts from new numbers show up here.</p>}
        <p className={styles.muted}>“Unattributed” means the visit, call or text didn’t say where it came from. The person’s own answer to “How did you hear about us?” is saved on their contact.</p>
      </section>
    </div>

    {summary.recent.length>0&&<section className={styles.card} aria-label="Latest inbound contacts">
      <div className={styles.cardHead}><div><span className={styles.label}>Latest</span><h3>Inbound contacts</h3></div></div>
      <ul className={styles.recent}>{summary.recent.map(item=><li key={item.id}><button type="button" onClick={()=>onOpenLead(item.id)}>
        <span className={styles.who}><b>{item.name}</b><small>{item.route} · {ago(item.at)}</small></span>
        <span className={item.minutes===null?styles.waiting:styles.replied}>{item.minutes===null?(item.outcome&&item.outcome!=="Not contacted"?item.outcome:"Not answered yet"):`Replied in ${minutes(item.minutes)}`}</span>
        <span className={styles.stage}>{item.outcome==="Sold / Won"?"Won":item.stage}</span>
      </button></li>)}</ul>
    </section>}
  </section>;
}
