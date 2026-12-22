'use client';
import Icon from './Icon';
import {useDeveloperTools} from './DeveloperTools';
import {useRef,useState} from 'react';
import type {AssignmentInputs} from '../lib/assignment';
import {diagnostics,fromScan,house,market,routeBot,savedOutcome,type Inputs} from '../lib/cove-paper';
import {scanBooks,type Scan} from '../lib/paper-scan';
import {Bars,History,QuoteTable,stamp,usd} from './PaperResults';
import css from './InstagramWorkspace.module.css';
import s from './PaperDesk.module.css';
import AssignmentCalculator from './AssignmentCalculator';
import InvestmentCalculator from './InvestmentCalculator';
import PropertyDesk from './PropertyDesk';
import TenPaperLab from './TenPaperLab';
import TradingWorkspace from './TradingWorkspace';
import ArbitrageWorkspace from './ArbitrageWorkspace';

type Props=React.ComponentProps<typeof TradingWorkspace>&{propertyFirst:boolean;storage?:string};
type PropertyScenario={
 assignmentKey:string;rentalKey:string;name:string;quote:string;rentalPrice:string;
 assignmentSeed?:AssignmentInputs;rentalSeed?:Inputs;
};
const assignmentTab='Assignment calculator';

export default function PaperDesk(props:Props){
 const developerTools=useDeveloperTools();
 const tabs=props.propertyFirst?['Houses & prospects',assignmentTab,'Resale','Market bots','Service offers']:['Market bots','10 paper bots','Manual journal'];
 const [tab,pick]=useState(tabs[0]);
 const [scenario,loadHome]=useState<PropertyScenario>();
 const [rental,showRental]=useState(false);
 const assignments=useRef(new Map<string,AssignmentInputs>());
 const rentals=useRef(new Map<string,Inputs>());
 const assignmentKey=scenario?.assignmentKey||'general';
 const rentalKey=scenario?.rentalKey||'general';
 const desk=useRef<HTMLDivElement>(null);
 function selectTab(name:string){pick(name);showRental(false);if(desk.current)desk.current.scrollTop=0}
 function selectCalculator(nextRental:boolean){showRental(nextRental);if(desk.current)desk.current.scrollTop=0}
 function calculate(d:Inputs){
  const assignmentKey=JSON.stringify(d.origin?['source',d.origin]:d.calculatorId?['record',d.calculatorId]:['property',d.name,d.zip,d.source]);
  const rentalPrice=d[house[0]]||d.quote||'';
  const rentalKey=JSON.stringify([assignmentKey,rentalPrice]);
  loadHome({assignmentKey,rentalKey,name:d.name,quote:d.quote||'',rentalPrice,
   assignmentSeed:assignments.current.get(assignmentKey)??(d.strategy==='Assignment'?{seller:d['Purchase price']||'',buyer:d['Expected resale']||'',costs:d.assignmentCosts||'',target:'5000'}:undefined),rentalSeed:rentals.current.get(rentalKey)});
  selectTab(assignmentTab);
 }
 const [check,test]=useState<{at:number;rows:ReturnType<typeof diagnostics>}>();
 const legacy={...props,records:props.records.filter(r=>!r.data.lab)};
 const passed=check?.rows.filter(x=>x.ok).length;
 return <div ref={desk} className={css.page+' '+s.desk}>
  <header>
   <div className={css.segment} style={{flexWrap:'wrap'}}>{tabs.map(t=><button key={t} aria-pressed={tab===t} onClick={()=>selectTab(t)}>{t}</button>)}</div>
   {developerTools&&<div className={s.check}>
    {check&&<span role="status" className={passed===check.rows.length?s.gain:s.loss}>{passed}/{check.rows.length} passed · {stamp(check.at)}</span>}
    <button onClick={()=>test({at:Date.now(),rows:diagnostics()})}>Run local checks</button>
   </div>}
  </header>
  {developerTools&&check&&<div className={s.tests}>
   {check.rows.map(r=><span key={r.name}><b className={r.ok?s.gain:s.loss}>{r.ok?<Icon name="check" size={16} inline/>:<Icon name="close" size={16} inline/>}</b> {r.name}</span>)}
   <span>Test inputs only · feeds and storage excluded</span>
  </div>}
  <div hidden={tab!==tabs.at(-1)}>{props.propertyFirst?<ArbitrageWorkspace {...legacy}/>:<TradingWorkspace {...legacy}/>}</div>
  {!props.propertyFirst&&<div hidden={tab!=='10 paper bots'}><TenPaperLab/></div>}
  {props.propertyFirst&&<>
   <div hidden={tab!==tabs[0]}><PropertyDesk calculate={calculate}/></div>
   <div hidden={tab!==assignmentTab||rental}><AssignmentCalculator key={assignmentKey} home={scenario}
    seed={scenario?.assignmentSeed} back={()=>selectTab(tabs[0])}
    openRental={()=>selectCalculator(true)} remember={data=>assignments.current.set(assignmentKey,data)}/></div>
   <div hidden={tab!==assignmentTab||!rental}><InvestmentCalculator key={rentalKey}
    home={scenario&&{name:scenario.name,price:scenario.rentalPrice}} seed={scenario?.rentalSeed}
    back={()=>selectTab(tabs[0])} openAssignment={()=>selectCalculator(false)}
    remember={data=>rentals.current.set(rentalKey,data)}/></div>
  </>}
  {tabs.slice(0,-1).filter(t=>t!=='10 paper bots'&&t!=='Houses & prospects'&&t!==assignmentTab).map(t=><div key={t} hidden={tab!==t}><Lab {...props} property={t==='Resale'}/></div>)}
 </div>
}

