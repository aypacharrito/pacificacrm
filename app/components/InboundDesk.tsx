'use client';
import {useEffect,useState} from 'react';
import {approvalText, cents, descriptions, exclude, finishDate, headlines, issue, markets, terms, weekdays,
  type CallPlan, type Pilot, type Receipt, type Review} from '../lib/inbound-ad';
import {displayPhone} from './VyraHome';
import Icon from './Icon';
import css from './InstagramWorkspace.module.css';
import own from './InboundDesk.module.css';

const path='/api/vyra/inbound';
const initial:CallPlan={customer:'',phone:'',agency:'',license:'',start:'',from:'',until:'',days:[],market:'',amount:'',bid:'',tested:false,identity:false};
const routeText={
  outside:'This number rings outside Pacifica, so calls aren’t counted here.',
  unknown:'Pacifica couldn’t check where this number rings.',
  incomplete:'The line for this number isn’t fully set up. Check which phone it rings.',
  assigned:'This number rings in Pacifica.',
};
const steps=['Your phone','Your ad','Your budget'];
const budgets=['50','100','200'];
type Props={active:boolean;show:(name:string)=>void;open:(name:string)=>void};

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

/** What someone searching on Google sees. */
function AdPreview({plan,pilot}:{plan:CallPlan;pilot:Pilot}){
  return <div className={own.search}>
    <div className={own.query}><Icon name="search" size={16}/>{terms[0]}</div>
    <div className={own.ad}>
      <small>Sponsored</small>
      <span>{new URL(pilot.url).hostname}</span>
      <strong>{headlines.slice(0,2).join(' | ')}</strong>
      <p>{descriptions(plan)[0]} {descriptions(plan)[1]}</p>
      <div className={own.call}><Icon name="dial" size={17}/>Call {displayPhone(pilot.phone)}</div>
    </div>
    <details>
      <summary>When it shows</summary>
      <p>Searches like {terms.join(', ')}.</p><p>Never for {exclude.join(', ')}.</p>
      <p>Google may also use these headlines: {headlines.slice(2).join(', ')}.</p>
    </details>
  </div>;
}

