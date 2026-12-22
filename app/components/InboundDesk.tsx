'use client';
import {useEffect,useState} from 'react';
import {approvalText, descriptions, exclude, finishDate, headlines, issue, markets, script, terms, weekdays,
  type CallPlan, type Pilot, type Receipt, type Review} from '../lib/inbound-ad';
import css from './InstagramWorkspace.module.css';

const path='/api/vyra/inbound';
const initial:CallPlan={customer:'',phone:'',agency:'',license:'',start:'',from:'',until:'',days:[],market:'',amount:'',bid:'',tested:false,identity:false};
const routeText={
  outside:'This number is outside the workspace phone system. Log direct calls separately.',
  unknown:'Pacifica could not verify routing. Test the number from another phone.',
  incomplete:'Pacifica found an incomplete line setup. Check the receiving phone.',
  assigned:'Pacifica has a line and login for this number. Test an incoming call to confirm it rings.',
};
type Props={active:boolean;insurance:boolean;show:(name:string)=>void;open:(name:string)=>void;compose:(text:string)=>void};
const displayPhone=(n:string)=>n.replace(/^\+1(\d{3})(\d{3})(\d{4})$/,'($1) $2-$3');

async function post(input:object) {
  const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input),redirect:'error'});
  const result=await r.json();
  if(!r.ok)throw Error(result.error||'Check access and try again.');
  return result;
}

function Summary({receipt}:{receipt:Receipt}){
  return <div role="status">
    <h3>{receipt.stage==='submitted'?'Submitted to Google':'Check submission in Google Ads'}</h3>
    <p>{receipt.name} · Account ending in {receipt.ending}<br/>{receipt.start} to {receipt.end} · ${receipt.amount} total</p>
    <p>{receipt.id?'Campaign '+receipt.id+'. Check policy review, delivery and billing in Google Ads.':'The result is unconfirmed. Look up the campaign by name before doing anything else.'}</p>
  </div>;
}

function Details({plan,pilot}:{plan:CallPlan;pilot:Pilot}){
  return <>
    <h3>Search ad preview</h3>
    <p>{headlines.join('  ·  ')}</p>
    {descriptions(plan).map(line=><p key={line}>{line}</p>)}
    <p>Google selects the combination. The first description carries the agency and license.</p>
    <p>Call asset · {displayPhone(pilot.phone)}<br/>{pilot.url}</p>
    <details className={css.launch}>
      <summary>Search terms and exclusions</summary>
      <p>Exact match · {terms.join(' · ')}</p>
      <p>Negative phrases · {exclude.join(' · ')}</p>
    </details>
  </>;
}

