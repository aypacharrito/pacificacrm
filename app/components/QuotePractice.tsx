'use client';
import {useState} from 'react';
import {practiceLabels, practiceMatrix, practicePlan, quoteRoutes, scenarios} from '../lib/quote-practice';
import styles from './QuotePractice.module.css';
import QuoteStudy from './QuoteStudy';
import {practiceDefaults} from '../lib/quote-study';

export default function QuotePractice(){
  const [program,setProgram]=useState('mercury');
  const [scenario,setScenario]=useState(0);
  const [report,setReport]=useState<ReturnType<typeof practiceMatrix>>([]);
  const row=practicePlan(program,scenario);
  const passed=report.filter(r=>r.passed).length;
  return <><section className={styles.practice} aria-label="Auto quote practice">
    <header><div><h2>Auto quote practice</h2><p>Fictional {practiceDefaults.vehicle} · California · 6 months</p></div>
      <button type="button" onClick={()=>setReport(practiceMatrix())}>Run all checks</button></header>
    <div className={styles.options}>
      <label>Program<select value={program} onChange={e=>setProgram(e.target.value)}>
        {quoteRoutes.map(r=><optgroup label={r.name} key={r.name}>{r.programs.map(p=>
          <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>)}
      </select></label>
      <label>Change from baseline<select value={scenario} onChange={e=>setScenario(Number(e.target.value))}>
        {scenarios.map((s,i)=><option key={s.name} value={i}>{s.name}</option>)}
      </select></label>
    </div>
    <p>{row.program.via} · {row.program.name}</p>
    <table><thead><tr><th>Coverage</th><th>Worksheet</th><th>Cove replay</th></tr></thead>
      <tbody>{row.checked.map(f=><tr key={f.key} data-changed={f.changed}><th scope="row">{practiceLabels[f.key]}</th>
        <td>{f.expected}</td><td>{f.matched?f.actual:'Check mapping'}</td></tr>)}</tbody>
    </table>
    <div role="status">{report.length>0?<><strong>{passed} of {report.length} comparisons passed</strong>
      <div className={styles.tally}>{quoteRoutes.map(route=>{
        const rows=report.filter(r=>r.program.route===route.name);
        return <span key={route.name}>{route.name} <b>{rows.filter(r=>r.passed).length}/{rows.length}</b></span>;
      })}</div>
      {report.filter(r=>!r.passed).map(r=><p key={r.program.id+r.scenario}>{r.program.name} · {r.scenario} needs review</p>)}
    </>:<strong>{row.passed?'All five fields match':'Check the highlighted values'}</strong>}</div>
    <p>Local rehearsal only. No carrier connection, live price or change to your saved quote.</p>
  </section><QuoteStudy/></>;
}
