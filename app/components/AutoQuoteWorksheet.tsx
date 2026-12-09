'use client';
import {useEffect,useMemo,useRef,useState,type FormEvent,type ReactNode} from 'react';
import {carrierPortals as builtInCarriers, carriersForLine, type CarrierPortal, type QuoteLine} from '../lib/carrier-portals';
import CarrierLogo from './CarrierLogo';
import LifeHealthReview from './LifeHealthReview';
import LifeComparison from './LifeComparison';
import {coverageChoices,ratingChoices,lifeDefaults,type LifeFields,newWorksheet,worksheetFields,worksheetSummary,type AutoWorksheet,type WorksheetContact,type WorksheetFields,type WorksheetSummary} from '../lib/auto-worksheet';
import {contactMatches} from '../lib/contact-sync';
import Icon from './Icon';
import type {RateResult} from '../lib/auto-rater';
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
type ScanFields={name:string;street:string;city:string;state:string;zip:string;licenseNumber:string;dateOfBirth:string};
type VinDecode={vehicle?:string;details?:{modelYear?:string;bodyClass?:string;trim?:string};warning?:string;error?:string};
const dollars=(n:number)=>n.toLocaleString('en-US',{style:'currency',currency:'USD',minimumFractionDigits:n%1?2:0,maximumFractionDigits:2});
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
  const [quote,setQuote]=useState<RateResult|null>(null),[quoteError,setQuoteError]=useState(''),[quoting,setQuoting]=useState(false);
  const [vinStatus,setVinStatus]=useState('');
  const vinRequest=useRef<AbortController|null>(null);
  const fields=draft.fields;
  // A saved quote whose VIN was typed before the decoder existed (or never decoded) fills in when it opens.
  const decodedFor=useRef('');
  useEffect(()=>{
    if(isLife||!/^[A-HJ-NPR-Z0-9]{17}$/.test(fields.vin)||(fields.modelYear&&fields.bodyType)||decodedFor.current===draft.id+fields.vin)return;
    decodedFor.current=draft.id+fields.vin;void decodeVin(fields.vin);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[draft.id,fields.vin,isLife]);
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
    setDraft(previous=>({...previous,fields:{...previous.fields,[key]:value}}));setDirty(true);setNotice('');setError('');setQuote(null);setQuoteError('');
  }
  // A full VIN fills year, make, model and body type from NHTSA's free decoder (server route /api/vin).
  async function decodeVin(vin:string){
    vinRequest.current?.abort();
    if(!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)){setVinStatus(vin.length===17?'VINs use letters and numbers, never I, O or Q.':'');return;}
    const controller=new AbortController();vinRequest.current=controller;setVinStatus('Looking up this VIN…');
    try{
      const response=await fetch('/api/vin',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({vin}),signal:controller.signal});
      const result=await response.json() as VinDecode;
      if(controller.signal.aborted)return;
      if(!response.ok||!result.vehicle){setVinStatus(result.error||'This VIN could not be decoded. Enter the vehicle below.');return;}
      const {bodyTypeFrom}=await import('../lib/auto-rater');
      const body=bodyTypeFrom(result.details?.bodyClass||''),year=result.details?.modelYear||'';
      const vehicle=[result.vehicle,result.details?.trim].filter(Boolean).join(' ');
      setDraft(previous=>previous.fields.vin!==vin?previous:({...previous,fields:{...previous.fields,vehicle,modelYear:/^\d{4}$/.test(year)?year:previous.fields.modelYear,bodyType:body||previous.fields.bodyType}}));
      setDirty(true);setQuote(null);
      setVinStatus([result.details?.bodyClass,result.warning?'NHTSA: '+result.warning:''].filter(Boolean).join(' · ')||'Vehicle filled from the VIN.');
    }catch(e){if(!controller.signal.aborted)setVinStatus(e instanceof Error&&e.name==='AbortError'?'':'VIN lookup failed. Enter the vehicle below.');}
  }
  async function getQuote(){
    setQuoting(true);setQuoteError('');
    try{
      const {rateWorksheet}=await import('../lib/auto-rater');
      setQuote(rateWorksheet(worksheetFields({...fields,name:fields.name||'Test quote'})));
    }catch(e){setQuote(null);setQuoteError(e instanceof Error?e.message:'This quote could not be rated.');}
    finally{setQuoting(false);}
  }
  function show(next:AutoWorksheet,changed=false){
    setDraft({...next,fields:{...newWorksheet(),...next.fields}});setDirty(changed);setPending(null);setSearch('');setScan(null);setNotice('');setError('');setQuote(null);setQuoteError('');setVinStatus('');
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
      const x=result.extraction,name=documentLeadName(x);
      const scanned={name,street:x.address||'',city:x.city||'',state:/^[A-Z]{2}$/.test(x.state||'')?x.state:'',zip:/^\d{5}$/.test(x.zip||'')?x.zip:'',
        licenseNumber:(x.licenseNumber||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,20),dateOfBirth:/^\d{4}-\d{2}-\d{2}$/.test(x.dateOfBirth||'')?x.dateOfBirth:''};
      if(!name&&!scanned.zip&&!scanned.street)throw Error('The license could not be read. Enter the details below.');
      setScan(scanned);setNotice('');
    }catch(e){setNotice('');setError(e instanceof Error?e.message:'Scan unavailable. Enter the details below.');}
    finally{running.current=false;setBusy(false);}
  }
  function coverageField([key,label,detail]:CoverageControl){
    return <label key={key}>{label}<select aria-label={label} value={fields[key]} onChange={e=>edit(key,e.target.value)}>
      <option value="">{key==='comprehensive'||key==='collision'?'Choose deductible':'Choose limits'}</option>
      {coverageChoices[key].map(option=><option key={option}>{option}</option>)}
    </select><small>{detail}</small></label>;
  }
  function choice(key:keyof typeof ratingChoices,label:string,hint?:ReactNode){
    return <label>{label}<select aria-label={label} value={fields[key]} onChange={e=>edit(key,e.target.value)}>
      <option value="">Choose</option>{ratingChoices[key].map(option=><option key={option}>{option}</option>)}
    </select>{hint}</label>;
  }
  const licenseHint=fields.licenseNumber&&(fields.state||'CA')==='CA'&&!/^[A-Z]\d{7}$/.test(fields.licenseNumber)
    ?(fields.licenseNumber.length<8?'California licenses are one letter and 7 numbers.':'This doesn’t look like a California license number.'):'';
  // Typing a license number looks it up in Pacifica's contacts as you type (like a prefill), from 4 characters.
  const licenseMatches=fields.licenseNumber.length>=4?contacts.filter(c=>c.id!==fields.contactId&&(c.licenseNumber||'').toUpperCase().replace(/[^A-Z0-9]/g,'').startsWith(fields.licenseNumber)).slice(0,4):[];
  function fillFromContact(contact:WorksheetContact){
    const from=newWorksheet(contact);
    setDraft(d=>{const f=d.fields;const keep=(k:keyof typeof from)=>(from[k] as string)||(f[k] as string);
      return {...d,fields:{...f,contactId:contact.id,name:keep('name'),phone:keep('phone'),email:keep('email'),street:keep('street'),city:keep('city'),state:keep('state'),zip:keep('zip'),
        licenseNumber:keep('licenseNumber'),dateOfBirth:keep('dateOfBirth'),vehicle:keep('vehicle'),vin:keep('vin')}};});
    setDirty(true);setQuote(null);
    if(contact.vin&&/^[A-HJ-NPR-Z0-9]{17}$/i.test(contact.vin))void decodeVin(contact.vin.toUpperCase());
  }
  const life=fields.life;
  const lifeEdit=(key:keyof LifeFields,value:string)=>edit('life',{...lifeDefaults,...life,[key]:value});
  const lifeSelect=(key:keyof LifeFields,label:string,choices:string[])=><label>{label}<select aria-label={label} value={life?.[key]||''} onChange={e=>lifeEdit(key,e.target.value)}><option value="">Choose an option</option>{choices.map(choice=><option key={choice}>{choice}</option>)}</select></label>;
  const hasQuote=[...covers,...additionalCovers].some(([key])=>Boolean(fields[key]));
  const matches=search.trim()?contacts.filter(c=>contactMatches({name:c.name,phone:c.phone||'',email:c.email||''},search)||search.trim().length>=4&&(c.licenseNumber||'').toUpperCase().includes(search.trim().toUpperCase())).slice(0,8):[];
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
        {scan&&<div className={styles.scanReview}><b>Review scan</b><p>{[scan.name,[scan.street,scan.city,[scan.state,scan.zip].filter(Boolean).join(' ')].filter(Boolean).join(', '),scan.licenseNumber&&'License '+scan.licenseNumber,scan.dateOfBirth&&'Born '+scan.dateOfBirth].filter(Boolean).join(' · ')}</p><button type="button" onClick={()=>{setDraft(d=>{const f=d.fields;return {...d,fields:{...f,name:scan.name||f.name,street:scan.street||f.street,city:scan.city||f.city,state:scan.state||f.state,zip:scan.zip||f.zip,licenseNumber:scan.licenseNumber||f.licenseNumber,dateOfBirth:scan.dateOfBirth||f.dateOfBirth}};});setDirty(true);setScan(null);setQuote(null);}}>Use scanned details</button><button type="button" onClick={()=>setScan(null)}>Cancel</button></div>}
        <div className={styles.fieldPairs}>
          <label>Full name<input required autoComplete="off" maxLength={180} value={fields.name} onChange={e=>edit('name',e.target.value)} placeholder="Customer name"/></label>
          <label>Phone number<input type="tel" autoComplete="off" maxLength={32} value={fields.phone} onChange={e=>edit('phone',e.target.value)} placeholder="(555) 010-0123"/></label>
          <label>Email<input type="email" maxLength={180} value={fields.email} onChange={e=>edit('email',e.target.value)} placeholder="name@example.com"/></label>
          {!isLife&&<label>Street address<input autoComplete="off" maxLength={180} value={fields.street} onChange={e=>edit('street',e.target.value)} placeholder="123 Main St, Apt 4"/></label>}
          {!isLife&&<label>City<input autoComplete="off" maxLength={80} value={fields.city} onChange={e=>edit('city',e.target.value)} placeholder="City"/></label>}
          {!isLife&&<div className={styles.stateZip}>
            <label>State<input autoComplete="off" maxLength={2} value={fields.state} onChange={e=>edit('state',e.target.value.toUpperCase())} placeholder="CA"/></label>
            <label>ZIP code<input inputMode="numeric" maxLength={10} value={fields.zip} onChange={e=>edit('zip',e.target.value)} placeholder="ZIP code"/></label>
          </div>}
        </div>{!isLife&&<small className={styles.fieldNote}>The address is where the car is kept overnight. The ZIP sets the rating territory.</small>}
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
      <fieldset disabled={busy}><legend>Driver</legend><div className={styles.fieldPairs}>
        <label>Driver’s license number<input autoComplete="off" maxLength={20} value={fields.licenseNumber} onChange={e=>edit('licenseNumber',e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,''))} placeholder="e.g. D1234567"/>{licenseHint&&<small>{licenseHint}</small>}</label>
        {licenseMatches.length>0&&<ul className={styles.licenseMatches} aria-label="Contacts with this license">{licenseMatches.map(c=><li key={c.id}><button type="button" onClick={()=>fillFromContact(c)}><b>{c.name}</b><small>License {c.licenseNumber} · fill this quote from the contact</small></button></li>)}</ul>}
        <label>Date of birth<input type="date" value={fields.dateOfBirth} onChange={e=>edit('dateOfBirth',e.target.value)}/></label>
        {choice('maritalStatus','Marital status')}
        <label>Years licensed<input inputMode="numeric" maxLength={2} value={fields.yearsLicensed} onChange={e=>edit('yearsLicensed',e.target.value.replace(/\D/g,''))} placeholder="e.g. 8"/></label>
        {choice('points','Violation points',<small>Points from tickets and at-fault accidents in the last 3 years. 0 points and 3+ years licensed is a California good driver.</small>)}
      </div></fieldset>
      <fieldset disabled={busy}><legend>Vehicle &amp; term</legend><div className={styles.fieldPairs}>
        <label>VIN<input maxLength={17} autoCapitalize="characters" value={fields.vin} onChange={e=>{const vin=e.target.value.toUpperCase().replace(/\s/g,'');edit('vin',vin);void decodeVin(vin);}} placeholder="17 characters"/>{vinStatus&&<small role="status">{vinStatus}</small>}</label>
        <label>Vehicle<input maxLength={180} value={fields.vehicle} onChange={e=>edit('vehicle',e.target.value)} placeholder="Year, make and model"/></label>
        <label>Model year<input inputMode="numeric" maxLength={4} value={fields.modelYear} onChange={e=>edit('modelYear',e.target.value.replace(/\D/g,''))} placeholder="e.g. 2021"/></label>
        {choice('bodyType','Body type')}
        <label>Annual miles<input inputMode="numeric" maxLength={6} value={fields.annualMiles} onChange={e=>edit('annualMiles',e.target.value.replace(/\D/g,''))}/></label>
        {choice('vehicleUse','Vehicle use')}
        <label>Effective date<input type="date" value={fields.effectiveDate} onChange={e=>edit('effectiveDate',e.target.value)}/></label>
        {choice('term','Policy term')}
        <label>Liability symbol<input inputMode="numeric" maxLength={2} value={fields.liabilitySymbol} onChange={e=>edit('liabilitySymbol',e.target.value.replace(/\D/g,''))} placeholder="Estimate: 11"/><small>From the carrier’s VIN lookup (1–16)</small></label>
        <label>Physical damage symbol<input inputMode="numeric" maxLength={2} value={fields.physicalDamageSymbol} onChange={e=>edit('physicalDamageSymbol',e.target.value.replace(/\D/g,''))} placeholder="Estimate: 10"/><small>From the carrier’s VIN lookup (1–31)</small></label>
      </div></fieldset></>}
      <div className={styles.saveRow}>{!isLife&&<button className={styles.saveQuote} disabled={busy||quoting} type="button" onClick={()=>void getQuote()}>{quoting?'Rating…':'Get quote'}</button>}<button className={styles.saveQuote} disabled={busy||(!dirty&&!!draft.revision)} type="submit">Save quote draft</button>
        <span role="status">{notice||(dirty?'Unsaved changes':draft.updatedAt?'Saved '+clock(draft.updatedAt):'')}</span></div>
      {error&&<p role="alert" className={styles.quoteError}>{error}</p>}
      {quoteError&&<p role="alert" className={styles.quoteError}>{quoteError}</p>}
    </form>{(hasQuote||quote)&&<aside className={styles.quoteSummary} aria-label={quote?'Quote':'Requested coverage'}>
      <h2>{quote?'Quote':'Quote summary'}</h2><p>{fields.name||'New customer'}{fields.phone&&' · '+fields.phone}</p>
      {quote?<div className={styles.rateResult} data-rate-result>
        <div className={styles.rateTotal}><small>{quote.rateBook.carrier} · {quote.termMonths}-month premium</small><b>{dollars(quote.total)}</b><small>{dollars(Math.round(quote.total/quote.termMonths*100)/100)} a month · {quote.goodDriver?'Good driver':'Not a good driver'}</small></div>
        <dl>{quote.lines.map(line=><div key={line.key}><dt>{line.label} · {line.limit}</dt><dd>{line.premium===null?<span className={styles.rateNote}>{line.note}</span>:dollars(line.premium)}</dd></div>)}
          <div><dt>Policy fee</dt><dd>{dollars(quote.policyFee)}</dd></div></dl>
        {quote.notes.map(note=><p key={note} className={styles.rateNote}>{note}</p>)}
        <p className={styles.rateSource}>Test quote from {quote.rateBook.insurer}’s filed California rate book ({quote.rateBook.filing}, effective Oct 19, 2023, in force through 2025). Bind only from the carrier’s own quote.</p>
      </div>:<dl>{[...covers,...additionalCovers].filter(([key])=>fields[key]).map(([key,label])=><div key={key}><dt>{label}</dt><dd>{fields[key]}</dd></div>)}</dl>}
    </aside>}</div>
    </div>
  </div>;
}
