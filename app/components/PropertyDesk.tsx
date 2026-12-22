'use client';
import Icon from './Icon';
import {useDeveloperTools} from './DeveloperTools';
import {useEffect,useState} from 'react';
import {assignmentFor,businessBuyers,closedNet,court,daily,dayPT,hold,hourPT,issue,matchReason,pdfRoot,stages,totals,types,type Row} from '../lib/property-desk';
import DailyResearch from './DailyResearch';
import {researchBrief} from '../lib/property-research';
import {intake,type Intake} from '../lib/property-intake';
import {evaluate,house,type Inputs} from '../lib/cove-paper';
import css from './InstagramWorkspace.module.css';
import s from './PaperDesk.module.css';
import p from './PropertyDesk.module.css';

const api='/api/crm/properties';
const dollars=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',minimumFractionDigits:0,maximumFractionDigits:2});
const usd=(x:number)=>dollars.format(x);
const date=(day:string)=>new Date(day+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'America/Los_Angeles'});
const fresh=(data:Inputs):Row=>({data,id:crypto.randomUUID(),rev:0,at:0,history:[]});
const newHome:Inputs={kind:'deal',name:'',strategy:'Assignment',stage:'Research',type:'House'};
const newInvestor:Inputs={kind:'buyer',name:'',type:'Any'};
const noticeLink=(source:string)=>source?.startsWith(pdfRoot)&&/^[a-zA-Z0-9_-]+\.pdf$/i.test(source.slice(pdfRoot.length));
function Link({href,children}:{href:string,children:React.ReactNode}){
 return <a href={href} target="_blank" rel="noopener noreferrer">{children} <Icon name="external" size={14} inline/></a>;
}
function Directory({choose,zip}:{choose:(d:Inputs)=>void;zip?:string}){
 const firms=businessBuyers.filter(b=>!zip||b.zip.test(zip));
 return <section><h2>Investor directory</h2>
  <p>Public acquisition criteria · Dec 15, 2026. {zip?'Approximate region only. ':''}Confirm interest, funds and permission separately.</p>
  {!firms.length&&<small>No regional leads here. Add an investor with a verified ZIP list.</small>}
  {firms.map(b=><article key={b.name}><h3>{b.name}</h3>
   <p>{b.region} · {b.focus}</p>
   <div className={p.actions}><Link href={b.url}>Criteria</Link><button onClick={()=>choose({...newInvestor,name:b.name,channel:b.url})}>Review investor</button></div>
  </article>)}
 </section>;
}
type Calculate=(data:Inputs)=>void;
export default function PropertyDesk({calculate}:{calculate?:Calculate}={}){
 const developerTools=useDeveloperTools();
 const [rows,setRows]=useState<Row[]>([]),[ready,setReady]=useState(false);
 const [feed,setFeed]=useState<Intake>(),[errorCycle,fail]=useState(''),[stamp,setStamp]=useState(0);
 const [now,tick]=useState(()=>Date.now()),[busy,wait]=useState(false),[message,say]=useState('');
 const [edit,show]=useState<Row>(),[returnTo,back]=useState<Row>(),[archive,more]=useState(false);
 const today=dayPT(now),cycle=today+(hourPT(now)<8?'am':'day');
 useEffect(()=>{
  const timer=setInterval(()=>tick(Date.now()),30000);
  return ()=>clearInterval(timer);
 },[]);
 useEffect(()=>{
  const c=new AbortController();
  void fetch(api,{cache:'no-store',signal:c.signal}).then(async r=>{
   const json=await r.json();
   if(!r.ok||!Array.isArray(json.rows))throw Error();
   if(!c.signal.aborted){setRows(json.rows);setReady(true)}
  }).catch(()=>{if(!c.signal.aborted)say('Private history unavailable. Retry to load your deals before saving.')});
  return ()=>c.abort();
 },[stamp]);
 useEffect(()=>{
  const c=new AbortController();
  void intake(c.signal,data=>{setFeed(data);fail('')}).catch(()=>{if(!c.signal.aborted)fail(cycle)});
  return ()=>c.abort();
 },[cycle,stamp]);
 const failed=errorCycle===cycle;
 const current=feed&&dayPT(feed.at)===today&&(hourPT(now)<8||hourPT(feed.at)>=8)?feed:undefined;
 const settings=rows.find(r=>r.data.kind==='settings');
 const limit=settings?.data.limit==='1'?1:settings?.data.limit==='2'?2:10;
 const buyers=rows.filter(r=>r.data.kind==='buyer');
 const {due,net,open,closed,attempts}=totals(rows,today);
 const pool=current?.complete?current.homes:[];
 const leads=daily(pool,rows,today,limit);
 const brief=researchBrief(leads,buyers,today);
 const automatic=settings?.data.autoReview==='yes';
 const interrupted=failed||current?.courtOk===false||!!current?.unread||current?.listings==='failed';
 const deals=rows.filter(r=>r.data.kind==='deal'&&(archive||open.includes(r)));
 const investor=(data:Inputs)=>{back(edit);openEditor(fresh(data))};
 function openEditor(row?:Row){
  show(row);say('');
  const container=document.getElementById('property-desk')?.closest('.'+css.page);
  if(container)container.scrollTop=0;
 }
 function cancel(){openEditor(returnTo);back(undefined)}
 async function save(row:Row){
  const error=issue(row.data,rows,today);
  if(error){say(error);return}
  wait(true);say('');
  try{
   const reply=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:row.id,rev:row.rev,data:row.data})});
   const body=await reply.json();
   if(!reply.ok||!Array.isArray(body.rows)){say(body.error||'Save failed. Retry.');return}
   setRows(body.rows);cancel();
   say(row.data.kind==='settings'?'Daily preferences saved.':row.data.kind==='buyer'?'Investor saved.':'Property saved.');
  }catch{say('Save could not be confirmed. Retry before leaving.')}finally{wait(false)}
 }
 const refresh=()=>{setReady(false);setFeed(undefined);fail('');say('');tick(Date.now());setStamp(stamp+1)};
 const feedback=<p role="status">{message}</p>;
 return <div id="property-desk" data-cove-page-label={edit?edit.data.kind==='buyer'?'Investor profile':'Property review':'Houses and prospects'} className={p.wrap}>
 {edit?<Editor calculate={calculate} key={edit.id} row={edit} all={rows} today={today} busy={busy} save={save} cancel={cancel}
  change={show} feedback={feedback} investor={investor}/>:
 <div className={css.grid}>
  <div className={s.stack}>
   <section className={s.overview}>
    <header><div className={s.kicker}>{developerTools&&<i className={failed||current&&!current.courtOk?s.loss:current?.complete?s.gain:''}/>}California · {date(today)} · Pacific</div>
     <div className={p.actions}><span className={s.subtle}>Daily limit</span>
      <div className={css.segment}>{[1,2,10].map(n=><button key={n} aria-label={n+' per day'} disabled={busy||!ready} aria-pressed={n===limit}
       onClick={()=>void save({...settings||fresh({}),data:{...settings?.data,kind:'settings',limit:String(n)}})}>{n}</button>)}</div></div>
    </header>
    <h2>Today’s properties</h2>
    <div className={p.actions} style={{marginTop:12}}>
     <button disabled={!ready||busy} onClick={()=>document.getElementById('saved-prospects')?.scrollIntoView({block:'start'})}>Saved prospects{ready?' · '+open.length:''}</button>
     <button disabled={!ready||busy} onClick={()=>openEditor(fresh(newHome))}>Add a property</button>
     <button disabled={busy||(!failed&&!current?.complete&&ready)} onClick={refresh}>Refresh</button>
    </div>
    {developerTools?<>
    <p>{failed?'Source check failed. Saved deals are still available.':!current?'Checking California sources…':
     !current.complete?'Checking '+current.notices.length+' sale notices for residential addresses…':
     !current.courtOk?'Court index offline · '+(current.homes.length?current.homes.length+' alternate prospects':'retry in two minutes'):current.notices.length+' real property notices checked · '+current.homes.length+' residential candidates'+(current.unread?' · '+current.unread+' unreadable':'')}
     {current&&' · '+new Date(current.at).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:'America/Los_Angeles'})+' PT'}</p>
    {current?.cachedAt&&<p>Using the last successful index from {date(dayPT(current.cachedAt))}.</p>}
    {current?.listings==='failed'&&<p>Listing feed unavailable. Public notices are separate.</p>}
    {interrupted&&<p role="status">{leads.length?'Showing available records. Confirm each deadline at its source.':'Coverage is incomplete. Check the public sources below or add a prospect directly.'}</p>}
    </>:failed?<p role="status">Couldn’t refresh properties. Try again or open a saved prospect.</p>
     :!current?.complete?<p role="status">Finding properties…</p>
     :interrupted||current.cachedAt?<p role="status">{leads.length?'Some listings may be missing or out of date. Verify deadlines before you proceed.':'We couldn’t check every listing. Try again or add a property.'}</p>
     :null}
    {current?.complete&&ready&&!leads.length&&!interrupted&&<h3>{pool.length?'Today’s picks are already in your pipeline.':'No matching homes in the notices checked.'}</h3>}
    {ready&&leads.length>0&&<DailyResearch key={brief+automatic} brief={brief} automatic={automatic} disabled={busy}
     save={next=>void save({...settings||fresh({}),data:{kind:'settings',limit:String(limit),autoReview:next?'yes':''}})}/>}
    {leads.map((d,i)=><article key={d.origin}>
     <div className={p.meta}>{String(i+1).padStart(2,'0')} · {d.backup?(developerTools?'Bedrock · checked ':'Last checked ')+date(d.backup):d.deadline?'Court notice':'Sale listing'} · Posted {date(d.posted)}</div>
     <h3>{d.name}</h3>
     <strong className={p.quote}>{d.quote?usd(Number(d.quote)):'Price unconfirmed'}</strong>
     <p>{d.deadline?'Proposed price · Sale or objection date '+date(d.deadline)+'. Check the bid deadline and terms.':'Asking price · Verify current availability.'}</p>
     <small>{buyers.filter(b=>b.data.consent==='yes'&&b.data.until>=today&&b.data.zips?.split(/[,\s]+/).includes(d.zip)).length} verified investors in this ZIP · {businessBuyers.filter(b=>b.zip.test(d.zip)).length} regional leads to check</small>
     <div className={p.actions}><button className={css.primary} disabled={busy||!ready} onClick={()=>openEditor(fresh({...d,strategy:'Assignment',picked:today,due:today}))}>Review property</button>
      {calculate&&<button onClick={()=>calculate(d)}>Calculate assignment</button>}
      {noticeLink(d.source)&&<Link href={d.source}>Notice</Link>}
      <button disabled={busy||!ready} onClick={()=>void save(fresh({...d,strategy:'Assignment',picked:today,stage:'Passed'}))}>Pass</button>
     </div>
    </article>)}
    <h3>Find more properties</h3>
    <div className={p.actions} style={{marginTop:10}}><Link href={court}>Court notices</Link><Link href="https://www.homesteps.com/listing/search?search=california">California REO</Link><Link href="https://www.hudhomestore.gov/">HUD homes</Link></div>
    <small>{developerTools&&<>8 AM Pacific · {current?.listings==='ready'?'RentCast and ':''}U.S. Bankruptcy Court, Central District of California. Only recognized residential descriptions appear. </>}Verify every lead. No offers or messages are sent.</small>
    {feedback}
   </section>
   <section id="saved-prospects"><header><h2>Saved prospects</h2><button onClick={()=>more(!archive)}>{archive?'Open only':'Include closed and passed'}</button></header>
    {ready&&!deals.length&&<p>Saved properties stay here through closing.</p>}
    {deals.map(r=><article key={r.id}><header><h3>{r.data.name}</h3><div className={p.actions}>{calculate&&<button onClick={()=>calculate({...r.data,calculatorId:r.id})}>Calculate assignment</button>}<button disabled={busy} onClick={()=>openEditor(r)}>Open deal</button></div></header>
     <p>{r.data.stage}{r.data.stage==='Closed'?' · '+usd(closedNet(r.data))+' net · '+r.data.closed:r.data.due?' · Follow up '+r.data.due:''}</p>
     <small>{r.data.noContact==='yes'?'Do not contact · ':r.data.attempt===today?'Called today · ':''}{r.data.note}</small></article>)}
   </section>
   <section><header><h2>My investors</h2><button disabled={!ready||busy} onClick={()=>investor(newInvestor)}>Add investor</button></header>
    <p>Match by ZIP, property type, buyer price and current verification.</p>
    {buyers.map(r=><article key={r.id}><header><h3>{r.data.name}</h3><button disabled={busy} onClick={()=>openEditor(r)}>Edit investor</button></header>
     <p>{r.data.consent!=='yes'?'Contact paused':r.data.until<today?'Verification expired':r.data.zips+' · Up to '+usd(Number(r.data.budget))+' · Through '+r.data.until}</p></article>)}
   </section>
  </div>
  <div className={s.stack}>
   <section><header><h2>Calls today</h2><strong>{ready?attempts+' / 10':'—'}</strong></header>
    <div className={p.meter} role="progressbar" aria-label="Homes called today" aria-valuenow={Math.min(10,attempts)} aria-valuemin={0} aria-valuemax={10}><b style={{width:Math.min(100,attempts*10)+'%'}}/></div>
    <small>One logged attempt per home. Public notices are for research only.</small>
   </section>
   <section><header><h2>Closed today</h2><span className={s.subtle}>{ready?closed.length+' settled':'Loading ledger'}</span></header>
    <div className={s.total}><strong className={net<0?s.loss:net>0?s.gain:''}>{ready?usd(net):'—'}</strong><span>Recorded net before tax</span></div>
   </section>
   <section><header><h2>Follow-ups</h2><span className={s.subtle}>{ready?open.length+' open':'—'}</span></header>
    {ready&&!due.length&&<p>Nothing due today.</p>}
    {due.map(r=><article key={r.id}><h3>{r.data.name}</h3><p>{r.data.due===today?'Today':'Overdue · '+r.data.due} · {r.data.note||r.data.stage}</p>
     <button disabled={busy} onClick={()=>openEditor(r)}>Review follow-up</button></article>)}
   </section>
   {ready&&!busy&&<Directory choose={investor}/>}
  </div>
 </div>}
 </div>
}

