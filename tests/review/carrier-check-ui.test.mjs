import test from 'node:test';
import assert from 'node:assert/strict';
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import ClientPortfolio from '../../app/components/ClientPortfolio.tsx';
import {defaultWorkspaceProfile} from '../../app/lib/workspace-profile.ts';

// Made-up client.
const policy={carrier:'National General',policyNumber:'7000000011',product:'Auto insurance',name:'Sam Sample',status:'Active',street:'1 Example St',city:'Van Nuys',state:'CA',zip:'91401',phone:'(555) 010-0001',email:'',
 effective:'2026-11-16',expires:'2027-05-16',termMonths:6,premium:900.1,balance:500,nextDue:120.5,nextDueDate:'2026-12-30',dateOfBirth:'',vehicle:'',vin:'',notice:'Driver History (MVR Mis-Match error)'};
const linked={id:4,name:'Lee Linked',phone:'',clientStatus:'active',policyNumber:'7000000022',carrierPolicy:{carrier:'National General',status:'Active',nextDue:0,nextDueDate:'',notice:'',checkedAt:''}};

async function setup(t,watch,props={}){
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 globalThis.localStorage=window.localStorage;window.localStorage.clear();
 if(watch)window.pacificaDesktop={carrierTabs:{watched:['national-general'],watch}};
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 t.after(async()=>{await act(async()=>root.unmount());host.remove();delete window.pacificaDesktop});
 const settle=()=>act(async()=>{await new Promise(done=>setTimeout(done,10))});
 await act(async()=>root.render(React.createElement(ClientPortfolio,{leads:[linked],profile:defaultWorkspaceProfile,onOpen(){},onPatch(){},onProfileChange(){},onImportDocument(){},agentName:'Dana Rivers',carrierScope:'a/b',...props})));
 await settle();
 const button=label=>[...host.querySelectorAll('button')].find(item=>item.textContent===label);
 return {host,button,settle,click:async label=>{assert.ok(button(label),label);await act(async()=>button(label).click());await settle()}};
}
test('a browser without the desktop app shows no carrier button',async t=>{
 const {button}=await setup(t,null);assert.equal(button('Check carriers'),undefined);
});
test('nothing checks by itself, linked clients update, and new ones wait for approval',async t=>{
 const calls=[],updates=[],added=[];
 const watch=async(...args)=>{calls.push(args);return {ok:true,carrier:'national-general',checkedAt:'2026-12-23T12:00:00.000Z',policies:[policy,{...policy,policyNumber:'7000000022',name:'Lee Linked'}],quotes:[],quotesRead:true,missed:[]}};
 const {host,click,button}=await setup(t,watch,{onCarrierUpdate:list=>updates.push(...list),onCarrierAdd:list=>added.push(...list)});
 assert.equal(calls.length,0);
 await click('Check carriers');
 assert.deepEqual(calls[0][3],{agent:'Dana Rivers',known:['7000000022'],months:6});
 assert.deepEqual(updates.map(item=>item.id),[4]);assert.equal(added.length,0);
 assert.match(host.textContent,/Sam Sample/);assert.match(host.textContent,/review Driver History/);
 await act(async()=>host.querySelector('[data-carrier-check] input').click());
 assert.equal(button('Add 1 client'),undefined);
 await act(async()=>host.querySelector('[data-carrier-check] input').click());
 await click('Add 1 client');
 assert.deepEqual(added.map(item=>item.policy.policyNumber),['7000000011']);
 assert.equal(host.querySelector('[data-carrier-check] input'),null);
});
test('a problem is shown in plain words and daily checking stays off until chosen',async t=>{
 const {host,click}=await setup(t,async()=>({ok:false,code:'sign-in',message:'Open National General in the Quoter and sign in, then check again.'}));
 await click('Check carriers');assert.match(host.textContent,/sign in, then check again/);
 await click('Reminder settings');
 const daily=[...host.querySelectorAll('label')].find(item=>/Check carriers daily/.test(item.textContent)).querySelector('input');
 assert.equal(daily.checked,false);
});
