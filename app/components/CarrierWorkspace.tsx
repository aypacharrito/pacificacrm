'use client';

import {useCallback, useEffect, useRef, useState} from 'react';
import {nativeCarrierId,carrierPortals as builtInCarriers, type CarrierPortal, type QuoteLine} from '../lib/carrier-portals';
import Icon from './Icon';
import {avoidBox} from '../lib/native-view-bounds';
import AutoQuoteWorksheet from './AutoQuoteWorksheet';
import type {AutoWorksheet, WorksheetContact, WorksheetFields} from '../lib/auto-worksheet';
import {worksheetFields} from '../lib/auto-worksheet';
import {assumedKeys,assumedLine,confirmedFields} from '../lib/quote-defaults';
import {localQuoteMappings} from '../lib/quote-field-lookup';
import {automaticFields} from '../lib/quote-automatic';
import {CARRIER_QUOTE_RESULT, limitsLine, missingForQuote, type CarrierQuoteResult} from '../lib/cove-carrier-quote';
import styles from './CarrierWorkspace.module.css';

type UnknownBox = {selector:string; label:string; kind:string; options:string[]};
type CoveQuote = {mode:''|'teach'|'fill'|'auto'; auto?:boolean; steps:number; lessons:number; filled:number; unknown:UnknownBox[];
  premiums:{label:string; amount:number}[]; message:string; canTeach:boolean;
  /** The run can't go on without the owner (desktop 2026-12-22). */ stopped?:boolean;
  /** Map a quote (desktop 2026-12-10): Cove walks an existing quote and records every page, box and button. */
  mapping?:boolean; walking?:boolean; mapped?:{pages:number; fields:number; sites:string[]; runs:number; updated:string; tasks?:Record<string,number>}};
type TabState = {id:string; host:string; error:string; loading:boolean; back:boolean;
  /** Which website of the carrier's flow is showing ("Apex", "Alta"). */ hop?:string;
  /** The carrier is sending the tab to a website that isn't on its flow yet. */ ask?:{host:string; site:string; name:string}|null;
  saved?:string; canSave?:boolean; notice?:string; quote?:CoveQuote|null};
type QuoteAction = 'auto'|'learn'|'fill'|'stop';
type TabAction = 'back'|'reload'|'forget'|'close'|'remove-login'|'allow-site'|'deny-site';
type Box = {x:number; y:number; width:number; height:number};
type Bridge = {
  directNatGen?:boolean;
  select:(id:string, member:string, portal?:{url:string; name:string; configured?:boolean})=>Promise<TabState>;
  signIn?:unknown;
  warm?:(items:{id:string; portal:{url:string; name:string}}[], member:string)=>Promise<string[]>;
  bounds:(id:string, value:{visible:boolean; bounds?:Box; dark?:boolean})=>Promise<void>;
  action:(id:string, name:TabAction)=>Promise<TabState>;
  onState:(callback:(state:TabState)=>void)=>()=>void;
  quote?:(id:string, name:QuoteAction, value?:unknown)=>Promise<TabState>;
};

function desktop() {
  return typeof window === 'undefined' ? undefined :
    (window as Window & {pacificaDesktop?:{carrierTabs?:Bridge}}).pacificaDesktop?.carrierTabs;
}
/** quote: Cove saved this quote from a conversation and wants it run in the carrier's tab (2026-12-18). */
export type CarrierRequest = {id:string; serial:number; leadId?:number; sourceId?:number; sourceVehicle?:string; quote?:{worksheet:AutoWorksheet}};
/** How long Cove waits for the carrier to show a premium before it reports where the quote stopped. */
const RUN_LIMIT_MS = 4 * 60 * 1000;
/** A run that stopped for the owner gets a moment to be helped along before Cove reports it. */
const STOPPED_MS = 45 * 1000;
type Run = {carrier:string; serial:number; fields:WorksheetFields; started:boolean; done:boolean};