type EditorProps={calculate?:Calculate;row:Row;all:Row[];today:string;busy:boolean;save:(row:Row)=>Promise<void>;cancel:()=>void;
 change:(row:Row)=>void;feedback:React.ReactNode;investor:(d:Inputs)=>void};
function Editor({calculate,row,all,today,busy,save,cancel,change,feedback,investor}:EditorProps){
 const d=row.data,buyer=d.kind==='buyer',result=evaluate(true,d);
 const assignment=d.strategy==='Assignment',estimate=assignmentFor(d);
 const blocked=hold(d,all,today),invalid=issue(d,all,today);
 const buyers=all.filter(r=>r.data.kind==='buyer');
 const chosen=buyers.find(b=>b.id===d.buyer);
 const verified=buyers.filter(r=>!matchReason(d,r.data,today));
 const update=(key:string,value:string)=>{
  const data={...d,[key]:value};
  if(['name','zip','source','type','deadline'].includes(key)&&!buyer){data.available='';data.rights='';data.checked=''}
  if(!buyer&&['name','zip','source','type','deadline','strategy',house[0],'evidence'].includes(key)){data.signed='';data.rights='';data.approval=''}
  if(!buyer&&['buyer',house[1],'signed','rights'].includes(key))data.approval='';
  if(!buyer&&['name','source','zip'].includes(key)&&!d.attempt)data.callRef='';
  if(key==='available')data.checked=value?today:'';
  change({...row,data});
 };
 const field=(key:string,label:string,type='text',hint='')=><label key={key}>{label}<input
  value={d[key]||''} type={type==='money'?'text':type} inputMode={type==='money'?'decimal':undefined} placeholder={hint}
  data-cove-field={type==='money'||['name','zip','note','zips','source'].includes(key)?label:undefined} maxLength={type==='money'?12:350} onChange={e=>update(key,e.target.value)}/></label>;
 const select=(key:string,label:string,items:string[])=><label>{label}<select value={d[key]||(key==='strategy'?'Resale':'')} onChange={e=>update(key,e.target.value)}>{items.map(x=><option key={x}>{x}</option>)}</select></label>;
 const check=(key:string,text:string)=><label><input type="checkbox" checked={d[key]==='yes'&&(key!=='available'||d.checked===today)} onChange={e=>update(key,e.target.checked?'yes':'')}/>{text}</label>;
 const controls=<><div className={p.actions}><button className={css.primary} disabled={busy||!!invalid} onClick={()=>void save(row)}>{busy?'Saving…':buyer?'Save investor':'Save deal'}</button>
  <button disabled={busy} onClick={cancel}>Cancel</button></div><small>{invalid}</small>{feedback}</>;
 return <fieldset disabled={busy} className={p.form}><div className={css.grid}>
  <div className={s.stack}>
   <section>
    <header><h2>{buyer?'Investor profile':'Property review'}</h2><button onClick={cancel}>Back</button></header>
    {buyer?<><p>Keep contact paused until the investor confirms their criteria and channel. Store references only, no financial documents.</p>
     {field('name','Investor or company')}{field('channel','Approved contact method or intake link')}
     <div className={css.fields}>{field('zips','California ZIPs','text','Separate with commas')}{select('type','Property type',['Any',...types])}
      {field('budget','Maximum purchase price ($)','money')}{field('until','Verification valid through','date')}</div>
     {check('consent','I verified permission, buying criteria and funds through this date.')}
     {controls}
    </>:<>
     {select('strategy','Deal type',['Assignment','Resale'])}
     {calculate&&<button onClick={()=>calculate({...d,calculatorId:row.id})}>Calculate assignment</button>}
     {d.quote&&<><p>{d.deadline?'Proposed sale':'Asking'} price {usd(Number(d.quote))} · Verify before using.</p>
      {!assignment&&!d[house[0]]&&<button onClick={()=>update(house[0],d.quote)}>Model this purchase price</button>}</>}
     {noticeLink(d.source)&&<Link href={d.source}>Open source notice</Link>}
     {field('name','Property address or alias')}{field('source','Listing or notice reference')}
     <div className={css.fields}>{field('zip','California ZIP')}{select('type','Property type',types)}
      {field('deadline','Sale or objection date','date')}{select('stage','Stage',stages)}</div>
     {check('available','I checked availability, bid deadlines and investor eligibility today.')}
     <div className={css.fields}>{field('due','Next follow-up','date')}{field('note','Next action or outcome')}</div>
     <details><summary>{d.attempt===today?'Call logged today':'Log a call'}</summary>
      {check('noContact','Do not contact')}
      {d.noContact!=='yes'&&d.attempt!==today&&<>
       <p>Only log a call you made after checking permission for this purpose, do-not-call lists and local restrictions.</p>
       {field('callRef','Permission and screening reference')}
       <button disabled={!d.callRef?.trim()} onClick={()=>update('attempt',today)}>I made a call today</button>
      </>}
      {d.attempt===today&&<button onClick={()=>update('attempt','')}>Undo today’s log</button>}
      <small>Save the deal to update your count. No call is placed.</small>
     </details>
     {d.stage==='Closed'&&<>
      <h3>Settlement</h3><p>For a resale, include purchase and every expense in costs. For a fee, enter only your collected fee and related expenses.</p>
      <div className={css.fields}>{field('received','Actual proceeds ($)','money')}{field('spent','All actual costs ($)','money')}{field('closed','Closed on','date')}{field('receipt','Settlement reference')}</div>
     </>}
     {controls}
    </>}
   </section>
   {!buyer&&assignment&&<section>
    <h2>Contract assignment</h2>
    <p>You sign as the buyer. Finding a buyer for someone else for a fee can require a broker’s license.</p>
    <div className={css.fields}>
     {field(house[0],'Negotiated seller contract price ($)','money')}
     {field(house[1],'Estimated buyer total ($)','money')}
     {field('assignmentCosts','Direct assignment costs ($)','money')}
    </div>
    {field('comps','Price evidence and dates')}
    {field('evidence','Agreement and legal review reference')}
    {check('signed','I signed as buyer and checked assignment terms, deposit and deadlines.')}
    {check('rights','I verified my right to offer this contract interest with a qualified professional.')}
    {check('approval','I verified required seller consent for this investor, fee disclosures and any release of my obligations.')}
    <small>You may still have to close if the investor backs out. Check court or auction terms separately.</small>
   </section>}
   {!buyer&&!assignment&&<section><h2>Resale assumptions</h2>
    <p>Use closed sales and itemized costs. Enter zero only for known zero costs.</p>
    {field('comps','Comparable sales, sources and dates')}
    <div className={css.fields}>{house.map(k=>field(k,k+(k===house[1]?' to investor':'')+' ($)','money'))}</div>
    {field('evidence','Title, contract and restriction review reference')}
    {check('rights','I confirmed my authority to market and any resale restrictions with a qualified professional.')}
   </section>}
   {row.history.length>0&&<section><h2>Activity</h2>{row.history.map((text,i)=><p key={i}>{text}</p>)}</section>}
  </div>
  <div className={s.stack}>
   {buyer?<section><h2>Contact status</h2><p>{d.consent==='yes'&&!invalid?'Eligible for matching once saved.':'Paused. This investor is excluded from matches.'}</p>
    <p>Pacifica keeps your criteria private to this member. Nothing is sent.</p></section>:<>
   <section className={s.overview}>{assignment?<><div className={s.kicker}>Assignment net · before tax</div>
    <div className={s.total}><strong className={(estimate.net??0)<0?s.loss:''}>{estimate.net===null?'—':usd(estimate.net/100)}</strong></div>
    <dl className={css.metrics}><dt>Gross fee</dt><dd>{estimate.gross===null?'—':usd(estimate.gross/100)}</dd>
     <dt>Buyer total for $5,000 net</dt><dd>{estimate.requiredBuyer===null?'—':usd(estimate.requiredBuyer/100)}</dd></dl>
    </>:<><div className={s.kicker}>Resale estimate · before tax</div>
    <div className={s.total}><strong className={result&&result.net<0?s.loss:''}>{result?usd(result.net):'—'}</strong></div>
    {result?<dl className={css.metrics}><dt>Break-even</dt><dd>{usd(result.base)}</dd>
     <dt>Net at 5% lower resale</dt><dd className={result.risk<0?s.loss:''}>{usd(result.risk)}</dd>
     <dt>Resale for $5,000 net</dt><dd>{usd(result.base+5000)}</dd><dt>Resale for $10,000 net</dt><dd>{usd(result.base+10000)}</dd></dl>:
     <p>Enter the purchase price, buyer price and four costs to see both targets and a downside case.</p>}</>}
    <h3>{blocked?'Buyer review on hold':'Buyer review ready'}</h3>
    <p>{blocked||(['Buyer review','Escrow'].includes(d.stage)?'Review the draft below. Nothing is sent.':'Move to Buyer review to see a private draft.')}</p>
   </section>
   <section><header><h2>Investor matches · {verified.length}</h2><button onClick={()=>investor(newInvestor)}>Add investor</button></header>
    {buyers.length===0&&<p>No verified buyers yet. Add a profile or review a public investor below.</p>}
    {[...verified,...buyers.filter(b=>!verified.includes(b))].map(b=>{
     const reason=matchReason(d,b.data,today);
     return <article key={b.id}><header><h3>{b.data.name}</h3>
      {!reason&&<button aria-pressed={b.id===d.buyer} onClick={()=>update('buyer',b.id)}>{b.id===d.buyer?'Selected':'Select investor'}</button>}</header>
      <p>{reason||'ZIP and type match · Up to '+usd(Number(b.data.budget))}</p></article>
    })}
    {!blocked&&chosen&&['Buyer review','Escrow'].includes(d.stage)&&<>
     <h3>Private draft</h3><p>{chosen.data.channel}</p>
     <textarea aria-label="Buyer draft" readOnly rows={5} onFocus={e=>e.target.select()} value={assignment?'I hold a purchase contract for a '+d.type.toLowerCase()+' in '+d.zip+'. Would you consider an assignment at a total of '+usd(Number(d[house[1]]))+', including an assignment fee of '+usd((estimate.gross||0)/100)+'?':'Hi '+chosen.data.name+', are you still considering '+d.type.toLowerCase()+' properties in '+d.zip+' around '+usd(Number(d[house[1]]))+'? I can share the verified details and terms for your review.'}/>
     <small>Draft only. Save the outcome and next follow-up in this deal.</small>
    </>}
   </section>
   <Directory choose={investor} zip={d.zip}/>
   </>}
  </div>
 </div></fieldset>
}
