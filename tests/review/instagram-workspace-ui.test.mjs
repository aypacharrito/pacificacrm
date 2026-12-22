import test from 'node:test';
import assert from 'node:assert/strict';
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import InstagramWorkspace from '../../app/components/InstagramWorkspace.tsx';
import MemberStudio from '../../app/components/MemberStudio.tsx';
test('member sees no private tools, transfers a campaign into a Reel without changing sidebar settings',async()=>{
 const old=globalThis.fetch,host=document.createElement('div'),root=createRoot(host);
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 globalThis.fetch=async()=>Response.json({items:[],storage:false,records:[]});

 const click=async text=>{const b=[...host.querySelectorAll('button')].find(b=>b.textContent===text);assert.ok(b,text);await act(async()=>b.click())};
 try{
  await act(async()=>root.render(React.createElement(InstagramWorkspace,{scope:'team',owner:false,brief:'Open Marketing Studio'})));
  assert.doesNotMatch(host.textContent,/Experiments|More marketing tools/);
  assert.doesNotMatch(host.textContent,/Pin to sidebar/);
  const editor=host.querySelector('[aria-label="Marketing copy"]');
  await act(async()=>{Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set.call(editor,'Original copy');editor.dispatchEvent(new window.Event('input',{bubbles:true}))});
  await click('Use as Reel caption');
  assert.equal(host.querySelector('[aria-label="Reel caption"]').value,'Original copy');
  for(const area of ['trading','arbitrage']){
   await act(async()=>root.render(React.createElement(MemberStudio,{key:area,area,brief:'test'})));
   assert.match(host.textContent,area==='trading'?/Paper trade/:/Local opportunity/);
   assert.equal(host.querySelector('iframe'),null);
  }
 }finally{await act(async()=>root.unmount());globalThis.fetch=old}
});
