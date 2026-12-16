import test from 'node:test';
import assert from 'node:assert/strict';
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {DeveloperToolsContext} from '../../app/components/DeveloperTools.tsx';
import PaperDesk from '../../app/components/PaperDesk.tsx';
import {dayPT} from '../../app/lib/property-desk.ts';

test('property default, on-demand checks, manual journal and feed failure',async()=>{
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 const host=document.createElement('div'),root=createRoot(host);
 const old=globalThis.fetch;
 const saved=[];
 const render=(propertyFirst,developer=false)=>act(async()=>root.render(React.createElement(DeveloperToolsContext.Provider,{value:developer},React.createElement(PaperDesk,{key:String(propertyFirst),propertyFirst,
  records:saved.slice(),brief:'',save:async data=>saved.push({id:'row',data,at:Date.now()})}))));
 const visible=selector=>[...host.querySelectorAll(selector)].filter(x=>!x.closest('[hidden]'));
 const click=async text=>act(async()=>{
  const b=visible('button').find(b=>b.textContent===text);
  assert.ok(b&&!b.disabled,text); b.click();
 });
 try{
  await render(true);
  assert.equal(visible('h2')[0].textContent,'Today’s properties');
  await click('Assignment calculator');
  assert.equal(visible('h2')[0].textContent,'Assignment estimate');
  assert.doesNotMatch(visible('h2').map(h=>h.textContent).join(' '),/Compare down payments/);
  await click('Rental calculator');
  assert.match(visible('h2').map(h=>h.textContent).join(' '),/Compare down payments/);
  await click('Back to properties');
  await click('Resale');
  assert.equal(visible('h2')[0].textContent,'Estimate a resale');
  assert.doesNotMatch(host.textContent,/Run local checks/);
  await render(true,true);
  await click('Run local checks');
  assert.match(host.textContent,/4\/4 passed/);
  assert.equal(saved.length,0);
  await render(true,false);
  assert.doesNotMatch(host.textContent,/Run local checks|4\/4 passed/);
  await render(false);
  assert.doesNotMatch(host.textContent,/Run local checks/);
  await click('10 paper bots');
  assert.equal(visible('article').length,10);
  await click('Development');
  assert.equal(visible('button').find(b=>b.textContent==='Development').getAttribute('aria-pressed'),'true');
  await click('Market bots');
  globalThis.fetch=async()=>{throw Error('offline')};
  await click('Scan BTC/USD');
  assert.match(host.textContent,/Scan failed/);
  assert.equal(saved.length,0);
  await click('Enter quotes');
  const values=['ABC A to B','example 12:00','100','102','2','1','2','98','missed leg'];
  for(const [i,input] of visible('input').entries()){
   Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(input,values[i]);
   await act(async()=>input.dispatchEvent(new window.Event('input',{bubbles:true})));
  }
  await click('Save paper pair');
  assert.equal(saved[0].data.bot,'Fill risk');
  assert.match(saved[0].data.summary,/Net \$1.00/);
  await render(false);
  assert.match(host.textContent,/1 of 1 recent estimates/);
  await click('Review prompt');
  assert.doesNotMatch(visible('textarea')[0].value,/ABC A to B/);
  await click('Manual journal');
  assert.doesNotMatch(visible('h2').map(h=>h.textContent).join(''),/Scan journal/);
  assert.match(host.textContent,/Save a paper trade to compare/);
 }finally{globalThis.fetch=old;await act(async()=>root.unmount())}
});

test('property assignment handoff keeps each estimate separate from source quotes and rental assumptions',async()=>{
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 const host=document.createElement('div'),root=createRoot(host),old=globalThis.fetch;
 const at=Date.now(),paths=[];
 const homes=[1,2].map(i=>({origin:'test-'+i,name:'Prospect '+i,quote:String(i*100000),
  source:'Example',kind:'deal',stage:'Research',zip:'90001',type:'House',posted:dayPT(at)}));
 globalThis.fetch=async(url,init)=>{
  paths.push([url,init?.method]);
  if(url.endsWith('/feed'))return Response.json({at,homes,notices:[],courtOk:true,listings:'off'});
  return Response.json({rows:[]});
 };
 const visible=selector=>[...host.querySelectorAll(selector)].filter(x=>!x.closest('[hidden]'));
 const button=(text,scope=host)=>[...scope.querySelectorAll('button')].find(b=>b.textContent===text&&!b.closest('[hidden]'));
 const click=async(text,scope)=>act(async()=>{
  const b=button(text,scope);
  assert.ok(b&&!b.disabled,text);
  b.click();
 });
 const calculator=()=>visible('[data-cove-page-label="Assignment calculator"]')[0];
 const field=label=>calculator().querySelector(`input[data-cove-field="${label}"]`);
 const edit=async(label,value)=>{
  const input=field(label);
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(input,value);
  await act(async()=>input.dispatchEvent(new window.Event('input',{bubbles:true})));
 };
 const open=async name=>{
  const property=visible('article').find(el=>el.querySelector('h3')?.textContent===name);
  assert.ok(property,name);
  await click('Calculate assignment',property);
 };
 try{
  await act(async()=>root.render(React.createElement(PaperDesk,{propertyFirst:true,records:[],brief:'',
   save:async()=>assert.fail('Assignment estimate must stay in the calculator')})));
  await open('Prospect 1');
  assert.match(calculator().textContent,/Source price for reference · \$100,000/);
  assert.equal(field('Negotiated seller contract price ($)').value,'');
  assert.equal(field('Estimated buyer total ($)').value,'');
  assert.equal(field('Net target ($)').value,'5000');
  await edit('Negotiated seller contract price ($)','100000');
  await edit('Direct assignment costs ($)','1000');
  assert.match(calculator().textContent,/Buyer total needed for target\$106,000/);
  await edit('Estimated buyer total ($)','107000');
  assert.match(calculator().textContent,/\$6,000Estimated net before tax/);
  await edit('Net target ($)','7500');
  assert.match(calculator().textContent,/Buyer total needed for target\$108,500/);
  assert.match(calculator().textContent,/\$1,500 below target/);
  await click('Rental calculator');
  assert.ok(visible('[data-cove-page-label="Rental calculator"]')[0]);
  assert.equal(calculator(),undefined);
  await click('Back to assignment');
  assert.equal(field('Net target ($)').value,'7500');
  await click('Back to properties');
  await open('Prospect 2');
  assert.match(calculator().textContent,/Source price for reference · \$200,000/);
  assert.equal(field('Negotiated seller contract price ($)').value,'');
  assert.equal(field('Net target ($)').value,'5000');
  await click('Back to properties');
  await open('Prospect 1');
  assert.equal(field('Estimated buyer total ($)').value,'107000');
  assert.equal(field('Net target ($)').value,'7500');
  await click('Reset inputs');
  assert.equal(field('Estimated buyer total ($)').value,'');
  assert.equal(field('Net target ($)').value,'5000');
  assert.match(calculator().textContent,/Source price for reference · \$100,000/);
  assert.ok(paths.every(([url,method])=>['/api/crm/properties','/api/crm/properties/feed'].includes(url)&&!method));
 }finally{globalThis.fetch=old;await act(async()=>root.unmount())}
});
