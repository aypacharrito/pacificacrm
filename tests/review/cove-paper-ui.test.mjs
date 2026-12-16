import test from 'node:test';
import assert from 'node:assert/strict';
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import PaperDesk from '../../app/components/PaperDesk.tsx';

test('property default, on-demand checks, manual journal and feed failure',async()=>{
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 const host=document.createElement('div'),root=createRoot(host);
 const old=globalThis.fetch;
 const saved=[];
 const render=propertyFirst=>act(async()=>root.render(React.createElement(PaperDesk,{key:String(propertyFirst),propertyFirst,
  records:saved.slice(),brief:'',save:async data=>saved.push({id:'row',data,at:Date.now()})})));
 const visible=selector=>[...host.querySelectorAll(selector)].filter(x=>!x.closest('[hidden]'));
 const click=async text=>act(async()=>{
  const b=visible('button').find(b=>b.textContent===text);
  assert.ok(b&&!b.disabled,text); b.click();
 });
 try{
  await render(true);
  assert.equal(visible('h2')[0].textContent,'Today’s properties');
  await click('Investment calculator');
  assert.match(visible('h2').map(h=>h.textContent).join(' '),/Compare down payments/);
  await click('Back to properties');
  await click('Resale');
  assert.equal(visible('h2')[0].textContent,'Estimate a resale');
  await click('Run local checks');
  assert.match(host.textContent,/4\/4 passed/);
  assert.equal(saved.length,0);
  await render(false);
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
