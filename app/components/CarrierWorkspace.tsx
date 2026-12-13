'use client';

import {useCallback, useEffect, useRef, useState} from 'react';
import {carrierPortals as builtInCarriers, type CarrierPortal, type QuoteLine} from '../lib/carrier-portals';
import Icon from './Icon';
import {avoidBox} from '../lib/native-view-bounds';
import AutoQuoteWorksheet from './AutoQuoteWorksheet';
import type {WorksheetContact, WorksheetFields} from '../lib/auto-worksheet';
import styles from './CarrierWorkspace.module.css';

type UnknownBox = {selector:string; label:string; kind:string; options:string[]};
type CoveQuote = {mode:''|'teach'|'fill'; steps:number; lessons:number; filled:number; unknown:UnknownBox[];
  premiums:{label:string; amount:number}[]; message:string; canTeach:boolean;
  /** Map a quote (desktop 2026-12-10): Cove walks an existing quote and records every page, box and button. */
  mapping?:boolean; walking?:boolean; mapped?:{pages:number; fields:number; sites:string[]; runs:number; updated:string; tasks?:Record<string,number>}};
type TabState = {id:string; host:string; error:string; loading:boolean; back:boolean;
  /** Which website of the carrier's flow is showing ("Apex", "Alta"). */ hop?:string;
  /** The carrier is sending the tab to a website that isn't on its flow yet. */ ask?:{host:string; site:string; name:string}|null;
  saved?:string; canSave?:boolean; notice?:string; quote?:CoveQuote|null};