export default function InboundDesk({active,insurance,show,open,compose}:Props){
  const [pilot,setPilot]=useState<Pilot>(),[loading,wait]=useState(true),[error,report]=useState('');
  const [plan,set]=useState<CallPlan>(initial),[review,preview]=useState<Review>(),[confirmation,confirm]=useState('');
  const [busy,working]=useState(false),[message,say]=useState(''),[uncertain,hold]=useState(false),[refresh,recheck]=useState(0);
  useEffect(()=>{
    if(!active)return;
    const ctrl=new AbortController();
    void fetch(path,{cache:'no-store',signal:ctrl.signal}).then(async r=>{
      if(r.status===403)throw Error('The agency owner can review and launch the first Search campaign.');
      if(!r.ok)throw Error('Call setup unavailable. Refresh to check again.');
      const info:Pilot=await r.json();
      if(ctrl.signal.aborted)return;
      setPilot(info);
      set(p=>p===initial?{...p,phone:info.phone,agency:info.name,license:info.license||''}:
        p.phone===info.phone?p:{...p,phone:info.phone,tested:false,identity:false});
      preview(previous=>previous?.plan.phone===info.phone?previous:undefined);
      report('');
    }).catch(e=>{if(!ctrl.signal.aborted){report(e.message);setPilot(undefined);}})
      .finally(()=>{if(!ctrl.signal.aborted)wait(false);});
    return ()=>ctrl.abort();
  },[active,refresh]);

  function resetReview(){preview(undefined);confirm('');say('');}
  function update(fields:Partial<CallPlan>){
    resetReview();
    set(p=>({...p,...fields,...(('agency' in fields||'license' in fields||'market' in fields)?{identity:false}:{}),
      ...(('days' in fields||'from' in fields||'until' in fields)?{tested:false}:{})}));
  }
  async function validate(){
    if(!pilot||busy||issue(plan))return;
    working(true);resetReview();
    try{preview(await post({action:'validate',plan}));}
    catch(e){say(e instanceof Error?e.message:'Validation unavailable.');}
    finally{working(false);}
  }
  async function submit(){
    if(!pilot||busy||!review||confirmation!==approvalText(review.plan)||!active||uncertain||pilot.receipt)return;
    if(review.expires<=Date.now()){resetReview();say('This review expired. Validate again.');return;}
    if(!window.confirm('Launch '+review.name+' with a total Google Ads budget of $'+review.plan.amount+' USD? Google may charge the selected account.'))return;
    working(true);say('');
    try{
      const result=await post({action:'launch',ticket:review.ticket,confirmation,confirmPaidLaunch:true});
      if(!result.receipt)throw Error();
      setPilot({...pilot,receipt:result.receipt});resetReview();
    }catch(e){
      hold(true);say((e instanceof Error?e.message+' ':'')+'Check Google Ads and refresh the status before another attempt.');
    }finally{working(false);}
  }

  const problem=issue(plan);
  const metaText=[script,pilot?displayPhone(pilot.phone):'',plan.agency&&plan.license?plan.agency+' · CA Lic. '+plan.license:''].filter(Boolean).join('\n');
  return <div className={css.grid}>
    <section>
      <header><h2>Inbound calls</h2><button disabled={busy||loading} onClick={()=>{wait(true);recheck(n=>n+1);}}>Refresh status</button></header>
      <p>Opening this screen never places a call or starts an ad.</p>
      {loading&&<p role="status">Checking the phone route…</p>}
      {error&&<p role="alert">{error}</p>}
      {pilot&&<>
        <div className={css.routeCheck}>
          <h3>{pilot.phone?displayPhone(pilot.phone)+' · Website number':'Website number unavailable'}</h3>
          <p>{routeText[pilot.line.route]}</p>
          {pilot.line.answered!==undefined&&<p>Recent Pacifica records · {pilot.line.answered} answered · {pilot.line.missed} missed. Includes all sources from the last 48 hours, up to 300 workspace records.</p>}
          <p>Call from a second phone. Check the greeting, connection and missed-call handling.</p>
        </div>
        {pilot.receipt?<Summary receipt={pilot.receipt}/>:review?<div>
          <h2>Review paid launch</h2>
          <p>Google validation passed. No campaign submitted yet. Review expires at {new Date(review.expires).toLocaleTimeString()}.</p>
          <strong>{review.name} · Account {review.plan.customer}</strong>
          <p>{review.location} · Presence only · Google Search only<br/>
            {review.plan.start} through {finishDate(review.plan.start)} · Pacific time<br/>
            {review.plan.days.join(', ')} · {review.plan.from}–{review.plan.until}</p>
          <p><strong>US ${review.plan.amount} total for seven days</strong> · Manual CPC up to ${review.plan.bid} per click</p>
          <Details plan={review.plan} pilot={pilot}/>
          <p>Approval submits an enabled campaign. Charges can start on the selected date. Monitor or pause it in Google Ads. Disconnecting Vyra does not pause ads.</p>
          <label>Type {approvalText(review.plan)} to approve<input disabled={busy} autoComplete="off" value={confirmation} onChange={e=>confirm(e.target.value)}/></label>
          <button disabled={busy} onClick={resetReview}>Edit draft</button>
          <button className={css.primary} disabled={busy||uncertain||confirmation!==approvalText(review.plan)} onClick={()=>void submit()}>Approve and launch paid campaign</button>
        </div>:<>
          <h3>First Google Search campaign</h3>
          <p>One week of auto quote calls. Select campaign access during Google sign-in, then check the advertiser account number, billing and verification.</p>
          <button onClick={()=>show('Google Ads')}>Check Google connection</button>
          <fieldset disabled={busy||uncertain}>
            <div className={css.fields}>
              <label>Google Ads customer ID<input inputMode="numeric" maxLength={12} value={plan.customer} placeholder="10 digits" onChange={e=>update({customer:e.target.value.replace(/[ -]/g,'')})}/></label>
              <label>Service area<select value={plan.market} onChange={e=>update({market:e.target.value})}>
                <option value="">Choose area</option>{markets.map(m=><option key={m} value={m}>{m==='Los Angeles'?'Los Angeles city':m+' statewide'}</option>)}
              </select></label>
              <label>Approved advertiser name<input maxLength={52} value={plan.agency} onChange={e=>update({agency:e.target.value})}/></label>
              <label>California license<input maxLength={10} value={plan.license} onChange={e=>update({license:e.target.value.toUpperCase()})}/></label>
            </div>
            <h3>Staffed hours · Pacific time</h3>
            <div className={css.days}>{weekdays.map(d=><button key={d} type="button" aria-pressed={plan.days.includes(d)} aria-label={d} onClick={()=>update({days:plan.days.includes(d)?plan.days.filter(v=>v!==d):[...plan.days,d]})}>{d.slice(0,3)}</button>)}</div>
            <div className={css.fields}>
              <label>From<input type="time" step={900} value={plan.from} onChange={e=>update({from:e.target.value})}/></label>
              <label>Until<input type="time" step={900} value={plan.until} onChange={e=>update({until:e.target.value})}/></label>
              <label>First day<input type="date" value={plan.start} onChange={e=>update({start:e.target.value})}/></label>
              <label>Last day<input readOnly value={finishDate(plan.start)} placeholder="Seven days including start"/></label>
              <label>Seven-day total (USD)<input inputMode="decimal" value={plan.amount} onChange={e=>update({amount:e.target.value})}/></label>
              <label>Max per click (USD)<input inputMode="decimal" value={plan.bid} onChange={e=>update({bid:e.target.value})}/></label>
            </div>
            <label><input type="checkbox" checked={plan.tested} onChange={e=>update({tested:e.target.checked})}/>I tested the number and can answer during these hours.</label>
            <label><input type="checkbox" checked={plan.identity} onChange={e=>update({identity:e.target.checked})}/>I verified my active license, approved business name, service area, website and ad copy.</label>
            <p>{problem||'Validation sends the draft to Google for checking. Launch requires a separate approval.'}</p>
            <button className={css.primary} disabled={!!problem} onClick={()=>void validate()}>Validate without launching</button>
          </fieldset>
        </>}
      </>}
      {busy&&<p role="status">Waiting for Google…</p>}
      {message&&<p role="alert">{message}</p>}
      {uncertain&&<p>Reload the dashboard after checking the submission. Duplicate launches are blocked.</p>}
    </section>
    <div className={css.rail}>
      {pilot&&<section>
        {!pilot.receipt&&!review&&<Details plan={plan} pilot={pilot}/>}
        <button onClick={()=>open('Google Ads')}>Open Google Ads</button>
      </section>}
      <section className={css.saved}>
        <h3>Facebook and Instagram calls</h3>
        {(insurance||pilot)&&<><p>{metaText}</p>
          <button onClick={()=>compose(script)}>Make video from script</button>
          <button disabled={!plan.identity} onClick={()=>void navigator.clipboard.writeText(metaText).then(()=>say('Copied the Meta draft.'),()=>say('Select the text to copy it.'))}>Copy Meta draft</button></>}
        <p>Check Page and ad account access. In Ads Manager choose a calls destination and review the number, special ad category, locations, hours and separate budget.</p>
        <button onClick={()=>show('Facebook')}>Facebook access and results</button>
        <button onClick={()=>open('Ads Manager')}>Open Ads Manager</button>
      </section>
    </div>
  </div>;
}
