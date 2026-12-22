'use client';
import {useState} from 'react';
import {practiceDefaults,studyMiles,studyYears} from '../lib/quote-study';
import type {rateStudy} from '../lib/quote-study-rate';
import styles from './QuotePractice.module.css';

type Rows=ReturnType<typeof rateStudy>;
const money=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
const choices=(items:string[])=>items.map(v=><option key={v} value={v}>{Number(v).toLocaleString('en-US')}</option>);
function amount(row:Rows[number]){
  return row.estimate===null?<span className={styles.gap} title={row.gaps.join(', ')}>Unavailable</span>:money.format(row.estimate);
}
export default function QuoteStudy({initial}:{initial?:Rows}){
  const [rows,setRows]=useState<Rows>(initial??[]);
  const [group,setGroup]=useState('Comparison');
  const [miles,setMiles]=useState(studyMiles[0]);
  const [years,setYears]=useState(studyYears[0]);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState(false);
  async function run(){
    setLoading(true);
    setError(false);
    try{setRows((await import('../lib/quote-study-rate')).rateStudy());}
    catch{setError(true);}
    finally{setLoading(false);}
  }
  const compare=group==='Comparison';
  const visible=rows.filter(r=>r.group===group&&(!compare||(r.fields.annualMiles===miles&&r.fields.yearsLicensed===years)));
  const titles=[...new Set(visible.map(r=>r.fields.bodilyInjury))];
  const priced=rows.filter(r=>r.estimate!==null).length;
  return <section className={styles.practice} aria-label="Practice estimates">
    <header><div><h2>Compare coverage</h2><p>Fictional {practiceDefaults.vehicle} · ZIP 90012 · Local practice</p></div>
      {!rows.length&&<button type="button" onClick={run} disabled={loading}>{loading?'Calculating…':'Run comparisons'}</button>}</header>
    <p>These estimates use the historical Bristol West California rate book 23-763 and estimated vehicle symbols. They are for practice only.</p>
    {error&&<p role="alert">Couldn’t load the rate book. Try again.</p>}
    {rows.length>0&&<>
      <div className={styles.options}>
        <label>Compare<select value={group} onChange={e=>setGroup(e.target.value)}>
          {[...new Set(rows.map(r=>r.group))].map(g=><option value={g} key={g}>{g==='Comparison'?'Liability vs. added coverage':g}</option>)}
        </select></label>
        {compare&&<><label>Annual miles<select value={miles} onChange={e=>setMiles(e.target.value)}>{choices(studyMiles)}</select></label>
          <label>Years licensed<select value={years} onChange={e=>setYears(e.target.value)}>{choices(studyYears)}</select></label></>}
      </div>
      {compare?<><p>Six months · $50,000 property damage · $500 each for comprehensive and collision when added</p>
        <table><thead><tr><th>Bodily injury</th><th>Liability only</th><th>With comp &amp; collision</th><th>Added cost</th></tr></thead>
          <tbody>{titles.map(limit=>{
            const [liability,physical]=visible.filter(r=>r.fields.bodilyInjury===limit);
            return <tr key={limit}><th scope="row">{limit}</th><td>{amount(liability)}</td><td>{amount(physical)}</td>
              <td>{liability.estimate===null||physical.estimate===null?'—':money.format(physical.estimate-liability.estimate)}</td></tr>;
          })}</tbody>
        </table></>:<>
        <p>Each variation starts from the baseline below. Uninsured injury tests raise liability limits when needed. Deductibles show comprehensive first.</p>
        <table><thead><tr><th>{group}</th><th>Bodily injury</th><th>Term</th><th>Local estimate</th></tr></thead>
        <tbody>{visible.map(row=><tr key={row.title}><th scope="row">{row.title}</th><td>{row.fields.bodilyInjury}</td>
          <td>{row.fields.term}</td><td>{amount(row)}</td></tr>)}</tbody></table></>}
      <div role="status"><strong>{priced} of {rows.length} scenarios priced</strong>
        <p>{rows.length-priced} include an option this rate book can’t price. Incomplete totals are hidden.</p></div>
      <details><summary>Practice baseline and limits</summary>
        <p>Single · Age {practiceDefaults.driverAge} · First licensed at {practiceDefaults.firstLicensed} · Zero points · 9,000 miles per year · 3 miles one way to work</p>
        <p>Six months with $100,000 / $300,000 bodily injury, $50,000 property damage and $500 deductibles. No uninsured injury, medical payments or towing in the baseline.</p>
        <p>The local rater uses annual mileage and vehicle use. One-way distance is tested separately on the form. Changing it alone leaves the estimate unchanged.</p>
      </details>
    </>}
  </section>;
}
