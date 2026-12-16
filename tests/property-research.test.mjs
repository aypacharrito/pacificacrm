import test from 'node:test';
import assert from 'node:assert/strict';
import {assignmentFor,daily,hold,issue,totals} from '../app/lib/property-desk.ts';
import {researchBrief} from '../app/lib/property-research.ts';

const today='2026-12-15';
const buyer={id:'buyer',data:{kind:'buyer',name:'private owner',zips:'90001',consent:'yes',until:'2027-01-01',budget:'250000',type:'Any'}};
const deal={kind:'deal',strategy:'Assignment',name:'Private house',type:'House',zip:'90001',stage:'Buyer review',
 source:'private source',checked:today,available:'yes',comps:'private data','Purchase price':'200000','Expected resale':'206500',
 assignmentCosts:'1500',evidence:'private ref',signed:'yes',rights:'yes',approval:'yes',buyer:'buyer'};
test('assignment deals keep rights and disclosure gates without assuming ownership expenses',()=>{
 assert.equal(assignmentFor(deal).net,500000);
 assert.equal(hold(deal,[buyer],today),'');
 for(const key of ['signed','rights','approval','buyer','evidence','assignmentCosts','checked','comps']){
  assert.ok(issue({...deal,[key]:''},[buyer],today),key);
 }
 assert.ok(issue({...deal,attempt:today},[buyer],today));
 const row={data:{...deal,attempt:today,callRef:'ref'}};
 assert.equal(totals([row,row],today).attempts,1);
 assert.equal(totals([row],'2026-12-16').attempts,0);
});
test('daily picks cap at ten distinct homes and never fill gaps with stale records',()=>{
 const pool=Array.from({length:12},(_,i)=>({...deal,origin:'notice-'+i,name:'House '+i,posted:today,quote:'200000'}));
 const picks=daily([...pool,pool[0],{...pool[1],origin:'other'}],[],today,10);
 assert.equal(picks.length,10);assert.equal(new Set(picks.map(p=>p.name)).size,10);
 assert.equal(daily([pool[0],{...pool[1],deadline:today}],[],today,10).length,1);
 assert.equal(issue({kind:'settings',limit:'10'},[],today),'');
 const prompt=researchBrief(picks,[buyer],today);
 assert.doesNotMatch(prompt,/90001|private|notice-|200000|250000|House 1/);
 assert.equal(JSON.parse(prompt).homes[0].budgetsCoveringReferencePlus5000,1);
});