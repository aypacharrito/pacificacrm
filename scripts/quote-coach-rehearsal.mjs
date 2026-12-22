// Offline only. Teach two different fictional forms and replay each with fresh pages.
// No browser session, customer input, portal URLs or production lesson store.
import {readFileSync} from 'node:fs';
import {strict as assert} from 'node:assert';
import {JSDOM} from 'jsdom';
import {createQuoteCoach} from '../desktop/quote-lessons.mjs';
import {practiceKeys} from '../app/lib/quote-practice.ts';
import {studyCases} from '../app/lib/quote-study.ts';
import {coverageChoices,ratingChoices,newWorksheet,worksheetFields} from '../app/lib/auto-worksheet.ts';
import {localQuoteMappings} from '../app/lib/quote-field-lookup.ts';
import {rateWorksheet} from '../app/lib/auto-rater.ts';
import {cleanCarrierQuote,MAX_MORE_RUNS,VARIANT_KEYS} from '../app/lib/cove-carrier-quote.ts';
import {sourceVehicles,linkedDriver,attachVehicle} from '../app/lib/quote-source.ts';

const preload=readFileSync(new URL('../desktop/carrier-preload.cjs',import.meta.url),'utf8');
const layouts=[
  {id:'mercury',labels:['Bodily injury liability','Property damage','Uninsured motorist bodily injury','Comprehensive deductible','Collision deductible']},
  {id:'national-general',labels:['BI','PD','UMBI','Other than collision deductible','Collision']}
];
const fixture={id:90,name:'Fictional Policyholder',licenseNumber:'DO-NOT-COPY',importedFields:{
  'vehicles[0].makeModel':'Example SUV','vehicles[0].vin':'Z'.repeat(17),
  'Vehicle 2':'2021 BMW 330i','Vehicle 2 VIN':'B'.repeat(17),
  'drivers[0].name':'Fictional Driver','drivers[0].licenseNumber':'SAMPLE1','drivers[0].licenseState':'CA','drivers[0].dateOfBirth':'2004-06-15'
}};
const person={...newWorksheet(),name:'Fictional Driver'};
const choices=sourceVehicles(fixture).filter(x=>/\bBMW\b/.test(x.vehicle));
assert.equal(choices.length,1);
const profile={...attachVehicle(person,choices[0]),...linkedDriver(fixture,person),
  state:'CA',zip:'90012',city:'Example',street:'1 Fictional Street',effectiveDate:'2027-01-01',
  priorBodilyInjury:coverageChoices.bodilyInjury[1]};
