import test from 'node:test';
import assert from 'node:assert/strict';
import {isQuotePractice, practiceMatrix, practicePlan, practiceKeys, quoteRoutes} from '../app/lib/quote-practice.ts';
import {clientNavigation} from '../app/lib/client-navigation.ts';
import {fromLibrary,matchSkills} from '../app/lib/stars.ts';
import {lessonFromSteps, recipeFor, fillPlan, cleanPremiums, sameChoice, safeAdvance} from '../desktop/quote-lessons.mjs';

test('three routes keep four programs separate with five independent changes',()=>{
  const rows=practiceMatrix();
  assert.equal(quoteRoutes.length,3);
  assert.deepEqual(quoteRoutes[0].programs.map(p=>p.id), ['farmers','bristol-west']);
  assert.equal(rows.length,24);
  assert.deepEqual(rows,practiceMatrix());
  assert.ok(rows.every(row=>row.stage==='practice'&&row.passed));
  for(const id of ['farmers','bristol-west','mercury','national-general']){
    const series=rows.filter(row=>row.program.id===id);
    assert.deepEqual(series.map(r=>r.checked.filter(v=>v.changed).map(v=>v.key)),[[],...practiceKeys.map(k=>[k])]);
  }
  assert.throws(()=>practicePlan('alta',0));
  assert.throws(()=>practicePlan('farmers',7));
  assert.doesNotMatch(JSON.stringify(rows),/vin|license|name of driver|premium|example driver|worksheetId/i);
});

test('local Star resolves practice without issuing an appointment or a quote',()=>{
  const star=fromLibrary('auto-quote-practice');
  assert.equal(matchSkills([star],'practice quotes').length,1);
  for (const p of ['Test a quote','Practice quotes','Start training the quoting process','run a mock Mercury quote','test auto quoting']) assert.ok(isQuotePractice(p),p);
  for (const p of ['get a quote for Mercury','Email Ana about the training and her quote','Run a test Mercury quote for Ana Ruiz',
    'What rate did we test last week for Ana?','Use my license to test a quote with Mercury']) assert.equal(isQuotePractice(p),false,p);
});

test('navigate by exact active client and refuse unrelated and ambiguous matches',()=>{
  const a={id:1,name:'Example García',clientStatus:'active'};
  const list=[a,{...a,id:3,deletedAt:'yes'},{...a,id:4,clientStatus:'inactive'}];
  for (const text of ['Open Example Garcia','go to Clients and open Example García','find Example Garcia under Clients','open client Example García','abre Example Garcia']){
    assert.deepEqual(clientNavigation(text,list),{kind:'open',id:1},text);
  }
  assert.deepEqual(clientNavigation('Go to Clients',list),{kind:'list'});
  assert.equal(clientNavigation('Open Example',list),null);
  assert.equal(clientNavigation('Open Example García and change the policy',list),null);
  assert.equal(clientNavigation('Go to Clients and click on Example Garcia',[...list,{...a,id:5}]).kind,'review');
  assert.equal(clientNavigation('Open client Example García',[]).kind,'review');
  for (const text of ['Show me clients who renew in May','find clients with a BMW','show client birthdays','show my clients in Los Angeles'])
    assert.equal(clientNavigation(text,list),null,text);
});

test('ambiguous and old incorrect coverage mappings cannot silently fill a new quote',()=>{
  const client={comprehensive:'$500',collision:'$500'};
  const steps=[{kind:'select',page:'local',selector:'#x',label:'Deductible',value:'$500'}];
  const lesson=lessonFromSteps({carrier:'farmers',steps,client});
  assert.equal(lesson.steps[0].source,'ask');
  const conflicting={...lesson,steps:[{...lesson.steps[0],label:'Collision',source:'client',key:'comprehensive'}]};
  assert.deepEqual(fillPlan(recipeFor([conflicting],'farmers'),'local',client).fields,[]);
  assert.equal(recipeFor([lesson],'bristol-west').lessons,0);
  assert.equal(sameChoice('$500','$500,000'),false);
  assert.equal(sameChoice('$50,000','50','propertyDamage'),true);
  assert.equal(safeAdvance('Continue and order reports'),false);
  assert.equal(safeAdvance('Next and submit'),false);
  const items=['total','monthly payment','down payment','premium for another quote','annual premium'].map(label=>({label,amount:200}));
  assert.deepEqual(cleanPremiums(items),[items.at(-1)]);
});
