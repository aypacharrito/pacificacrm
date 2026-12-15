import test from 'node:test';
import assert from 'node:assert/strict';
import {planLayoutChange,sidebarTabs,sidebarRequest} from '../app/lib/workspace-layout.ts';
import {cleanWorkspaceProfile} from '../app/lib/workspace-profile.ts';
import {cents,monthDate,changeStatement,totals,reminder} from '../app/lib/client-balances.ts';
import {tableTax,taxWorksheet} from '../app/lib/tax-preparation.ts';

test('industry defaults across navigation, persisted Cove edits, and existing tax workspaces',()=>{
 for(const office of ['tax','legal']){
  const shown=layout=>sidebarTabs(layout,undefined,office).filter(t=>!t.hidden).map(t=>t.id);
  assert.deepEqual(shown({}).slice(0,2),['clients','office']);
  for(const tab of ['dialer','quoter','miner','quotes'])assert.ok(!shown({}).includes(tab));
  const saved=planLayoutChange({},sidebarRequest('add Quoter to my sidebar',{},office),office).layout;
  assert.ok(shown(cleanWorkspaceProfile({industry:office,sidebarLayout:saved}).sidebarLayout).includes('quoter'));
  assert.ok(!shown(planLayoutChange(saved,{layoutAction:'reset'},office).layout).includes('quoter'));
 }
 assert.equal(cleanWorkspaceProfile({industry:'financial-services',businessTypeLabel:'Tax Preparation / Accounting'}).industry,'tax');
 assert.equal(cleanWorkspaceProfile({industry:'financial-services',businessTypeLabel:'Mortgage'}).industry,'financial-services');
 const legacy=cleanWorkspaceProfile({industry:'general',mode:'insurance'});
 assert.equal(legacy.industry,'insurance');
 for(const id of ['quoter','quotes'])assert.equal(sidebarTabs({},undefined,legacy.industry).find(t=>t.id===id).hidden,false);
 assert.equal(cleanWorkspaceProfile({mode:'insurance',industry:'legal'}).industry,'legal');
});
test('monthly plans account for short months, partial payments, voids, final installment and payoff',()=>{
 let state={ledger:{entries:[]},branding:{recipient:'',link:'',logo:''},revision:'0'},serial=0;
 const apply=action=>state=changeStatement(state,action,'2026-12-15',String(++serial));
 const entry=(amount,kind='payment')=>apply({action:'entry',kind,amount,description:'Private service'});
 assert.equal(monthDate('2028-01-31',1),'2028-02-29');
 assert.equal(monthDate('2028-01-31',2),'2028-03-31');
 assert.equal(cents('100.05'),10005);
 for(const v of ['-5','23.456','', '1e2'])assert.ok(Number.isNaN(cents(v)));
 entry(112525,'fee');apply({action:'plan',first:'2027-01-31',monthly:40000});
 entry(15000);assert.deepEqual(totals(state.ledger).next,{day:'2027-01-31',amount:25000});
 entry(25000);assert.deepEqual(totals(state.ledger).next,{day:'2027-02-28',amount:40000});
 assert.match(reminder('Client','Sample office',state,true),/725\.25/);
 assert.doesNotMatch(reminder('Client','Sample office',state,true),/Zelle|Private service/);
 entry(40000);assert.deepEqual(totals(state.ledger).next,{day:'2027-03-31',amount:32525});
 assert.throws(()=>entry(32526));entry(32525);assert.equal(totals(state.ledger).next,null);
 apply({action:'void',id:state.ledger.entries[0].id});assert.equal(totals(state.ledger).balance,32525);
 assert.throws(()=>apply({action:'void',id:state.ledger.entries[0].id}));
 assert.throws(()=>apply({action:'branding',branding:{recipient:'',link:'https://zellepay.com.evil.example/',logo:''}}));
});
test('federal worksheet uses IRS table rows, source documents and explicit preparer scope',()=>{
 const d={filing:'Single',confirmed:true,w2:[{source:'A',wages:6610000,withheld:600000}]};
 assert.deepEqual(taxWorksheet(2026,d,['A']),{wages:66100,withheld:6000,deduction:16100,taxable:50000,tax:5755,refund:245,due:0});
 assert.equal(tableTax(2025,'Single',50049),5920);
 assert.equal(tableTax(2025,'Single',50050),5931);
 assert.equal(tableTax(2025,'Married filing jointly',50000),5526);
 assert.equal(tableTax(2026,'Married filing jointly',50000),5507);
 assert.equal(taxWorksheet(2026,d,['A','B']),null);
 assert.equal(taxWorksheet(2026,{...d,confirmed:false},['A']),null);
 assert.equal(taxWorksheet(2027,d,['A']),null);
 for(const value of [4999,100000,NaN])assert.equal(tableTax(2025,'Single',value),null);
});
