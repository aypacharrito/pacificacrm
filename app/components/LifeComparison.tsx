'use client';
import {useRef,useState} from 'react';
import {emptyOffer,type LifeFields,type LifeOffer} from '../lib/auto-worksheet';
import type {compareLifeRates} from '../lib/life-rates';
import styles from './CarrierWorkspace.module.css';

const usd=(amount:number)=>amount.toLocaleString('en-US',{style:'currency',currency:'USD'});
export default function LifeComparison({life,offers,onOffers,busy}:{life:LifeFields;offers:LifeOffer[];onOffers:(rows:LifeOffer[])=>void;busy:boolean}){
  const fingerprint=JSON.stringify(life),sequence=useRef(0);
  const [lookup,setLookup]=useState<{key:string;message:string;pending?:boolean;rates?:ReturnType<typeof compareLifeRates>['results']}>({key:'',message:''});
  const result=lookup.key===fingerprint?lookup:null;
  async function check(){
    const seq=++sequence.current;setLookup({key:fingerprint,message:'Checking approved rates…',pending:true});
    try{
      const response=await fetch('/api/quotes/status',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({life})});
      const data=await response.json();
      if(!response.ok)throw Error(data.error||'The rate table is unavailable.');
      if(seq!==sequence.current)return;
      const message=data.status==='matched'?'Matching rates from approved carrier tables. Eligibility is subject to underwriting.'
        :data.status==='incomplete'?(!life.birthDate?'Enter the date of birth to check approved rates. An estimated age can be saved with this draft.':'Complete the coverage details, including underwriting class, before checking rates.')
        :'No approved rate matches these details. No premium was calculated.';
      setLookup({key:fingerprint,message,rates:data.results});
    }catch(error){if(seq===sequence.current)setLookup({key:fingerprint,message:error instanceof Error?error.message:'Rates are unavailable.'});}
  }
  const update=(index:number,key:keyof LifeOffer,value:string)=>onOffers(offers.map((r,i)=>i===index?{...r,[key]:value}:r));
  return <>
    <fieldset disabled={busy}><legend>Compare life rates</legend>
      <p>Check the requested coverage against Pacifica’s approved carrier rate tables.</p>
      <button type="button" className={styles.saveQuote} disabled={result?.pending} onClick={()=>void check()}>Check rates</button>
      <p role="status">{result?.message||'No rate has been calculated for these details.'}</p>
      {result?.rates?.map((r,i)=><article key={i}><h3>{r.carrier} · {r.plan}</h3><p><b>{usd(r.monthlyCents/100)} / month</b> for {usd(r.face)} of coverage</p>
        <p>{r.tier} · {r.assumption}</p><small>{r.reference} · Rate valid through {r.through}</small>
        <button type="button" disabled={offers.length>=8||offers.some(o=>o.reference===r.reference&&o.carrier===r.carrier&&o.plan===r.plan&&o.coverage===String(r.face)&&o.premium===(r.monthlyCents/100).toFixed(2))}
          onClick={()=>onOffers([...offers,{carrier:r.carrier,plan:r.plan,coverage:String(r.face),premium:(r.monthlyCents/100).toFixed(2),frequency:'Monthly',quotedOn:new Date().toISOString().slice(0,10),reference:r.reference}])}>Keep this rate</button>
      </article>)}
    </fieldset>
    <fieldset disabled={busy}><legend>Recorded carrier quotes</legend>
      <p>Keep a dated rate or enter an offer from a carrier illustration. Recheck the source if the insured or coverage changes.</p>
      {offers.map((o,i)=><section key={i} aria-label={'Carrier quote '+(i+1)}><h3>{o.carrier||'Carrier quote '+(i+1)}</h3><div className={styles.fieldPairs}>
        {([['carrier','Carrier'],['plan','Plan'],['coverage','Quoted coverage ($)'],['premium','Quoted premium ($)'],['quotedOn','Quote date'],['reference','Rate sheet or illustration reference']] as const).map(([key,label])=>
          <label key={key}>{label}<input aria-label={label} type={key==='quotedOn'?'date':'text'} inputMode={key==='premium'?'decimal':key==='coverage'?'numeric':undefined} maxLength={150} value={o[key]} onChange={e=>update(i,key,e.target.value)}/></label>)}
        <label>Payment frequency<select value={o.frequency} onChange={e=>update(i,'frequency',e.target.value)}>{['Monthly','Quarterly','Semiannual','Annual'].map(x=><option key={x}>{x}</option>)}</select></label>
      </div>{Number(o.premium)>0&&<p>Annualized cost <b>{usd(Number(o.premium)*({Monthly:12,Quarterly:4,Semiannual:2,Annual:1}[o.frequency]||1))}</b></p>}
      <button type="button" onClick={()=>onOffers(offers.filter((_,index)=>index!==i))}>Remove quote</button></section>)}
      <button type="button" className={styles.saveQuote} disabled={offers.length>=8} onClick={()=>onOffers([...offers,{...emptyOffer,quotedOn:new Date().toISOString().slice(0,10)}])}>Add carrier quote</button>
    </fieldset>
  </>;
}
