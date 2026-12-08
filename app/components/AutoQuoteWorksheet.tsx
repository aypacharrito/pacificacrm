'use client';
import {useEffect,useMemo,useRef,useState,type FormEvent} from 'react';
import {carrierPortals as builtInCarriers, carriersForLine, type CarrierPortal, type QuoteLine} from '../lib/carrier-portals';
import CarrierLogo from './CarrierLogo';
import LifeHealthReview from './LifeHealthReview';
import LifeComparison from './LifeComparison';
import {coverageChoices,lifeDefaults,type LifeFields,newWorksheet,worksheetFields,worksheetSummary,type AutoWorksheet,type WorksheetContact,type WorksheetFields,type WorksheetSummary} from '../lib/auto-worksheet';
import {contactMatches} from '../lib/contact-sync';
import Icon from './Icon';
import styles from './CarrierWorkspace.module.css';

const endpoint='/api/crm/quote-worksheet';
const covers=[
  ['bodilyInjury','Bodily injury','Per person / per accident'],
  ['propertyDamage','Property damage','Per accident'],
  ['comprehensive','Comprehensive','Deductible'],
  ['collision','Collision','Deductible'],
] as const;
const additionalCovers=[
  ['uninsuredInjury','Uninsured / underinsured bodily injury','Per person / per accident'],
  ['medicalPayments','Medical payments','Per person'],
  ['towing','Towing and labor','Per occurrence'],
] as const;
type CoverageControl=(typeof covers)[number]|(typeof additionalCovers)[number];
type Destination={kind:'new'}|{kind:'contact';contact:WorksheetContact}|{kind:'saved';id:string};
type Props={contacts:WorksheetContact[];requestedContact?:{id:number;serial:number};onCarrier:(id:string)=>void;carriers?:CarrierPortal[];onDraft?:(fields:WorksheetFields)=>void;line?:QuoteLine};
type ScanFields={name:string;zip:string};
const clock=(value:string)=>new Date(value).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});

async function quoteRequest<T,>(url:string,init?:RequestInit):Promise<T>{
  const response=await fetch(url,{credentials:'same-origin',cache:'no-store',...init});
  const result=await response.json();
  if(!response.ok)throw Error(result.error||'Quoter could not complete this request.');
  return result as T;
}

