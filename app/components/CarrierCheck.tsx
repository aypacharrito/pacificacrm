"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {uiText} from "../lib/ui-text";
import {planCarrierSync,type CarrierWatchBridge,type FoundQuote,type SyncPlan,type SyncRecord} from "../lib/carrier-sync";
import styles from "./CarrierCheck.module.css";

const CARRIER={id:"national-general",name:"National General",url:"https://natgenagency.com/"};
const money=(value:number)=>`$${value.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}`;
const shortDate=(value:string)=>{if(!value)return "";const [year,month,day]=value.split("-").map(Number);return new Intl.DateTimeFormat(uiText.locale??"en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"}).format(new Date(Date.UTC(year,month-1,day)))};
const today=()=>new Date().toLocaleDateString("en-CA");
const read=(key:string)=>{try{return localStorage.getItem(key)||""}catch{return ""}};
const write=(key:string,value:string)=>{try{localStorage.setItem(key,value)}catch{/* This PC keeps no settings; the button still works. */}};

type Result={plan:SyncPlan;quotes:FoundQuote[];quotesRead:boolean;missed:number;checkedAt:string};
export type CarrierCheckProps={leads:SyncRecord[];agentName:string;scope:string;onUpdate:(updates:SyncPlan["updates"])=>void;onAdd:(additions:SyncPlan["additions"],checkedAt:string)=>void};

/** Reads the agent's own policies at the carrier through the Windows app. Nothing exists here in a plain browser. */
export function useCarrierCheck({leads,agentName,scope,onUpdate,onAdd}:CarrierCheckProps){
  const [available,setAvailable]=useState(false);const [running,setRunning]=useState(false);const [error,setError]=useState("");
  const [result,setResult]=useState<Result|null>(null);const [skipped,setSkipped]=useState<string[]>([]);const [daily,setDailyState]=useState(false);
  const busy=useRef(false);const latest=useRef({leads,onUpdate});
  useEffect(()=>{latest.current={leads,onUpdate}});
  const dailyKey=`pacifica:carrier-daily:${scope}`,dayKey=`pacifica:carrier-checked:${scope}`;
  const check=useCallback(async()=>{
    const bridge=(window as Window&{pacificaDesktop?:{carrierTabs?:CarrierWatchBridge}}).pacificaDesktop?.carrierTabs;
    if(!bridge?.watch||busy.current)return;
    busy.current=true;setRunning(true);setError("");setResult(null);setSkipped([]);write(dayKey,today());
    try{
      const known=latest.current.leads.filter(lead=>!lead.deletedAt&&lead.carrierPolicy?.carrier===CARRIER.name&&lead.policyNumber).map(lead=>lead.policyNumber!);
      const answer=await bridge.watch(CARRIER.id,scope,{url:CARRIER.url,name:CARRIER.name},{agent:agentName,known,months:6});
      if(!answer.ok){setError(answer.message);return}
      const plan=planCarrierSync(latest.current.leads,answer.policies,answer.checkedAt);
      if(plan.updates.length)latest.current.onUpdate(plan.updates);
      setResult({plan,quotes:answer.quotes,quotesRead:answer.quotesRead,missed:answer.missed.length,checkedAt:answer.checkedAt});
    }catch(reason){setError(reason instanceof Error?reason.message.replace(/^Error invoking remote method '[^']*': (?:Error: )?/,""):"The carrier check didn’t finish. Try again.")}
    finally{busy.current=false;setRunning(false)}
  },[agentName,scope,dayKey]);
  useEffect(()=>{
    const bridge=(window as Window&{pacificaDesktop?:{carrierTabs?:CarrierWatchBridge}}).pacificaDesktop?.carrierTabs;
    const ready=typeof bridge?.watch==="function"&&Boolean(bridge.watched?.includes(CARRIER.id));const on=read(dailyKey)==="on";
    const timer=setTimeout(()=>{setAvailable(ready);setDailyState(on);if(ready&&on&&read(dayKey)!==today())void check()},0);
    return()=>clearTimeout(timer);
  },[check,dailyKey,dayKey]);
  const setDaily=(on:boolean)=>{write(dailyKey,on?"on":"");setDailyState(on)};
  const add=()=>{
    if(!result)return;
    const chosen=result.plan.additions.filter(item=>!skipped.includes(item.policy.policyNumber));
    onAdd(chosen,result.checkedAt);
    setResult({...result,plan:{...result.plan,additions:result.plan.additions.filter(item=>!chosen.includes(item))}});setSkipped([]);
  };
  const toggle=(policy:string)=>setSkipped(list=>list.includes(policy)?list.filter(item=>item!==policy):[...list,policy]);
  return {available,running,error,result,skipped,daily,check,setDaily,add,toggle,close:()=>{setResult(null);setError("")}};
}

export function CarrierCheckPanel({state}:{state:ReturnType<typeof useCarrierCheck>}){
  const {running,error,result,skipped}=state;
  if(!running&&!error&&!result)return null;
  const additions=result?.plan.additions||[];const chosen=additions.filter(item=>!skipped.includes(item.policy.policyNumber)).length;const updated=result?.plan.updates.length||0;
  return <section className={styles.panel} aria-label="Carrier check" data-carrier-check>
    <header><div><b>National General</b><p role="status">{running?"Reading your policies and quotes. This can take a few minutes.":error||(additions.length?"These policies are under your name but not in Clients yet.":updated?"Your clients are up to date.":"No new policies under your name.")}</p></div>
      {!running&&<button type="button" className="secondary" onClick={state.close}>Close</button>}
      {!running&&chosen>0&&<button type="button" className="primary" onClick={state.add}>{chosen===1?"Add 1 client":`Add ${chosen} clients`}</button>}
    </header>
    {additions.length>0&&<ul>{additions.map(({policy,contact})=><li key={policy.policyNumber}><label><input type="checkbox" checked={!skipped.includes(policy.policyNumber)} onChange={()=>state.toggle(policy.policyNumber)}/>
      <span><b>{policy.name}</b><small>{contact?`Already a contact: ${contact.name}`:"New client"}</small></span>
      <span><b>{policy.product}</b><small>{policy.policyNumber} · {policy.status}</small></span>
      <span><b>{money(policy.premium)}</b><small>{shortDate(policy.effective)} – {shortDate(policy.expires)}</small></span>
      <span><b>{policy.nextDue?money(policy.nextDue):"Nothing due"}</b><small>{policy.nextDue&&policy.nextDueDate?`Due ${shortDate(policy.nextDueDate)}`:""}</small></span></label>
      {policy.notice&&<p>National General asks you to review {policy.notice}</p>}</li>)}</ul>}
    {result&&result.quotes.length>0&&<><h3>Your recent quotes</h3><ul>{result.quotes.map(quote=><li key={quote.quoteNumber}><div><span><b>{quote.name}</b><small>{quote.quoteNumber}</small></span><span><b>{quote.product}</b><small>{shortDate(quote.quoted)}</small></span><span><b>{quote.status}</b></span></div></li>)}</ul></>}
    {result&&(updated>0||result.missed>0||!result.quotesRead)&&<footer>{updated>0&&<span>{updated===1?"1 client updated.":`${updated} clients updated.`}</span>}{result.missed>0&&<span>{result.missed===1?"1 policy couldn’t be read.":`${result.missed} policies couldn’t be read.`}</span>}{!result.quotesRead&&<span>The quote list couldn’t be read this time.</span>}</footer>}
  </section>;
}