assert.equal(profile.licenseNumber,'SAMPLE1');
const lessons=[];
const store={available:()=>true,add:x=>lessons.push(structuredClone(x)),list:id=>lessons.filter(l=>l.carrier===id),map:()=>null};
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const keys=[...practiceKeys,'medicalPayments','towing','annualMiles','commuteMiles','yearsLicensed','maritalStatus','vehicleUse'];
const options={...coverageChoices,...ratingChoices};
async function run(layout,fields,conflict=false) {
  const carrier=layout.id, page=carrier+'.invalid/limits';
  const labels=[...layout.labels,'Medical payments','Towing',layout===layouts[0]?'Annual miles':'Annual mileage',
    layout===layouts[0]?'One-way commute miles':'Miles to work one way','Years licensed','Marital status','Vehicle use'];
  const controls=keys.map((key,i)=>{
    const attrs=' id="f'+i+'" aria-label="'+labels[i]+'"';
    if(!options[key])return '<input type="text" required'+attrs+'>';
    const optional=options[key][0]==='Not requested';
    return '<select '+(optional?'':'required')+attrs+'><option value="">Choose</option>'+
      options[key].filter(x=>x!=='Not requested').map(x=>'<option>'+x+'</option>').join('')+'</select>';
  });
  if(layout===layouts[1]) controls.reverse();
  const {window}=new JSDOM('<!doctype html><main>'+controls.join('')+
     '<button id="next">Get quote</button><button id="finish">Bind</button></main>',{runScripts:'outside-only',url:'https://'+page});
  try {
    const doc=window.document,handlers={},clicked=[];
    const coach=createQuoteCoach({store,send:(_,ch,value)=>handlers[ch]?.({},structuredClone(value))});
    const tab={};
    let learned=0,stop=false;
    window.CSS={escape:v=>v};
    window.Element.prototype.getBoundingClientRect=()=>({width:110,height:24});
    window.require=()=>({ipcRenderer:{on:(ch,f)=>{handlers[ch]=f},send:(ch,data)=>{
      if(ch!=='pacifica:carrier-quote'||data.type!=='filled')return;
      coach.observe('fixture',{...data,unknown:(data.unknown??[]).map(x=>({...x,page}))});
      if(data.waiting){
        const pending=coach.status('fixture',carrier).unknown;
        learned+=coach.learn('fixture',localQuoteMappings(pending),tab,page);
      }
      if(data.pending)stop=true;
    }}});
    window.eval(preload);
    const inputs=keys.map((_,i)=>doc.getElementById('f'+i));
    if(conflict)inputs[4].value='$2,500';
    for (const button of doc.querySelectorAll('button'))button.addEventListener('click',()=>clicked.push(button.id));
    coach.fill('fixture',carrier,fields,true,tab,page);
    const until=Date.now()+6500;
    while(!clicked.length&&!stop&&Date.now()<until)await delay(35);
    assert.deepEqual(clicked,conflict?[]:['next']);
    if(conflict){assert.ok(stop);assert.equal(inputs[4].value,'$2,500');return {blocked:true};}
    for (const [i,key] of keys.entries())assert.equal(inputs[i].value,fields[key]==='Not requested'?'':fields[key],key);
    const rated=rateWorksheet(worksheetFields(fields));
    const gaps=rated.lines.filter(line=>line.premium===null).map(line=>line.key);
    assert.ok(rated.total>0&&rated.termMonths===Number.parseInt(fields.term));
    return {learned,gaps,estimate:gaps.length?null:rated.total};
  } finally {window.close();}
}
// Split at the same carrier limit as production. No applicant changes inside a queue.
const cases=studyCases().map(({fields,group,title})=>({group,title,fields,layouts:[]}));
const batches=[];
for(const row of cases){
  const key=JSON.stringify(Object.entries(row.fields).filter(([k])=>!VARIANT_KEYS.includes(k)));
  const last=batches.at(-1);
  if(last?.key===key&&last.rows.length<=MAX_MORE_RUNS)last.rows.push(row);
  else batches.push({key,rows:[row]});
}
for(const layout of layouts){
  const jobs=batches.flatMap(({rows})=>{
    const {error,quote}=cleanCarrierQuote({carrier:layout.id,fields:{...profile,...rows[0].fields},
      more:rows.slice(1).map(r=>({carrier:layout.id,...r.fields}))},layouts);
    assert.equal(error,'');
    const batch=[quote,...quote.more];
    assert.equal(batch.length,rows.length);
    return batch.map(({fields},i)=>{
      for(const key of ['name','licenseNumber','vin','vehicle'])assert.equal(fields[key],profile[key]);
      for(const [key,value] of Object.entries(rows[i].fields))assert.equal(fields[key],value,key);
      return {row:rows[i],fields};
    });
  });
  async function replay({row,fields},first){
    const result=await run(layout,fields);
    assert.equal(result.learned,first?keys.length:0);
    if(row.layouts.length)assert.equal(row.estimate,result.estimate);
    row.estimate=result.estimate;
    row.gaps=result.gaps;
    row.layouts.push(layout.id);
  }
  await replay(jobs[0],true);
  for(let i=1;i<jobs.length;i+=6)await Promise.all(jobs.slice(i,i+6).map(job=>replay(job,false)));
  assert.ok((await run(layout,jobs[1].fields,true)).blocked);
}
assert.equal(lessons.length,layouts.length);
assert.ok(lessons.every(l=>l.steps.length===keys.length&&l.steps.every(s=>keys.includes(s.key))));
for(const word of [profile.licenseNumber,profile.vin,profile.name,profile.street,profile.dateOfBirth])assert.ok(!JSON.stringify(lessons).includes(word));
console.log(JSON.stringify({stage:'Synthetic form rehearsal',pricing:'Historical Coast National CA 23-763, ZIP 90012, estimated symbols. No carrier offers.',
  liveQuotes:0,externalActions:0,checksPerForm:keys.length,replays:cases.length*layouts.length,
  batchesPerLayout:batches.length,conflictingAnswersStopped:layouts.length,cases,
  lessons:lessons.map(l=>({layout:l.carrier,fields:l.steps.map(({key,label,kind})=>({key,label,kind}))}))},null,2));