type QuoteAction = 'teach'|'fill'|'stop'|'learn'|'forget-lessons'|'map'|'map-stop'|'export-map';
type TabAction = 'back'|'reload'|'forget'|'close'|'remove-login'|'allow-site'|'deny-site';
type Box = {x:number; y:number; width:number; height:number};
type Bridge = {
  select:(id:string, member:string, portal?:{url:string; name:string})=>Promise<TabState>;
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
const serviceNames:Record<string,string>={upload:'uploads',proof:'proof of insurance',underwriting:'underwriting',documents:'documents',billing:'billing',changes:'policy changes',claims:'claims',search:'search',quotes:'quotes'};
export type CarrierRequest = {id:string; serial:number; leadId?:number};

export default function CarrierWorkspace({scope,request,visible,contacts=[],carriers:carrierPortals=builtInCarriers,dark=true,line}:{line?:QuoteLine;dark?:boolean;scope:string;request:CarrierRequest|null;visible:boolean;contacts?:WorksheetContact[];carriers?:CarrierPortal[]}) {
  const [seen,setSeen]=useState({life:line==='life',auto:line!=='life'});
  if(line==='life'&&!seen.life)setSeen({...seen,life:true});
  if(line!=='life'&&!seen.auto)setSeen({...seen,auto:true});
  const bridge = desktop();
  const [tabs,setTabs] = useState<string[]>([]);
  const [active,setActive] = useState('');
  const [previousLine,setPreviousLine]=useState(line);
  if(previousLine!==line){setPreviousLine(line);setActive('');}
  const [nativeState,setNativeState] = useState<TabState|null>(null);
  const [error,setError] = useState('');
  const [handledRequest,setHandledRequest] = useState<CarrierRequest|null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const draft = useRef<WorksheetFields|null>(null);
  const [client,setClient] = useState('');
  const onDraft = useCallback((fields:WorksheetFields)=>{draft.current=fields;setClient(fields.name);},[]);
  const asked = useRef('');
  const carrier = carrierPortals.find(item=>item.id === active);
  function open(id:string) {
    if (id === 'quoter' || id === 'filings') {setActive('');return;}
    if (!carrierPortals.some(item=>item.id === id)) return;
    setTabs(items=>items.includes(id) ? items : [...items,id]);
    setError(''); setActive(id);
  }
  if (request !== handledRequest) {
    setHandledRequest(request);
    if(request) open(request.id);
  }
  useEffect(()=>bridge?.onState(setNativeState),[bridge]);
  // Carriers with a saved sign-in start loading (and signing in) hidden as soon as the Quoter is mounted,
  // so clicking one opens an already signed-in portal.
  const warmKey=carrierPortals.map(item=>item.id+' '+item.url).join('|');
  useEffect(()=>{
    // Runs while the Quoter is mounted but hidden too (the workspace mounts it in the background at launch).
    if(!bridge?.warm||!scope)return;
    void bridge.warm(carrierPortals.map(item=>({id:item.id,portal:{url:item.url,name:item.name}})),scope).catch(()=>{});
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
        void bridge.bounds(active,{visible:Boolean(shown&&!overlapped&&!document.hidden&&shown.width>20&&shown.height>20),bounds:shown,dark}).catch(()=>{});
      });
    };
    // Older Windows apps ignore the address and open the built-in one (see the notice below).
    void bridge.select(active,scope,{url:carrier.url,name:carrier.name}).then(state=>{if(!cancelled){ready=true;setNativeState(state);sync();}})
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
      void bridge.bounds(active,{visible:false}).catch(()=>{});};
  },[active,bridge,scope,visible,carrier,dark]);
  const outdated=Boolean(bridge&&!bridge.signIn&&(carrier?.changed||carrier?.custom));
  const owned=useRef(tabs);
  useEffect(()=>{owned.current=tabs;},[tabs]);
  useEffect(()=>()=>{for(const id of owned.current)void bridge?.action(id,'close').catch(()=>{});},[bridge]);
  function closeTab(id:string,forget=false) {
    const next=tabs.filter(value=>value!==id);
    setTabs(next);
    if(active===id)setActive(next.at(-1)||'');
    void bridge?.action(id,forget?'forget':'close').catch(()=>setError('Could not finish closing the carrier session.'));
  }
  const state=nativeState?.id===active ? nativeState : null;
  function loginAction(name:TabAction) {
    void bridge?.action(active,name).then(setNativeState).catch(()=>setError('Could not update the saved sign-in.'));
  }
  // Teach Cove / fill with Cove. The open quote's details go to the desktop app for this run only.
  function coveAction(name:QuoteAction, extra:Record<string,unknown>={}) {
    if(!bridge?.quote)return;
    setError('');
    void bridge.quote(active,name,{client:draft.current,...extra}).then(setNativeState)
      .catch(e=>setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/,'') : 'Cove could not do that.'));
  }
  const cove=state?.quote;
  // Boxes Cove hasn't seen: ask OpenAI once per set (labels only), then fill and remember them.
  useEffect(()=>{
    const boxes=cove?.mode==='fill'?cove.unknown:[];
    const key=active+':'+boxes.map(b=>b.selector).join('|');
    if(!boxes.length||!bridge?.quote||asked.current===key)return;
    asked.current=key;
    void fetch('/api/ai/quote-fields',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({carrier:active,fields:boxes})})
      .then(r=>r.json()).then((result:{answers?:unknown[]})=>{
        if(Array.isArray(result.answers)&&result.answers.length)return bridge.quote?.(active,'learn',{client:draft.current,mappings:result.answers}).then(next=>{if(next)setNativeState(next);});
      }).catch(()=>{});
  },[cove,active,bridge]);
  return <section className={styles.workspace} aria-label="Quoter">
    <header className={styles.header}><h1>Quoter</h1></header>
    {tabs.length>0&&<nav className={styles.tabs} aria-label="Quoter tabs">
      <button type="button" aria-current={!active?'page':undefined} onClick={()=>setActive('')}>Quote</button>
      {tabs.map(id=><span key={id} className={styles.tab} data-active={active===id}><button type="button" aria-current={active===id?'page':undefined} onClick={()=>open(id)}>{carrierPortals.find(item=>item.id===id)?.name}</button>
        <button type="button" aria-label={'Close '+carrierPortals.find(item=>item.id===id)?.name+' tab'} onClick={()=>closeTab(id)}><Icon name="close"/></button></span>)}
    </nav>}
    {seen.life&&<div hidden={Boolean(active)||line!=='life'}><AutoQuoteWorksheet line="life" carriers={carrierPortals} contacts={contacts} requestedContact={line==='life'&&request?.id==='quoter'&&request.leadId!=null?{id:request.leadId,serial:request.serial}:undefined} onCarrier={open} onDraft={line==='life'?onDraft:undefined}/></div>}
    {seen.auto&&<div hidden={Boolean(active)||line==='life'}><AutoQuoteWorksheet line={line===undefined?undefined:'home-auto'} carriers={carrierPortals} contacts={contacts} requestedContact={line!=='life'&&request?.id==='quoter'&&request.leadId!=null?{id:request.leadId,serial:request.serial}:undefined} onCarrier={open} onDraft={line!=='life'?onDraft:undefined}/></div>}
    {carrier&&<section className={styles.portal} aria-label={carrier.name+' portal'}>
      <header><div><h2>{carrier.name}{state?.hop&&state.hop!==carrier.name?<small> · {state.hop}</small>:null}</h2><span>{state?.host||new URL(carrier.url).hostname}</span></div><a href={carrier.url} target="_blank" rel="noopener noreferrer">Open in browser ↗</a></header>
      {bridge ? <>
        <div className={styles.tools}><button type="button" disabled={!state?.back} onClick={()=>void bridge.action(active,'back').catch(()=>setError('Back is unavailable.'))}>Back</button>
          <button type="button" onClick={()=>void bridge.action(active,'reload').catch(()=>setError('Reload is unavailable.'))}>Reload</button>
          <button type="button" onClick={()=>closeTab(active,true)}>Forget sign-in</button>
          {state?.saved&&<><span className={styles.saved}>Saved sign-in · {state.saved}</span>
            <button type="button" onClick={()=>loginAction('remove-login')}>Remove saved password</button></>}</div>
        {state?.ask&&<div className={styles.cove} role="alert" aria-label="New website">
          <span>{carrier.name} is sending you to <b>{state.ask.host}</b>. Allow it and Pacifica follows {carrier.name} there from now on.</span>
          <button type="button" onClick={()=>loginAction('allow-site')}>Allow for {carrier.name}</button>
          <button type="button" onClick={()=>loginAction('deny-site')}>Not now</button></div>}
        {cove&&bridge.quote&&<div className={styles.cove} aria-label="Cove quoting">
          {cove.mapping ? <><span className={styles.recording}>{cove.message||'Cove is mapping this quote…'}</span>
            <button type="button" onClick={()=>coveAction('map-stop')}>Stop mapping</button></>
          : cove.mode==='teach' ? <><span className={styles.recording}>Cove is learning · {cove.steps} step{cove.steps===1?'':'s'}</span>
            <button type="button" onClick={()=>coveAction('stop')}>Stop and save lesson</button></>
          : cove.mode==='fill' ? <><span>{cove.message}</span><button type="button" onClick={()=>coveAction('stop')}>Stop</button></>
          : <><span>{cove.lessons ? `Cove learned from ${cove.lessons} ${carrier.name} quote${cove.lessons===1?'':'s'}` : `Teach Cove how you quote in ${carrier.name}`}{client?` · for ${client}`:''}</span>
            <button type="button" disabled={!cove.canTeach||!client} title={client?'Cove watches this quote and learns the steps':'Open the client’s quote in the Quote tab first'} onClick={()=>coveAction('teach')}>Teach Cove</button>
            {cove.lessons>0&&<><button type="button" disabled={!client} onClick={()=>coveAction('fill',{auto:false})}>Fill this page</button>
              <button type="button" disabled={!client} onClick={()=>coveAction('fill',{auto:true})}>Fill and continue</button>
              <button type="button" onClick={()=>coveAction('forget-lessons')}>Forget lessons</button></>}
            <button type="button" disabled={!cove.canTeach} title="Open a quote that's already done in the portal. Cove walks every page through the step links and Next (never bind, pay, sign or submit) and records every box, button and the page layout, so nothing is missed." onClick={()=>coveAction('map',{walk:true})}>Map a quote</button>
            <button type="button" disabled={!cove.canTeach} title="Cove opens every menu, tab and link of this carrier's website and records each page: boxes, upload spots, documents, underwriting and billing pages, and how to get to each. It only opens pages; it never saves, sends, uploads, binds, pays, signs or submits." onClick={()=>coveAction('map',{mode:'site'})}>Map the whole site</button>
            {cove.mapped&&cove.mapped.pages>0&&<><span>Map · {cove.mapped.pages} page{cove.mapped.pages===1?'':'s'} · {cove.mapped.fields} boxes{cove.mapped.sites.length?' · '+cove.mapped.sites.join(' → '):''}{cove.mapped.tasks&&Object.keys(cove.mapped.tasks).length?' · found: '+Object.entries(cove.mapped.tasks).map(([task,n])=>serviceNames[task]?`${serviceNames[task]} (${n})`:'').filter(Boolean).join(', '):''}</span>
              <button type="button" onClick={()=>coveAction('map',{walk:false})}>Add this page</button>
              <button type="button" onClick={()=>coveAction('export-map')}>Save map file</button></>}</>}
          {cove.premiums.length>0&&<b className={styles.premium}>${cove.premiums[0].amount.toLocaleString()} · {cove.premiums[0].label}</b>}
          {cove.mode==='teach'&&<small>Quote as usual. Cove saves which box gets which client detail and your coverage choices, never the typed values. Passwords, SSNs, bank and card numbers are never recorded.</small>}
        </div>}
        {outdated&&<p role="status">Update Pacifica for Windows (Settings → Updates) to open {carrier.name} at its new address here. Until then use Open in browser.</p>}
        {(state?.error||error||state?.loading||state?.notice)&&<p role="status">{state?.error||error||(state?.loading?'Loading carrier portal…':state?.notice)}</p>}
        <div className={styles.viewport} ref={frame}/>
      </> : <div className={styles.handoff}><Icon name="shield"/><h3>Continue to {carrier.service}</h3><p>Sign in on the carrier’s website and enter any phone code there. The updated Windows app opens this website inside Pacifica.</p>
        <a className={styles.primary} target="_blank" rel="noopener noreferrer" href={carrier.url}>Open {carrier.name} ↗</a><a href="/desktop">Get the Windows app</a></div>}
    </section>}
  </section>;
}
