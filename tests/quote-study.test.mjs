import test from 'node:test';
import assert from 'node:assert/strict';
import {newWorksheet,worksheetFields,coverageChoices,ratingChoices} from '../app/lib/auto-worksheet.ts';
import {practiceDefaults,studyCases,studyYears} from '../app/lib/quote-study.ts';
import {rateStudy} from '../app/lib/quote-study-rate.ts';
import {localQuoteMappings} from '../app/lib/quote-field-lookup.ts';
import {attachVehicle,sourceVehicles,stageRequestedVehicle} from '../app/lib/quote-source.ts';
import {requestedVehicle,vehicleSourceRequest} from '../app/lib/client-navigation.ts';

test('only explicit, unambiguous vehicle requests can stage a new worksheet in Pacifica',()=>{
  const text='Use my 2021 BMW 330i from Clients / Example Household';
  const source={id:44,name:'Example Household',clientStatus:'active',licenseNumber:'FAKE998',importedFields:{
    'Vehicle 1':'2021 BMW 330i','Vehicle 1 VIN':'A'.repeat(17),
    'Vehicle 2':'2018 BMW X5','Vehicle 2 VIN':'B'.repeat(17)}};
  const draft={revision:0,fields:{...newWorksheet(),name:'Different Person'}};
  assert.deepEqual(vehicleSourceRequest(text,[source]),{kind:'open',id:44});
  const requested=requestedVehicle(text);
  assert.equal(requested,'2021 BMW 330i');
  assert.equal(requestedVehicle(text.replace('Use','Show')),undefined);
  assert.equal(requestedVehicle(text.replace('2021 BMW 330i','BMW')),undefined);
  const next=stageRequestedVehicle(source,requested,draft);
  assert.equal(next.vin,'A'.repeat(17));
  assert.equal(next.name,draft.fields.name);
  assert.equal(draft.fields.vin,'');
  assert.equal(next.licenseNumber,'');
  assert.equal(next.contactId,null);
  assert.equal(next.commuteMiles,'');
  assert.equal(stageRequestedVehicle(source,requested,{...draft,revision:1}),null);
  assert.equal(stageRequestedVehicle(source,requested,{...draft,fields:next}),null);
  assert.equal(stageRequestedVehicle(source,requested,{...draft,fields:{...draft.fields,annualMiles:'11111'}}),null);
  assert.equal(stageRequestedVehicle(source,'2020 BMW 330i',draft),null);
  source.importedFields['Vehicle 2']='2021 BMW 330i';
  assert.equal(stageRequestedVehicle(source,requested,draft),null);
});
import {cleanMappings,fillPlan,recipeFor,createQuoteCoach} from '../desktop/quote-lessons.mjs';

test('fictional defaults never populate live worksheets',()=>{
  assert.equal(studyYears[0],String(practiceDefaults.driverAge-practiceDefaults.firstLicensed));
  const sample=studyCases()[0].fields;
  assert.deepEqual([sample.commuteMiles,sample.annualMiles,sample.maritalStatus,sample.yearsLicensed],['3','9000','Single','5']);
  for(const k of Object.keys(sample))assert.equal(newWorksheet()[k],'',k);
  assert.throws(()=>worksheetFields({name:'Demo',commuteMiles:'10000'}),/commute miles/);
  const vehicle=sourceVehicles({importedFields:{'Vehicle 1':'2021 BMW 330i','Vehicle 1 VIN':'B'.repeat(17)}})[0];
  assert.equal(attachVehicle({...newWorksheet(),commuteMiles:'17'},vehicle).commuteMiles,'');
});
test('one-way and annual mileage map independently, ambiguous distances stay empty',()=>{
  const boxes=['Miles to work one way','Annual mileage','Miles','Distance'].map((label,i)=>({page:'example.invalid',label,kind:'text',selector:'#x'+i}));
  const steps=cleanMappings(localQuoteMappings(boxes),boxes);
  const recipe=recipeFor([{carrier:'test',steps}],'test');
  const plan=fields=>fillPlan(recipe,'example.invalid',fields).fields.map(x=>[x.key,x.value]);
  assert.deepEqual(plan({commuteMiles:'3',annualMiles:'9000'}),[['commuteMiles','3'],['annualMiles','9000']]);
  assert.deepEqual(plan({annualMiles:'9000'}),[['annualMiles','9000']]);
});
test('every coverage choice and every point tier gets exercised without counting partial totals',()=>{
  const rows=rateStudy();
  assert.equal(new Set(rows.map(r=>JSON.stringify(r.fields))).size,rows.length);
  assert.equal(rows.filter(r=>r.group==='Comparison').length,90);
  for(const [key,values] of Object.entries({...coverageChoices,points:ratingChoices.points})){
    assert.deepEqual(new Set(rows.map(r=>r.fields[key])),new Set(values));
  }
  for(const row of rows){
    assert.equal(row.estimate===null,Boolean(row.gaps.length));
    if(row.fields.bodilyInjury==='$500,000 / $500,000')assert.equal(row.estimate,null);
    assert.ok(!('name' in row.fields)&&!('vin' in row.fields)&&!('licenseNumber' in row.fields));
  }
  const base=rows.find(r=>r.title==='With comprehensive and collision'&&r.fields.bodilyInjury===coverageChoices.bodilyInjury[2]);
  assert.ok(rows.filter(r=>r.group==='Commute miles').every(r=>r.estimate===base.estimate));
});
test('repeated optional fields do not fill the lesson store or prevent a correction',()=>{
  const saved=[],store={list:()=>saved,add:x=>saved.push(x)};
  const coach=createQuoteCoach({store,send:()=>{}});
  const page='test.invalid/quote';
  const teach=label=>{
    coach.fill('id','test',{name:'Fictional Driver'},true,{},page);
    const unknown=[{page,label,kind:'select',selector:'#optional'}];
    coach.observe('id',{type:'filled',unknown,waiting:true});
    return coach.learn('id',localQuoteMappings(unknown),{},page);
  };
  assert.equal(teach('Towing'),1);
  assert.equal(teach('Towing'),0);
  assert.equal(teach('Medical payments'),1);
  assert.equal(saved.length,2);
});
test('specific model fields win over conflicting captions regardless of order',()=>{
  const fields={'Vehicle 1':'2021 BMW 330i','Vehicle 1 VIN':'Z'.repeat(17),'Vehicle 1 Year':'2015','Vehicle 1 Make':'Example','Vehicle 1 Model':'Sedan'};
  const vehicle=sourceVehicles({importedFields:fields})[0];
  assert.equal(vehicle.vehicle,'2015 Example Sedan');
  const reordered={...fields};delete reordered['Vehicle 1'];reordered['Vehicle 1']=fields['Vehicle 1'];
  assert.deepEqual(sourceVehicles({importedFields:reordered})[0],vehicle);
});