export default function AutoQuoteWorksheet({contacts,requestedContact,onCarrier,carriers:carrierPortals=builtInCarriers,onDraft,line}:Props){
  const isLife=line==='life';
  const readEndpoint=endpoint+'?line='+(isLife?'life':'home-auto');
  const blank=(contact?:WorksheetContact):AutoWorksheet=>{
    const fields=newWorksheet(contact);
    if(isLife){fields.vehicle='';fields.vin='';fields.zip='';fields.life={...lifeDefaults,state:contact?.state?.match(/^[A-Za-z]{2}$/)?.[0]?.toUpperCase()||'',birthDate:contact?.dateOfBirth?.match(/^\d{4}-\d{2}-\d{2}$/)?.[0]||''};}
    return {id:crypto.randomUUID(),revision:0,updatedAt:'',fields};
  };
  const shownCarriers=useMemo(()=>carriersForLine(carrierPortals,line),[carrierPortals,line]);
  const [draft,setDraft]=useState(()=>blank());
  const [rows,setRows]=useState<WorksheetSummary[]>([]);
  const [dirty,setDirty]=useState(false),[busy,setBusy]=useState(false);
  const [error,setError]=useState(''),[listError,setListError]=useState(''),[notice,setNotice]=useState('');
  const [pending,setPending]=useState<Destination|null>(null);
  const [search,setSearch]=useState('');
  const [scan,setScan]=useState<ScanFields|null>(null);
  const running=useRef(false);
  const [handledContact,setHandledContact]=useState<number|null>(null);
  const [reload,setReload]=useState(0);
  const fields=draft.fields;
  // Cove fills carrier portals from the quote that is open here.
  useEffect(()=>{onDraft?.(fields);},[fields,onDraft]);
  useEffect(()=>{
    const controller=new AbortController();
    quoteRequest<{rows:WorksheetSummary[]}>(readEndpoint,{signal:controller.signal}).then(({rows:loaded})=>{
      if(controller.signal.aborted)return;
      setRows(current=>{
        const combined=new Map((Array.isArray(loaded)?loaded:[]).map(row=>[row.id,row]));
        for(const row of current)if(row.revision>(combined.get(row.id)?.revision||0))combined.set(row.id,row);
        return [...combined.values()].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
      });setListError('');
    }).catch(()=>{if(!controller.signal.aborted)setListError('Saved quotes could not load.');});
    return ()=>{controller.abort();};
  },[reload,readEndpoint]);
  function edit<K extends keyof WorksheetFields>(key:K,value:WorksheetFields[K]){
    setDraft(previous=>({...previous,fields:{...previous.fields,[key]:value}}));setDirty(true);setNotice('');setError('');
  }
  function show(next:AutoWorksheet,changed=false){
    setDraft({...next,fields:{...newWorksheet(),...next.fields}});setDirty(changed);setPending(null);setSearch('');setScan(null);setNotice('');setError('');
  }
  async function switchTo(to:Destination){
    if(running.current)return;
    setPending(null);
    if(to.kind==='new'){show(blank());return;}
    if(to.kind==='contact'){show(blank(to.contact),true);return;}
    running.current=true;setBusy(true);setError('');
    try{show(await quoteRequest<AutoWorksheet>(readEndpoint+'&id='+encodeURIComponent(to.id)));}
    catch(e){setError(e instanceof Error?e.message:'Could not open the saved quote.');}
    finally{running.current=false;setBusy(false);}
  }
  function choose(to:Destination){
    if(dirty){setPending(to);return;}
    void switchTo(to);
  }
  if(requestedContact&&requestedContact.serial!==handledContact&&!busy){
    const contact=contacts.find(item=>item.id===requestedContact.id);
    if(contact){
      setHandledContact(requestedContact.serial);
      if(dirty)setPending({kind:'contact',contact});
      else show(blank(contact),true);
    }
  }
  async function save(event:FormEvent){
    event.preventDefault();if(running.current)return;
    running.current=true;setBusy(true);setError('');setNotice('');
    try{
      const clean=worksheetFields(fields);
      const saved=await quoteRequest<AutoWorksheet>(endpoint,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:draft.id,revision:draft.revision,fields:clean})});
      show(saved);setRows(old=>[worksheetSummary(saved),...old.filter(row=>row.id!==saved.id)]);setNotice('Quote draft saved.');
    }catch(e){setError(e instanceof Error?e.message:'Your quote could not save.');}
    finally{running.current=false;setBusy(false);}
  }
  async function scanLicense(file?:File){
    if(!file||running.current)return;
    setScan(null);setError('');setNotice('Reading license on this device…');running.current=true;setBusy(true);
    try{
      if(file.size>20*1024*1024)throw Error('Choose an image under 20 MB or enter the details below.');
      const [{scanDocumentLocally},{documentLeadName}]=await Promise.all([import('../lib/local-document-scanner'),import('../lib/document-lead')]);
      const result=await scanDocumentLocally(file);
      if(!result)throw Error('The license could not be read. Enter the details below.');
      const name=documentLeadName(result.extraction),zip=result.extraction.zip;
      if(!name&&!zip)throw Error('The name and ZIP could not be read. Enter them below.');
      setScan({name,zip});setNotice('');
    }catch(e){setNotice('');setError(e instanceof Error?e.message:'Scan unavailable. Enter the details below.');}
    finally{running.current=false;setBusy(false);}
  }
  function coverageField([key,label,detail]:CoverageControl){
    return <label key={key}>{label}<select aria-label={label} value={fields[key]} onChange={e=>edit(key,e.target.value)}>
      <option value="">{key==='comprehensive'||key==='collision'?'Choose deductible':'Choose limits'}</option>
      {coverageChoices[key].map(option=><option key={option}>{option}</option>)}
    </select><small>{detail}</small></label>;
  }
  const life=fields.life;
  const lifeEdit=(key:keyof LifeFields,value:string)=>edit('life',{...lifeDefaults,...life,[key]:value});
  const lifeSelect=(key:keyof LifeFields,label:string,choices:string[])=><label>{label}<select aria-label={label} value={life?.[key]||''} onChange={e=>lifeEdit(key,e.target.value)}><option value="">Choose an option</option>{choices.map(choice=><option key={choice}>{choice}</option>)}</select></label>;
  const hasQuote=[...covers,...additionalCovers].some(([key])=>Boolean(fields[key]));
  const matches=search.trim()?contacts.filter(c=>contactMatches({name:c.name,phone:c.phone||'',email:c.email||''},search)).slice(0,8):[];
  return <div className={styles.quoteDesk} data-auto-worksheet>
    <div className={styles.quoteSide}>
    <section className={styles.carrierPanel} aria-label="Carrier portals">
      <h2>{isLife?'Life carrier portals':'Carrier portals'}</h2>
      <div className={styles.carrierTiles}>{shownCarriers.map(c=><button key={c.id} type="button" disabled={busy} onClick={()=>onCarrier(c.id)} title={`Open ${c.name} to price these details`}>
        <CarrierLogo id={c.id} name={c.name}/><b>{c.name}</b><small>{c.service}</small></button>)}</div>
    </section>
    <aside className={styles.savedList} aria-label="Saved quotes">
      <header><h2>Quotes</h2><button type="button" disabled={busy} onClick={()=>choose({kind:'new'})} aria-label="New quote" title="New quote"><Icon name="plus"/></button></header>
      <nav>
        {!draft.revision&&<button type="button" aria-pressed="true" disabled={busy}><b>{fields.name||'New quote'}</b><small>{dirty?'Not saved yet':'Draft'}</small></button>}
        {rows.map(row=><button type="button" key={row.id} aria-pressed={draft.revision?draft.id===row.id:false} disabled={busy}
          onClick={()=>choose({kind:'saved',id:row.id})}><b>{row.name||'Untitled quote'}</b><small>{clock(row.updatedAt)}</small></button>)}
        {!rows.length&&<p>Saved quotes appear here.</p>}
      </nav>
    </aside>
    </div>
    <div className={styles.quoteMain}>
    {listError&&<p role="status">{listError} <button type="button" onClick={()=>setReload(n=>n+1)}>Retry</button></p>}
    {pending&&<div className={styles.unsaved} role="group" aria-label="Unsaved quote changes"><b>Discard the current edits?</b><button type="button" onClick={()=>setPending(null)}>Keep editing</button><button type="button" onClick={()=>void switchTo(pending)}>Discard edits</button></div>}
    {/* The summary only appears once there's a quote to summarize (David: no redundant "Not selected" list). */}
    <div className={styles.quoteColumns} data-summary={hasQuote?'shown':'hidden'}><form className={styles.quoteForm} onSubmit={save}>
      <fieldset disabled={busy}><legend>{isLife?'Insured person':'Customer'}</legend>
        <div className={styles.customerActions}><label className={styles.contactFind}><span>Find a CRM contact</span><input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Find a CRM contact"/></label>
          {!isLife&&<label className={styles.scanButton}>Scan license<input type="file" accept="image/*" onChange={e=>{const file=e.target.files?.[0];e.target.value='';void scanLicense(file);}}/></label>}
          {search.trim()&&<ul className={styles.contactResults}>{matches.map(c=><li key={c.id}><button type="button" onClick={()=>{choose({kind:'contact',contact:c});setSearch('');}}><b>{c.name}</b><small>{c.phone||c.email}</small></button></li>)}{!matches.length&&<li>No matching contacts.</li>}</ul>}</div>
        {scan&&<div className={styles.scanReview}><b>Review scan</b><p>{[scan.name,scan.zip].filter(Boolean).join(' · ')}</p><button type="button" onClick={()=>{setDraft(d=>({...d,fields:{...d.fields,name:scan.name||d.fields.name,zip:scan.zip||d.fields.zip}}));setDirty(true);setScan(null);}}>Use scanned details</button><button type="button" onClick={()=>setScan(null)}>Cancel</button></div>}
        <div className={styles.fieldPairs}>
          <label>Full name<input required autoComplete="off" maxLength={180} value={fields.name} onChange={e=>edit('name',e.target.value)} placeholder="Customer name"/></label>
          <label>Phone number<input type="tel" autoComplete="off" maxLength={32} value={fields.phone} onChange={e=>edit('phone',e.target.value)} placeholder="(555) 010-0123"/></label>
          <label>Email<input type="email" maxLength={180} value={fields.email} onChange={e=>edit('email',e.target.value)} placeholder="name@example.com"/></label>
          {!isLife&&<label>Garaging ZIP<input inputMode="numeric" maxLength={10} value={fields.zip} onChange={e=>edit('zip',e.target.value)} placeholder="ZIP code"/></label>}
        </div>
      </fieldset>
      {isLife&&life?<><fieldset disabled={busy}><legend>Life coverage</legend><div className={styles.fieldPairs}>
        {lifeSelect('product','Product',['Final expense','Term life'])}
        {lifeSelect('amountBasis','Quote by',['Face amount','Premium budget'])}
        {life.amountBasis==='Premium budget'?<label>Monthly premium budget ($)<input inputMode="decimal" maxLength={11} value={life.premium} onChange={e=>lifeEdit('premium',e.target.value)}/></label>:<label>Face amount ($)<input inputMode="numeric" maxLength={10} value={life.faceAmount} onChange={e=>lifeEdit('faceAmount',e.target.value)}/></label>}
        <label>State of residence<input maxLength={2} placeholder="CA" value={life.state} onChange={e=>lifeEdit('state',e.target.value.toUpperCase())}/></label>
        <label>Date of birth<input type="date" value={life.birthDate} onChange={e=>lifeEdit('birthDate',e.target.value)}/></label>
        {!life.birthDate&&<label>Estimated age (if birth date is unknown)<input inputMode="numeric" maxLength={3} value={life.age||''} onChange={e=>lifeEdit('age',e.target.value)}/><small>A date of birth is needed to compare approved rates.</small></label>}
        {life.product==='Final expense'&&lifeSelect('benefit','Death benefit type',['Level','Graded','Modified'])}
        {lifeSelect('tier','Underwriting class',['Standard','Preferred','Preferred plus','Guaranteed issue'])}
        {lifeSelect('sex','Sex',['Male','Female'])}{lifeSelect('nicotine','Nicotine use',['Yes','No'])}
        {life.product==='Term life'&&<>{lifeSelect('termLength','Requested term (years)',['10','15','20','25','30'])}{lifeSelect('returnOfPremium','Return of premium',['Yes','No'])}</>}
      </div></fieldset><LifeHealthReview key={'health-'+draft.id} disabled={busy}/><LifeComparison key={draft.id} life={life} offers={fields.lifeOffers||[]} onOffers={rows=>edit('lifeOffers',rows)} busy={busy}/></>:<><fieldset disabled={busy}><legend>Coverage</legend><div className={styles.fieldPairs}>
        {covers.map(coverageField)}
      </div><h3 className={styles.subhead}>Additional coverages</h3>
        <div className={styles.fieldPairs}>{additionalCovers.map(coverageField)}</div>
      </fieldset>
      <fieldset disabled={busy}><legend>Vehicle &amp; term</legend><div className={styles.fieldPairs}>
        <label>Vehicle<input maxLength={180} value={fields.vehicle} onChange={e=>edit('vehicle',e.target.value)} placeholder="Year, make and model"/></label>
        <label>VIN<input maxLength={17} autoCapitalize="characters" value={fields.vin} onChange={e=>edit('vin',e.target.value.toUpperCase())} placeholder="17 characters"/></label>
        <label>Annual miles<input inputMode="numeric" maxLength={6} value={fields.annualMiles} onChange={e=>edit('annualMiles',e.target.value)}/></label>
        <label>Effective date<input type="date" value={fields.effectiveDate} onChange={e=>edit('effectiveDate',e.target.value)}/></label>
      </div></fieldset></>}
      <div className={styles.saveRow}><button className={styles.saveQuote} disabled={busy||(!dirty&&!!draft.revision)} type="submit">Save quote draft</button>
        <span role="status">{notice||(dirty?'Unsaved changes':draft.updatedAt?'Saved '+clock(draft.updatedAt):'')}</span></div>
      {error&&<p role="alert" className={styles.quoteError}>{error}</p>}
    </form>{hasQuote&&<aside className={styles.quoteSummary} aria-label="Requested coverage">
      <h2>Quote summary</h2><p>{fields.name||'New customer'}{fields.phone&&' · '+fields.phone}</p>
      <dl>{[...covers,...additionalCovers].filter(([key])=>fields[key]).map(([key,label])=><div key={key}><dt>{label}</dt><dd>{fields[key]}</dd></div>)}</dl>
    </aside>}</div>
    </div>
  </div>;
}
