'use client';
import {useState,type FormEvent} from 'react';
import {taxWorksheet,type Filing,type TaxDraft} from '../lib/tax-preparation';
import type {CaseAction,ClientCase,CaseFile} from '../lib/client-cases';
import {money,cents} from '../lib/client-balances';
import {printPage} from './ClientBalance';

export function TaxWorksheet({client,m,save,open,busy}:{client:string;m:ClientCase;save:(a:CaseAction)=>Promise<boolean>;open:(f:CaseFile)=>void;busy:boolean}){
 const [editing,edit]=useState(false),[error,warn]=useState('');
 const year=m.year!,w2=m.files.filter(f=>f.kind==='W-2'),sources=w2.map(f=>f.id);
 if(m.files.some(f=>f.kind==='1099'))return <div className="case-group"><b>Preparer review required</b><small>This return includes a 1099. Use professional filing software to account for all income.</small></div>;
 const result=m.draft&&taxWorksheet(year,m.draft,sources);
 const usd=(n:number)=>money(n*100);
 const rows:[string,number][]=result?[
  ['W-2 wages',result.wages],['Standard deduction',result.deduction],['Taxable income',result.taxable],
  ['Federal income tax',result.tax],['Federal withholding',result.withheld],
  [result.due?'Estimated amount due to IRS':'Estimated refund',result.due||result.refund]
 ]:[];
 const scope='U.S. residents all year, under 65, not blind or claimable as dependents. Only ordinary W-2 wages, no dependents, credits, other income, adjustments, extra deductions, special taxes or other payments. Standard deduction. Federal only.';
 async function calculate(e:FormEvent<HTMLFormElement>){
  e.preventDefault();warn('');
  const f=new FormData(e.currentTarget);
  const draft:TaxDraft={filing:f.get('filing') as Filing,confirmed:f.has('confirm'),updated:'',w2:sources.map(source=>({source,wages:cents(String(f.get('w'+source))),withheld:cents(String(f.get('h'+source)))}))};
  if(!taxWorksheet(year,draft,sources))return warn('Check each W-2. This worksheet covers wages of at least $35,000 and taxable income of $5,000 to $99,999. Refer other returns for preparer review.');
  if(await save({action:'tax',draft}))edit(false);
 }
 function print(){
  if(!result||!m.draft)return;
  const body=['DRAFT FOR REVIEW • NOT FOR FILING',client,year+' Form 1040 · '+m.draft.filing,'',...rows.map(([name,n])=>name+'    '+usd(n)),'','Sources',...m.draft.w2.map(w=>w2.find(f=>f.id===w.source)?.name+' · Box 1 '+money(w.wages)+' · Box 2 '+money(w.withheld)),'','IRS Publication 1040 · '+year+' Tax Table',scope,'Verify all amounts in professional tax software. No return has been submitted.'].join('\n');
  if(!printPage('Federal worksheet',body))warn('Allow the print window to see the draft.');
 }
 return <div className="case-group">
  <div className="case-line"><b>Federal worksheet · {year}</b>{!!w2.length&&!editing&&<button onClick={()=>edit(true)}>{result?'Edit wages':'Enter wages'}</button>}</div>
  {!w2.length?<small>Add a W-2 under Files to begin. Use tasks to track missing documents.</small>:!result&&!editing?<small>{m.draft?'Documents changed. Review each W-2 again.':'W-2 income only · Single or married filing jointly'}</small>:null}
  {editing&&<form className="case-editor" onSubmit={calculate}>
   <label>Filing status<select name="filing" defaultValue={m.draft?.filing||''} required><option disabled value="">Select status</option><option>Single</option><option>Married filing jointly</option></select></label>
   {w2.map(file=>{
    const prior=m.draft?.w2.find(w=>w.source===file.id);
    return <div key={file.id}><b>{file.name}</b>
     <label>Box 1 · Wages ($)<input required type="number" min="0.01" step="0.01" name={'w'+file.id} defaultValue={prior&&prior.wages/100}/></label>
     <label>Box 2 · Federal tax withheld ($)<input required type="number" min="0" step="0.01" name={'h'+file.id} defaultValue={prior&&prior.withheld/100}/></label></div>
   })}
   <small>{scope}</small>
   <label><input type="checkbox" name="confirm" required/> I checked the documents and confirmed all these conditions.</label>
   <div className="case-line"><button type="button" onClick={()=>{edit(false);warn('')}}>Cancel</button><button className="case-save" disabled={busy}>Calculate draft</button></div>
  </form>}
  {error&&<p role="alert">{error}</p>}
  {!editing&&result&&<>
   <small>Draft · {m.draft?.filing} · Preparer review required</small>
   {rows.map(([name,n])=><div className="case-line" key={name}><span>{name}</span><b>{usd(n)}</b></div>)}
   {w2.map(f=><button key={f.id} onClick={()=>open(f)}>Source · {f.name}</button>)}
   <div className="case-line"><a href={year===2025?'https://www.irs.gov/pub/irs-prior/p1040--2025.pdf':'https://www.irs.gov/pub/irs-pdf/p1040.pdf'} target="_blank" rel="noreferrer">IRS tax table</a><button onClick={print}>Print review draft</button></div>
   <small>Federal estimate only. Verify in filing software. No electronic submission.</small>
  </>}
 </div>
}