type Attempt={at:number;scan?:Scan;error?:string};
function Lab({property,records,save,storage=''}:Props&{property:boolean}){
 const developerTools=useDeveloperTools();
 const lab=property?'resale-v1':'pair-v1';
 const fields=property?house:market;
 const [row,set]=useState<Inputs>({});
 const [busy,wait]=useState(''),[status,say]=useState('');
 const [manual,mode]=useState(property);
 const [attempt,report]=useState<Attempt>();
 const [fee,setFee]=useState('0.4'),[slip,setSlip]=useState('0.05');
 const [question,ask]=useState('');
 const [savedScan,markSaved]=useState<Scan>();
 const [showPrompt,toggle]=useState(false);
 const top=useRef<HTMLDivElement>(null);
 const scan=attempt?.scan;
 const current=manual?row:scan?fromScan(scan):{};
 const result=savedOutcome(property,current);
 const focus=property?null:routeBot(question);
 const history=records.filter(r=>r.data.lab===lab);
 const ready=result&&current.name?.trim()&&current.source?.trim();
 const problem=!manual&&attempt?.error;
 const riskName=property?'5% lower resale':'missed sell';
 const prompt=[
  property?'Review this property resale estimate using dated closed comps. Check repairs, financing, holding time and exit costs.':
   'Audit a paper-only cross-venue spread. Check timestamps, depth, fees, slippage and the missed-leg unwind.',
  result?'Current estimate '+usd(result.net)+', '+riskName+' '+usd(result.risk)+'.':'No usable estimate yet. '+(problem||'List missing evidence.'),
  'Identify the biggest uncertainty. Propose one improvement with a baseline, a measurable pass/fail test and a reason to reject it. No orders or outreach.'
 ].join(' ');

 async function runScan(){
  if(busy)return;
  wait('scan');say('');report(undefined);
  try{
   if(![fee,slip].every(x=>/^\d+(\.\d+)?$/.test(x)))throw Error('Enter both cost percentages.');
   const next=await scanBooks(Number(fee),Number(slip));
   report({at:next.at,scan:next});
  }catch(e){report({at:Date.now(),error:e instanceof Error?e.message:'Quote check failed.'})}
  finally{wait('')}
 }

 function input(key:string,label:string,placeholder=''){
  return <label key={key}>{label}<input data-cove-field={label} maxLength={200} inputMode={fields.includes(key)?'decimal':'text'}
   placeholder={placeholder} value={row[key]||''} onChange={e=>{set({...row,[key]:e.target.value});say('')}}/></label>
 }

 async function record(){
  if(!result||!ready||busy)return;
  wait('save');
  try{
   await save({...current,lab,question,bot:property?'':focus||'Both',summary:'Net '+usd(result.net)+' · '+riskName+' '+usd(result.risk)});
   if(!manual)markSaved(scan);
   say('Saved to this workspace.');
  }catch{say('Save unconfirmed. Check the journal before retrying.')}
  finally{wait('')}
 }

 function load(data:Inputs){
  const copy=Object.fromEntries(['name','source',...fields].map(f=>[f,data[f]||'']));
  set(copy);ask(data.question||'');mode(true);
  say(data.snapshot?'Copied into manual mode. Both manual scenarios use the entered total costs.':'Loaded for comparison.');
  top.current?.scrollIntoView?.({block:'start'});
 }

 const headline=busy==='scan'?'Reading both books…':problem?problem.startsWith('Skipped')?'Scan skipped':'Scan failed':
  !result?property?'Estimate a resale':manual?'Enter both quotes':'Ready to scan':
  property?result.net===0?'At break-even':result.net<0?'Below break-even':result.risk<=0?'Sensitive to resale price':'Positive in both scenarios':
  result.net<=0?'Skip · no net edge':'Positive paper spread';
 return <div className={css.grid} ref={top}>
  <div className={s.stack}>
   <section className={s.overview} aria-live="polite">
    <header>
     <div className={s.kicker}><i className={problem?s.loss:result?s.gain:''}/>{property?'Property resale':manual?'Manual simulation':scan?'BTC/USD · Paper snapshot':'BTC/USD · Paper only'}</div>
     <span className={s.subtle}>{!manual&&attempt?stamp(attempt.at):'On demand'}</span>
    </header>
    <h2>{headline}</h2>
    {result?<><div className={s.total}><strong className={result.net>0?s.gain:result.net<0?s.loss:''}>{usd(result.net)}</strong>
     <span>{property?'Estimated net before taxes':'Modeled net after costs'}</span></div>
     {property&&<p>Break-even resale {usd(result.base)} · {current.name||'Untitled property'}</p>}
     {!manual&&scan&&<p>{current.name} · {usd(scan.paths[0].buy.ask*scan.paths[0].units)} simulated</p>}
     <Bars property={property} result={result} focus={focus}/>
     {!manual&&scan&&<><QuoteTable scan={scan}/><small>{current.source}</small></>}
     <p>{property?'Verify the comparable sales and repair bids before relying on this estimate.':
      'Missed sell assumes an immediate resale at the emergency bid. No orders placed.'}</p>
     <button className={css.primary} disabled={!!busy||!ready||status.startsWith('Saved')||(!manual&&scan===savedScan)} onClick={()=>void record()}>
      {busy==='save'?'Saving…':property?'Save property':result.net<=0?'Save skipped setup':'Save paper pair'}
     </button>
     {!ready&&<small>Include a name and dated source to save.</small>}
    </>:<>
     <p>{problem||(manual?'Complete all six amounts. Use positive prices and units, digits and a decimal point only. Enter 0 only for known zero costs.':
      'Compare two public order books, subtract modeled costs and test a missed sell. Run a scan to fetch quotes.')}</p>
     <div className={s.steps}>
      {(property?['Purchase + costs','Break-even','5% downside']:['Both venues','Spread after costs','Missed sell']).map((x,i)=>
       <div key={x}><b>0{i+1}</b><span>{x}</span></div>)}
     </div>
    </>}
    {status&&<p role="status">{status}</p>}
   </section>
   <History records={history} property={property} load={load} busy={!!busy} storage={storage}/>
  </div>
  <div className={s.stack}>
   <section>
    <header><h2>{property?'Deal inputs':'Cove 1.0 · Paper bots'}</h2>
    {manual&&<button disabled={!!busy} onClick={()=>{set({});ask('');say('')}}>Clear</button>}</header>
    <fieldset disabled={!!busy}>
     {!property&&<div className={css.segment}>{['Public books','Enter quotes'].map((t,i)=>
      <button key={t} aria-pressed={manual===!!i} onClick={()=>{mode(!!i);say('')}}>{t}</button>)}</div>}
     {manual?<>
      {input('name',property?'Property alias and city':'Symbol · buy venue → sell venue')}
      {input('source',property?'Closed comps, source and date':'Quote sources and timestamp')}
      <div className={css.fields}>{fields.map(f=>input(f,f,'0.00'))}</div>
      <small>{property?'Use total USD costs across the holding period.':'Use simultaneous USD quotes for one asset and sufficient depth. Both scenarios use the same total fees and slippage.'} Keep private details out.</small>
     </>:<>
      <p>Coinbase and Bitstamp · up to $100 simulated per direction. Pre-funded venues assumed.</p>
      <div className={css.fields}>
       <label>Fee per leg (%)<input value={fee} maxLength={10} inputMode="decimal" onChange={e=>{setFee(e.target.value);report(undefined);say('')}}/></label>
       <label>Slippage per leg (%)<input value={slip} maxLength={10} inputMode="decimal" onChange={e=>{setSlip(e.target.value);report(undefined);say('')}}/></label>
      </div>
      <small>Illustrative rates. Replace with your assumptions. Quotes must be within 5 seconds of each other and at most 30 seconds old.</small>
      <button className={css.primary} onClick={()=>void runScan()}>{busy==='scan'?'Scanning…':'Scan BTC/USD'}</button>
     </>}
     {!property&&<><label>Cove1 focus<input value={question} maxLength={200} placeholder="What if one leg fails?" onChange={e=>ask(e.target.value)}/></label>
      <small>{developerTools&&<>Local routing · {focus?focus+' first':'Both bots'}. </>}Calculations use fixed rules.</small></>}
    </fieldset>
   </section>
   <section>
    <header><h2>Improve the next run</h2><button aria-expanded={showPrompt} onClick={()=>toggle(!showPrompt)}>{showPrompt?'Hide prompt':'Review prompt'}</button></header>
    {showPrompt?<textarea aria-label="Improvement prompt" rows={7} readOnly value={prompt} onFocus={e=>e.target.select()}/>:
     <p>{property?'Test which costs could erase your margin. Track leads in Houses & prospects.':'Challenge the assumptions behind a spread or a skipped scan.'}</p>}
   </section>
  </div>
 </div>
}
