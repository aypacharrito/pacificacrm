import test from 'node:test';
import assert from 'node:assert/strict';
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {LegalClients,ClientCaseRecord} from '../../app/components/ClientCases.tsx';
import OfficeDesk from '../../app/components/OfficeDesk.tsx';
import {caseCalendar} from '../../app/lib/client-cases.ts';
import {defaultWorkspaceProfile} from '../../app/lib/workspace-profile.ts';

const lead={id:12,importedAt:'A',name:'Example client',clientStatus:'active',phone:''};
const matter={id:'a',leadId:12,contactStamp:'A',type:'I-360 · SIJ',title:'Training case',stage:'Intake',owner:'Desk',created:'2026-12-10T12:00Z',tasks:[{id:'task',title:'Read the order',day:'2026-12-21',owner:'Reviewer'}],files:[{id:'1',name:'order.pdf',type:'application/pdf',kind:'Court notice',size:500,added:'2026-12-12T10:00Z'}],checks:[],notes:[],hearings:[]};
const book={revision:'1',cases:[matter,{...matter,id:'b',title:'Separate case',files:[],tasks:[]},{...matter,id:'other',title:'Different client',leadId:99}]};
const state={book,loaded:true};

async function setup(t){
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 const host=document.createElement('div');document.body.append(host);
 const root=createRoot(host);
 t.after(async()=>{await act(async()=>root.unmount());host.remove()});
 return {host,render:node=>act(async()=>root.render(node)),click:label=>act(async()=>{
  const button=[...host.querySelectorAll('button')].find(b=>b.textContent===label);
  assert.ok(button,label);button.click();
 })};
}
test('one client row opens the case file and switching matters keeps documents separate',async t=>{
 const {host,render,click}=await setup(t);
 let opened;
 await render(React.createElement(LegalClients,{state,leads:[lead],onOpen:id=>{opened=id}}));
 assert.equal(host.querySelectorAll('.client-record').length,1);
 assert.doesNotMatch(host.textContent,/Renewal|Policy|Different client/);
 await click('Open');assert.equal(opened,12);
 await render(React.createElement(ClientCaseRecord,{state,lead,owner:'Desk'},'Existing contact controls'));
 assert.match(host.textContent,/order.pdf/);
 assert.match(host.textContent,/No check recorded/);
 const picker=host.querySelector('[aria-label="Current case"]');
 assert.equal(picker.options.length,2);
 await act(async()=>{picker.value='b';picker.dispatchEvent(new window.Event('change',{bubbles:true}))});
 assert.doesNotMatch(host.textContent,/order.pdf|Read the order/);
 await click('Contact');assert.match(host.textContent,/Existing contact controls/);
 await render(React.createElement(ClientCaseRecord,{state,lead,enabled:false},'Normal record'));
 assert.equal(host.textContent,'Normal record');
});
test('case date links back to the exact matter and has no send or delete control',async t=>{
 const prior=globalThis.fetch,previous=globalThis.HTMLElement;
 globalThis.HTMLElement=window.HTMLElement;
 globalThis.fetch=async()=>Response.json({items:[],events:[],tasks:[]});
 t.after(()=>{globalThis.fetch=prior;globalThis.HTMLElement=previous});
 const {host,render,click}=await setup(t);
 let target;
 await render(React.createElement(OfficeDesk,{leads:[lead],profile:defaultWorkspaceProfile,caseDates:caseCalendar([matter]),initialDay:'2026-12-21',initialItem:'case-task:task',onOpenCase:(...args)=>{target=args}}));
 const detail=host.querySelector('[aria-label="Event details"]');
 assert.match(detail.textContent,/Training case/);
 assert.doesNotMatch(detail.textContent,/Delete|Remove|Customer text|Complete|Edit/);
 await click('Open case');assert.deepEqual(target,[12,'a']);
});
