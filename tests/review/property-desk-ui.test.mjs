import test from 'node:test';
import assert from 'node:assert/strict';
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {DeveloperToolsContext} from '../../app/components/DeveloperTools.tsx';
import PropertyDesk from '../../app/components/PropertyDesk.tsx';
import {dayPT} from '../../app/lib/property-desk.ts';
test('daily deals, dated review, no outreach, nested editing and one-per-day selection',async()=>{
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 const host=document.createElement('div'),root=createRoot(host),old=globalThis.fetch;
 const today=dayPT(),paths=[];
 const homes=[1,2].map(i=>({origin:'demo-'+i,name:'Demo '+i,source:'Example',kind:'deal',stage:'Research',zip:'90001',posted:today,type:'House',quote:'300000'}));
 const rows=[];
 globalThis.fetch=async(url,init)=>{
  paths.push(url);
  if(url.endsWith('/feed'))return Response.json({at:Date.now(),homes,notices:[],courtOk:true,listings:'off'});
  if(init?.method==='POST'){const row=JSON.parse(init.body);rows.push({...row,history:[],at:Date.now(),rev:1})}
  return Response.json({rows});
 };
 const buttons=text=>[...host.querySelectorAll('button')].filter(b=>b.textContent===text);
 const click=async text=>act(async()=>{
  const b=buttons(text)[0];assert.ok(b&&!b.disabled,text);b.click();
 });
 try{
  await act(async()=>root.render(React.createElement(PropertyDesk)));
  assert.equal(buttons('Review property').length,2);
  await click('1');
  assert.equal(buttons('Review property').length,1);
  await click('Review property');
  assert.equal(host.querySelector('[aria-label="Buyer draft"]'),null);
  assert.equal(buttons('Model this purchase price').length,0);
  assert.match(host.textContent,/Contract assignment/);
  const mode=host.querySelector('select');
  await act(async()=>{mode.value='Resale';mode.dispatchEvent(new window.Event('change',{bubbles:true}))});
  await click('Model this purchase price');
  await click('Save deal');
  assert.equal(rows.at(-1).data['Purchase price'],'300000');
  assert.equal(buttons('Review property').length,0);
  await click('Review follow-up');
  await click('Add investor');
  await click('Cancel');
  assert.match(host.textContent,/Property review/);
  await click('Cancel');
  assert.ok(paths.every(p=>['/api/crm/properties','/api/crm/properties/feed'].includes(p)));
 }finally{globalThis.fetch=old;await act(async()=>root.unmount())}
});

test('property outages show one useful warning without the source diagnostics by default',async()=>{
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 const host=document.createElement('div'),root=createRoot(host),old=globalThis.fetch;
 const today=dayPT();
 const render=enabled=>act(async()=>root.render(React.createElement(DeveloperToolsContext.Provider,{value:enabled},React.createElement(PropertyDesk))));
 globalThis.fetch=async url=>Response.json(url.endsWith('/feed')?{at:Date.now(),courtOk:false,notices:[],listings:'failed',cachedAt:Date.now(),
  homes:[{origin:'sample',name:'Example residence',type:'House',kind:'deal',zip:'90001',posted:today,backup:today}]}:{rows:[]});
 try{
  await render(false);
  assert.match(host.textContent,/Some listings may be missing or out of date/);
  assert.match(host.textContent,/Example residence/);
  assert.doesNotMatch(host.textContent,/Court index offline|Bedrock|Listing feed unavailable|alternate prospects|successful index/);
  await render(true);
  assert.match(host.textContent,/Court index offline/);
  assert.match(host.textContent,/Bedrock/);
  await render(false);
  assert.doesNotMatch(host.textContent,/Court index offline|Bedrock/);
  assert.match(host.textContent,/Review property/);
 }finally{globalThis.fetch=old;await act(async()=>root.unmount())}
});