export default function InboundDesk({active,show,open}:Props){
  const [pilot,setPilot]=useState<Pilot>(),[loading,wait]=useState(true),[error,report]=useState('');
  const [plan,set]=useState<CallPlan>(initial),[review,preview]=useState<Review>(),[confirmation,confirm]=useState('');
  const [step,go]=useState(0);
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
  const clicks=cents(plan.amount)&&cents(plan.bid)?Math.floor(cents(plan.amount)/cents(plan.bid)):0;
  const done=[!!plan.phone&&!!plan.days.length&&!!plan.from&&plan.from<plan.until&&plan.tested,
    !!plan.market&&!!plan.agency.trim()&&!!plan.license.trim()&&plan.identity,!problem];
  const stage=pilot?.receipt||review?3:step;
  return <div className={css.grid}>
    <section>
      {loading&&<p role="status">Checking your number…</p>}
      {error&&<p role="alert">{error}</p>}
      {pilot&&<>
        <ol className={own.steps} aria-label="Steps">{[...steps,pilot.receipt?'With Google':'Approve'].map((name,i)=><li key={name} data-state={i<stage?'done':i===stage?'now':''} aria-current={i===stage?'step':undefined}><i>{i<stage?<Icon name="check" size={14}/>:i+1}</i>{name}</li>)}</ol>
        {pilot.receipt?<Summary receipt={pilot.receipt}/>:review?<div>
          <h2>Ready to go live?</h2>
          <p>Google checked the ad. Nothing is running yet.</p>
          <dl className={own.facts}>
            <div><dt>Most you’ll spend</dt><dd>US ${review.plan.amount} total for seven days</dd></div>
            <div><dt>Most per click</dt><dd>${review.plan.bid}</dd></div>
            <div><dt>Runs</dt><dd>{review.plan.start} through {finishDate(review.plan.start)}</dd></div>
            <div><dt>Hours</dt><dd>{review.plan.days.map(d=>d.slice(0,3)).join(', ')} · {review.plan.from}–{review.plan.until} Pacific</dd></div>
            <div><dt>Where</dt><dd>People in {review.location}, on Google Search</dd></div>
            <div><dt>Google account</dt><dd>{review.plan.customer}</dd></div>
            <div><dt>Name in Google Ads</dt><dd>{review.name}</dd></div>
          </dl>
          <p>Google can charge this account from the start date. Pause or stop the ad in Google Ads. This check expires at {new Date(review.expires).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})}.</p>
          <label>Type {approvalText(review.plan)} to approve<input disabled={busy} autoComplete="off" value={confirmation} onChange={e=>confirm(e.target.value)}/></label>
          <button disabled={busy} onClick={resetReview}>Change something</button>
          <button className={css.primary} disabled={busy||uncertain||confirmation!==approvalText(review.plan)} onClick={()=>void submit()}>Approve and launch paid campaign</button>
        </div>:<fieldset disabled={busy||uncertain}>
          {step===0&&<>
            <h2>Who answers the phone?</h2>
            <strong className={own.number}>{pilot.phone?displayPhone(pilot.phone):'We couldn’t find your number'}</strong>
            <p>{pilot.phone?'From your website. '+routeText[pilot.line.route]:'Check that your website shows one phone number, then check again.'}</p>
            {pilot.line.answered!==undefined&&<p>{pilot.line.answered} answered · {pilot.line.missed} missed in the last 48 hours</p>}
            <h3>When can you pick up?</h3>
            <div className={css.days}>{weekdays.map(d=><button key={d} type="button" aria-pressed={plan.days.includes(d)} aria-label={d} onClick={()=>update({days:plan.days.includes(d)?plan.days.filter(v=>v!==d):[...plan.days,d]})}>{d.slice(0,3)}</button>)}</div>
            <div className={css.fields}>
              <label>From<input type="time" step={900} value={plan.from} onChange={e=>update({from:e.target.value})}/></label>
              <label>Until<input type="time" step={900} value={plan.until} onChange={e=>update({until:e.target.value})}/></label>
            </div>
            <button type="button" onClick={()=>update({days:weekdays.slice(0,5),from:'09:00',until:'17:00'})}>Monday to Friday, 9 to 5</button>
            <label><input type="checkbox" checked={plan.tested} onChange={e=>update({tested:e.target.checked})}/>I called it from another phone, it rang, and I can answer during these hours.</label>
          </>}
          {step===1&&<>
            <h2>What should the ad say about you?</h2>
            <p>Cove wrote the ad. Check your details and where it should show.</p>
            <h3>Where can you sell?</h3>
            <div className={css.days}>{markets.map(m=><button key={m} type="button" aria-pressed={plan.market===m} onClick={()=>update({market:m})}>{m==='California'?'All of California':m}</button>)}</div>
            <div className={css.fields}>
              <label>Business name<input maxLength={52} value={plan.agency} onChange={e=>update({agency:e.target.value})}/></label>
              <label>California license<input maxLength={10} value={plan.license} onChange={e=>update({license:e.target.value.toUpperCase()})}/></label>
            </div>
            <label><input type="checkbox" checked={plan.identity} onChange={e=>update({identity:e.target.checked})}/>My license is active, I can advertise under this name, and the ad is right.</label>
          </>}
          {step===2&&<>
            <h2>How much do you want to spend?</h2>
            <p>This is the total for one week. Google stops when it’s used up.</p>
            <div className={css.days}>{budgets.map(n=><button key={n} type="button" aria-pressed={plan.amount===n} onClick={()=>update({amount:n})}>${n}</button>)}</div>
            <div className={css.fields}>
              <label>Total for the week (USD)<input inputMode="decimal" value={plan.amount} onChange={e=>update({amount:e.target.value})}/></label>
              <label>Most per click (USD)<input inputMode="decimal" value={plan.bid} onChange={e=>update({bid:e.target.value})}/></label>
              <label>First day<input type="date" value={plan.start} onChange={e=>update({start:e.target.value})}/></label>
              <label>Google Ads account<input inputMode="numeric" maxLength={12} value={plan.customer} placeholder="10 digits" onChange={e=>update({customer:e.target.value.replace(/[ -]/g,'')})}/></label>
            </div>
            {clicks>0&&<p>That pays for at least {clicks.toLocaleString()} {clicks===1?'click':'clicks'} if enough people search. Not every click becomes a call.</p>}
            <button type="button" onClick={()=>show('Google Ads')}>Connect Google Ads</button>
          </>}
          <div className={own.next}>
            {step>0&&<button type="button" onClick={()=>go(step-1)}>Back</button>}
            {step<2?<button type="button" className={css.primary} disabled={!done[step]} onClick={()=>go(step+1)}>Continue</button>:
              <button type="button" className={css.primary} disabled={!!problem} onClick={()=>void validate()}>Check it with Google</button>}
          </div>
          {step===2&&<p>{problem||'Checking doesn’t start the ad. You approve it on the next screen.'}</p>}
        </fieldset>}
      </>}
      {busy&&<p role="status">Waiting for Google…</p>}
      {message&&<p role="alert">{message}</p>}
      {uncertain&&<p>Reload Pacifica after you check Google Ads. A second launch is blocked.</p>}
    </section>
    <div className={css.rail}>
      {pilot&&<section><h3>Your ad on Google</h3>
        <AdPreview plan={review?.plan??plan} pilot={pilot}/>
        <button onClick={()=>open('Google Ads')}>Open Google Ads</button>
        <button disabled={busy||loading} onClick={()=>{wait(true);recheck(n=>n+1);}}>Check again</button>
      </section>}
      {!loading&&<section className={css.saved}><h3>Facebook and Instagram</h3>
        <p>You can run a call ad there too. Those start in Meta’s Ads Manager.</p>
        <button onClick={()=>show('Facebook')}>Facebook ads</button>
      </section>}
    </div>
  </div>;
}