export default function CarrierWorkspace({scope,request,visible,contacts=[],carriers:carrierPortals=builtInCarriers,dark=true,line}:{line?:QuoteLine;dark?:boolean;scope:string;request:CarrierRequest|null;visible:boolean;contacts?:WorksheetContact[];carriers?:CarrierPortal[]}) {
  const [seen,setSeen]=useState({life:line==='life',auto:line!=='life'});
  if(line==='life'&&!seen.life)setSeen({...seen,life:true});
  if(line!=='life'&&!seen.auto)setSeen({...seen,auto:true});
  const bridge = desktop();
  const [tabs,setTabs] = useState<string[]>([]);
  const [active,setActive] = useState('');
  const selectedId=nativeCarrierId(active,bridge?.directNatGen);
  const [previousLine,setPreviousLine]=useState(line);
  if(previousLine!==line){setPreviousLine(line);setActive('');}
  const [nativeState,setNativeState] = useState<TabState|null>(null);
  const [error,setError] = useState('');
  const [handledRequest,setHandledRequest] = useState<CarrierRequest|null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const draft = useRef<WorksheetFields|null>(null);
  const [draftKey,setDraftKey] = useState('');
  const onDraft = useCallback((fields:WorksheetFields)=>{draft.current=fields;setDraftKey(JSON.stringify(fields));},[]);
  const asked = useRef('');
  const carrier = carrierPortals.find(item=>item.id === active);
  function open(id:string) {
    if (id === 'quoter' || id === 'filings') {setActive('');return;}
    if (!carrierPortals.some(item=>item.id === id)) return;
    setTabs(items=>items.includes(id) ? items : [...items,id]);
    setError(''); setActive(id);
  }
  const [run,setRun] = useState<Run|null>(null);
  if (request !== handledRequest) {
    setHandledRequest(request);
    if(request?.quote&&carrierPortals.some(item=>item.id===request.id)){
      setRun({carrier:request.id,serial:request.serial,fields:request.quote.worksheet.fields,started:false,done:false});
    }
    if(request) open(request.id);
  }
  useEffect(()=>bridge?.onState(setNativeState),[bridge]);
  // Carriers with a saved sign-in start loading (and signing in) hidden as soon as the Quoter is mounted,
  // so clicking one opens an already signed-in portal.
  const warmKey=carrierPortals.map(item=>item.id+' '+item.url).join('|');
  useEffect(()=>{
    // Runs while the Quoter is mounted but hidden too (the workspace mounts it in the background at launch).
    if(!bridge?.warm||!scope)return;
    void bridge.warm(carrierPortals.filter(item=>!item.manualOpen).map(item=>({id:nativeCarrierId(item.id,bridge.directNatGen),portal:{url:item.url,name:item.name,configured:item.changed}})),scope).catch(()=>{});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[bridge,scope,warmKey]);
  useEffect(()=>{
    if (!bridge || !carrier || !visible) return;
    let cancelled=false, ready=false, timer=0;
    const sync=()=>{
      cancelAnimationFrame(timer);
      timer=requestAnimationFrame(()=>{
        if (cancelled || !ready) return;
        const box=frame.current?.getBoundingClientRect();
        const overlapped=Array.from(document.querySelectorAll('[role="dialog"][aria-modal="true"],dialog[open],.drawer-backdrop,.mobile-menu-overlay,.new-lead-backdrop,.incoming-call-backdrop,.post-call-modal')).some(el=>el.getClientRects().length>0 && !el.closest('[hidden],[inert]'));
        // Only show the part of the native view that is inside the scrolling workspace.
        const parent=frame.current?.closest('.workspace')?.getBoundingClientRect();
        const topbar=frame.current?.closest('.workspace')?.querySelector('.topbar')?.getBoundingClientRect();
        const top=box ? Math.max(0,box.top,parent?.top??0,topbar?.bottom??0) : 0;
        const bottom=box ? Math.min(window.innerHeight,box.bottom,parent?.bottom??Infinity) : 0;
        // The open, floating Cove window stays on top: the site takes the space beside it.
        const cove=document.querySelector<HTMLElement>('#pacifica-assistant[data-floating="true"]:not([hidden])');
        const coveBox=cove?.getBoundingClientRect();
        const shown=box ? avoidBox({x:box.x,y:top,width:box.width,height:Math.max(0,bottom-top)},coveBox&&coveBox.width?{x:coveBox.x-8,y:coveBox.y-8,width:coveBox.width+16,height:coveBox.height+16}:null) : undefined;
        void bridge.bounds(selectedId,{visible:Boolean(shown&&!overlapped&&!document.hidden&&shown.width>20&&shown.height>20),bounds:shown,dark}).catch(()=>{});
      });
    };
    // Older Windows apps ignore the address and open the built-in one (see the notice below).
    void bridge.select(selectedId,scope,{url:carrier.url,name:carrier.name,configured:carrier.changed}).then(state=>{if(!cancelled){ready=true;setNativeState(state);sync();}})
      .catch(()=>{if(!cancelled)setError('The carrier tab could not open. Continue in your browser.');});
    const size=new ResizeObserver(sync);
    if(frame.current)size.observe(frame.current);
    const overlays=new MutationObserver(sync);
    overlays.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','inert','open','aria-modal']});
    // Moving, resizing or minimizing Cove changes its style, not the attributes above.
    const coveWindow=document.getElementById('pacifica-assistant');
    if(coveWindow){overlays.observe(coveWindow,{attributes:true,attributeFilter:['style','data-minimized','data-floating']});size.observe(coveWindow);}
    window.addEventListener('resize',sync);window.addEventListener('scroll',sync,true);
    document.addEventListener('visibilitychange',sync);
    return ()=>{cancelled=true;cancelAnimationFrame(timer);size.disconnect();overlays.disconnect();
      window.removeEventListener('resize',sync);window.removeEventListener('scroll',sync,true);document.removeEventListener('visibilitychange',sync);
      void bridge.bounds(selectedId,{visible:false}).catch(()=>{});};
  },[active,selectedId,bridge,scope,visible,carrier,dark]);
  const outdated=Boolean(bridge&&!bridge.signIn&&(carrier?.changed||carrier?.custom));
  const owned=useRef(tabs);
  useEffect(()=>{owned.current=tabs;},[tabs]);
  useEffect(()=>()=>{for(const id of owned.current)void bridge?.action(nativeCarrierId(id,bridge.directNatGen),'close').catch(()=>{});},[bridge]);
  function closeTab(id:string,forget=false) {
    const next=tabs.filter(value=>value!==id);
    setTabs(next);
    if(active===id)setActive(next.at(-1)||'');
    void bridge?.action(nativeCarrierId(id,bridge.directNatGen),forget?'forget':'close').catch(()=>setError('Could not finish closing the carrier session.'));
  }
  const state=nativeState?.id===selectedId ? nativeState : null;
  function loginAction(name:TabAction) {
    void bridge?.action(selectedId,name).then(setNativeState).catch(()=>setError('Could not update the saved sign-in.'));
  }
  // No Cove buttons (2026-12-13): the carrier tab is told which client's quote is open and Cove learns, fills the boxes
  // it knows and maps each page by itself. The details go to the desktop app's memory only (see quote-lessons.mjs).
  useEffect(()=>{
    if(!bridge?.quote||!active)return;
    const timer=setTimeout(()=>{void bridge.quote?.(selectedId,'auto',{client:draft.current&&confirmedFields(draft.current)}).then(next=>{if(next)setNativeState(next);}).catch(()=>{/* older Windows app: no background Cove */});},400);
    return ()=>clearTimeout(timer);
  },[bridge,active,selectedId,draftKey]);
  useEffect(()=>()=>{
    if(selectedId)void bridge?.quote?.(selectedId,'stop').catch(()=>{});
  },[bridge,selectedId]);
  const cove=state?.quote;
  // Cove's quote run: once the carrier's page has loaded, fill and continue (safe Next/Continue/Get quote only, see
  // quote-lessons.mjs), then tell Cove's chat what the portal showed or where it stopped.
  const reported=useRef<Run|null>(null);
  const report=useCallback((result:Omit<CarrierQuoteResult,'carrier'|'carrierName'|'client'>)=>{
    if(!run||run.done||reported.current===run)return;
    reported.current=run;
    const name=carrierPortals.find(item=>item.id===run.carrier)?.name||run.carrier;
    setRun({...run,done:true});
    const detail={...result,carrier:run.carrier,carrierName:name,client:run.fields.name,limits:limitsLine(run.fields)};
    setError(result.ok?'Review the displayed premium and limits on the carrier page.':result.message);
    window.dispatchEvent(new CustomEvent<CarrierQuoteResult>(CARRIER_QUOTE_RESULT,{detail}));
  },[carrierPortals,run]);
  function stopRun(){
    if(!run||run.done)return;
    reported.current=run;
    setRun({...run,done:true});
    void bridge?.quote?.(nativeCarrierId(run.carrier,bridge?.directNatGen),'stop').then(setNativeState).catch(()=>setError('Check that the carrier stopped.'));
    window.dispatchEvent(new CustomEvent('pacifica:carrier-quote-stop'));
  }
  function runWorksheet(){
    if(!draft.current||!active)return;
    // The office's starting values aren't the client's answers until someone says so.
    if(assumedKeys(draft.current).length){setError('Check these with the client in the Quote tab, then choose Confirmed with client: '+assumedLine(draft.current)+'.');return;}
    const fields=automaticFields(draft.current),missing=missingForQuote(fields);
    if(missing.length){setError('Complete the worksheet first. Missing '+missing.join(', ')+'.');return;}
    setError('');
    try {setRun({carrier:active,serial:Date.now(),fields:worksheetFields(fields),started:false,done:false});}
    catch(e){setError(e instanceof Error?e.message:'Check the worksheet before trying again.');}
  }
  const ready=Boolean(run&&!run.started&&!run.done&&active===run.carrier&&state&&!state.loading&&!state.error&&state.host);
  useEffect(()=>{
    if(!ready||!run)return;
    // Give the portal a moment after load (a saved sign-in may still be submitting).
    const timer=setTimeout(()=>{
      if(!bridge?.quote){report({ok:false,premiums:[],message:'Update Pacifica for Windows to let Cove fill carrier quotes.'});return;}
      setRun(current=>current&&{...current,started:true});
      void bridge.quote?.(selectedId,'fill',{client:run.fields,auto:true,fresh:true}).then(next=>{if(next)setNativeState(next);})
        .catch(e=>report({ok:false,premiums:[],message:e instanceof Error?e.message:'Cove could not start the quote.'}));
    },2500);
    return ()=>clearTimeout(timer);
  },[ready,run,bridge,selectedId,report]);
  const latest=useRef(cove);
  useEffect(()=>{latest.current=cove;},[cove]);
  useEffect(()=>{
    if(!run||run.done)return;
    if(run.carrier!==active){
      void bridge?.quote?.(nativeCarrierId(run.carrier,bridge?.directNatGen),'stop').catch(()=>{});
      window.dispatchEvent(new CustomEvent('pacifica:carrier-quote-stop'));
      const timer=setTimeout(()=>setRun(prev=>prev===run?null:prev),0);
      return ()=>clearTimeout(timer);
    }
    if(!run.started)return;
    // A premium is reported once the portal has shown it for a moment (pages often redraw the total while rating).
    const found=cove?.mode==='fill'&&cove.premiums.length?{ok:true,premiums:cove.premiums,message:cove.message}:null;
    const timer=setTimeout(()=>{void bridge?.quote?.(selectedId,'stop').catch(()=>{});report(found||{ok:false,premiums:[],message:latest.current?.message||'The portal didn’t show a premium.'});},found?1500:cove?.stopped?STOPPED_MS:RUN_LIMIT_MS);
    return ()=>clearTimeout(timer);
  },[run,cove,report,active,selectedId,bridge]);
  // Boxes Cove hasn't seen: labels it recognizes are matched here. During a quote run the rest go to the field mapper
  // once per set (box labels and options only, never the client's details).
  useEffect(()=>{
    const boxes=cove?.mode==='fill'||cove?.mode==='auto'?cove.unknown:[];
    const key=active+':'+JSON.stringify(boxes.map(b=>[b.selector,b.label,b.kind]));
    if(!boxes.length){asked.current='';return;}
    if(!bridge?.quote||asked.current===key)return;
    asked.current=key;
    const filling=cove?.mode==='fill';
    const known=localQuoteMappings(boxes);
    const rest=boxes.filter(box=>!known.some(item=>item.selector===box.selector));
    if(!known.length&&!filling)return;
    // The tab's state updates while the answer is on its way; only a different set of boxes makes it stale.
    const current=()=>asked.current===key;
    const lookup=filling&&rest.length?fetch('/api/ai/quote-fields',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({carrier:active,fields:rest})})
      .then(r=>r.json()).then((result:{answers?:unknown[]})=>Array.isArray(result.answers)?result.answers:[]).catch(()=>[]):Promise.resolve([] as unknown[]);
    // A run waits for this answer before it presses Next, so an empty answer is passed on too.
    void lookup.then(found=>!current()?null:bridge.quote!(selectedId,'learn',{mappings:[...known,...found]}))
      .then(next=>{if(next)setNativeState(next);})
      .catch(()=>{if(current())setError('The page changed. Check the open carrier before continuing.');});
  },[cove,active,selectedId,bridge]);
  // Only what the owner should look at: boxes Cove just filled, or the premium the portal shows.
  const coveNote=cove?.mode==='auto'||cove?.mode==='fill' ? (cove.premiums.length ? `${carrier?.name} shows $${cove.premiums[0].amount.toLocaleString()} · ${cove.premiums[0].label}` : cove.message) : '';
  return <section className={styles.workspace} aria-label="Quoter" data-portal={bridge&&carrier?'open':undefined}>
    <header className={styles.header}><h1>Quoter</h1></header>
    {tabs.length>0&&<nav className={styles.tabs} aria-label="Quoter tabs">
      <button type="button" aria-current={!active?'page':undefined} onClick={()=>setActive('')}>Quote</button>
      {tabs.map(id=><span key={id} className={styles.tab} data-active={active===id}><button type="button" aria-current={active===id?'page':undefined} onClick={()=>open(id)}>{carrierPortals.find(item=>item.id===id)?.name}</button>
        <button type="button" aria-label={'Close '+carrierPortals.find(item=>item.id===id)?.name+' tab'} onClick={()=>closeTab(id)}><Icon name="close"/></button></span>)}
    </nav>}
    {seen.life&&<div hidden={Boolean(active)||line!=='life'}><AutoQuoteWorksheet line="life" carriers={carrierPortals} contacts={contacts} requestedContact={line==='life'&&request?.id==='quoter'&&request.leadId!=null?{id:request.leadId,serial:request.serial}:undefined} onCarrier={open} onDraft={line==='life'?onDraft:undefined}/></div>}
    {seen.auto&&<div hidden={Boolean(active)||line==='life'}><AutoQuoteWorksheet line={line===undefined?undefined:'home-auto'} carriers={carrierPortals} contacts={contacts} requestedContact={line!=='life'&&request?.id==='quoter'&&request.leadId!=null?{id:request.leadId,serial:request.serial}:undefined} requestedSource={line!=='life'&&request?.id==='quoter'&&request.sourceId!=null?{id:request.sourceId,serial:request.serial,vehicle:request.sourceVehicle}:undefined} requestedQuote={line!=='life'&&request?.quote?{worksheet:request.quote.worksheet,serial:request.serial}:undefined} onCarrier={open} onDraft={line!=='life'?onDraft:undefined}/></div>}
    {carrier&&<section className={styles.portal} aria-label={carrier.name+' portal'}>
      {bridge ? <>
        {/* One slim bar (Dec 14): the carrier's site starts right under it and takes the rest of the window. */}
        <div className={styles.tools}>
          <button type="button" disabled={!state?.back} onClick={()=>void bridge.action(selectedId,'back').catch(()=>setError('Back is unavailable.'))}>Back</button>
          <button type="button" onClick={()=>void bridge.action(selectedId,'reload').catch(()=>setError('Reload is unavailable.'))}>Reload</button>
          <span className={styles.where}><h2>{carrier.name}{state?.hop&&state.hop!==carrier.name?<small> · {state.hop}</small>:null}</h2><span>{state?.host||new URL(carrier.url).hostname}</span></span>
          {bridge.quote&&line!=='life'&&(run&&!run.done?<button type="button" onClick={stopRun}>Stop quote</button>:
            <button type="button" disabled={!state?.host||state.loading} onClick={runWorksheet}>Run worksheet</button>)}
          {coveNote&&<span className={styles.coveNote} role="status">{coveNote}</span>}
          <span className={styles.signIn}>
            {state?.saved&&<><span className={styles.saved}>Saved login · {state.saved}</span>
              <button type="button" className={styles.quiet} onClick={()=>loginAction('remove-login')}>Remove saved password</button></>}
            <button type="button" className={styles.quiet} onClick={()=>closeTab(active,true)}>Forget sign-in</button>
            <a href={carrier.url} target="_blank" rel="noopener noreferrer">Open in browser <Icon name="external" size={14} inline/></a>
          </span></div>
        {state?.ask&&<div className={styles.cove} role="alert" aria-label="New website">
          <span>{carrier.name} is sending you to <b>{state.ask.host}</b>. Allow it and Pacifica follows {carrier.name} there from now on.</span>
          <button type="button" onClick={()=>loginAction('allow-site')}>Allow for {carrier.name}</button>
          <button type="button" onClick={()=>loginAction('deny-site')}>Not now</button></div>}
        {outdated&&<p role="status">Update Pacifica for Windows (Settings → Updates) to open {carrier.name} at its new address here. Until then use Open in browser.</p>}
        {(state?.error||error||state?.loading||state?.notice)&&<p role="status">{state?.error||error||(state?.loading?'Loading carrier portal…':state?.notice)}</p>}
        <div className={styles.viewport} ref={frame}/>
      </> : <><header><div><h2>{carrier.name}</h2><span>{new URL(carrier.url).hostname}</span></div><a href={carrier.url} target="_blank" rel="noopener noreferrer">Open in browser <Icon name="external" size={14} inline/></a></header>
      <div className={styles.handoff}><Icon name="shield"/><h3>Continue to {carrier.service}</h3><p>Sign in on the carrier’s website and enter any phone code there. The updated Windows app opens this website inside Pacifica.</p>
        <a className={styles.primary} target="_blank" rel="noopener noreferrer" href={carrier.url}>Open {carrier.name} <Icon name="external" size={14} inline/></a><a href="/desktop">Get the Windows app</a></div></>}
    </section>}
  </section>;
}
