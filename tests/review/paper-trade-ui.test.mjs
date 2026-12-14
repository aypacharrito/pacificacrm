import test from 'node:test';
import assert from 'node:assert/strict';
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import TradingWorkspace from '../../app/components/TradingWorkspace.tsx';
test('manual trade can be reviewed and saved with exact observations',async()=>{
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 const host=document.createElement('div'),root=createRoot(host);
 const saved=[],asked=[];
 const show=()=>act(async()=>root.render(React.createElement(TradingWorkspace,{brief:'Synthetic note',records:saved,save:async data=>saved.push({data,id:'demo',at:Date.now()}),ask:async prompt=>{asked.push(prompt);return 'Review borrowing costs.'}})));
 try{
  await show();
  for(const [index,value] of ['DEMO','3','1.01','1.11','0.05','0.10'].entries()){
   const el=host.querySelectorAll('input')[index];
   Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(el,value);
   await act(async()=>el.dispatchEvent(new window.Event('input',{bubbles:true})));
  }
  assert.match(host.textContent,/Net P&L \$0.15/);assert.equal(asked.length,0);
  const button=s=>[...host.querySelectorAll('button')].find(b=>b.textContent.includes(s));
  await act(async()=>button('Ask Cove').click());assert.equal(asked.length,1);
  await act(async()=>host.querySelector('form').dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true})));
  assert.equal(saved[0].data.review,'Review borrowing costs.');await show();
  assert.match(host.textContent,/Combined simulated P&L \$0.15/);
 }finally{await act(async()=>root.unmount())}
});
