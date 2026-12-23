import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import OfficeDesk from '../../app/components/OfficeDesk.tsx';
import ViewSkeleton from '../../app/components/ViewSkeleton.tsx';
import {clearViewCache,readViewCache,writeViewCache} from '../../app/lib/view-cache.ts';
import {defaultWorkspaceProfile} from '../../app/lib/workspace-profile.ts';

async function setup(){
  const dom=new JSDOM('<div id="root"></div>',{url:'https://crm.test/dashboard',pretendToBeVisual:true});
  Object.assign(globalThis,{window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,localStorage:dom.window.localStorage,Event:dom.window.Event,IS_REACT_ACT_ENVIRONMENT:true});
  dom.window.HTMLElement.prototype.scrollIntoView=function(){};
  const root=createRoot(document.getElementById('root'));
  return {render:async element=>act(async()=>root.render(element)),close:async()=>{await act(async()=>root.unmount());dom.window.close()}};
}
const scope=JSON.stringify(['ws-1','agent@example.com']);
const item=title=>({id:title,leadId:0,title,kind:'appointment',dueAt:new Date().toISOString(),status:'open',amount:0,reminderAt:'',reminderState:'off',durationMinutes:30});

test('Calendar shows the last saved events before the network answers, then saves the live copy',async()=>{
  const h=await setup();
  writeViewCache('calendar',scope,{items:[item('Saved renewal call')]});
  let answer;globalThis.fetch=url=>String(url)==='/api/crm/office'?new Promise(resolve=>{answer=resolve}):Promise.resolve(Response.json({events:[]}));
  try{
    await h.render(React.createElement(OfficeDesk,{workspaceId:'ws-1',cacheScope:scope,leads:[],profile:defaultWorkspaceProfile,isOwner:true,onProfile(){},onOpen(){}}));
    await act(async()=>new Promise(r=>setTimeout(r,5)));
    assert.ok([...document.querySelectorAll('button')].some(x=>x.title.startsWith('Saved renewal call')),'cached event on screen before the fetch returns');
    await act(async()=>{answer(Response.json({items:[item('Live quote review')]}));await new Promise(r=>setTimeout(r,5))});
    assert.ok([...document.querySelectorAll('button')].some(x=>x.title.startsWith('Live quote review')));
    assert.equal(readViewCache('calendar',scope).items[0].title,'Live quote review');
    assert.equal(readViewCache('calendar',JSON.stringify(['ws-1','someone-else@example.com'])),null,'scoped per person');
  }finally{await h.close()}
});

test('tab caches expire after a week and are wiped on log out',async()=>{
  const h=await setup();
  try{
    writeViewCache('messages',scope,{sms:[{id:'1'}]});
    assert.deepEqual(readViewCache('messages',scope),{sms:[{id:'1'}]});
    localStorage.setItem('pacifica:view-cache:old:'+scope,JSON.stringify({at:Date.now()-8*24*3600e3,value:{a:1}}));
    assert.equal(readViewCache('old',scope),null);
    localStorage.setItem('unrelated','keep');
    clearViewCache();
    assert.equal(readViewCache('messages',scope),null);
    assert.equal(localStorage.getItem('unrelated'),'keep');
    for(const file of ['app/components/ClerkTopAuth.tsx','app/components/ClerkNavAuth.tsx'])assert.match(readFileSync(file,'utf8'),/clearViewCache\(\)/);
  }finally{await h.close()}
});

test('tabs load with page-shaped placeholders and no slow entrance animations',async()=>{
  const h=await setup();
  try{
    await h.render(React.createElement(ViewSkeleton,{label:'Loading calendar',variant:'grid'}));
    const status=document.querySelector('[role=status]');
    assert.equal(status.getAttribute('aria-label'),'Loading calendar');
    assert.equal(status.querySelectorAll('.view-skeleton-body>i').length,35);
    const client=readFileSync('app/CRMClient.tsx','utf8');
    assert.doesNotMatch(client,/dynamic\([^\n]*<p role="status">Loading/,'no plain "Loading…" text fallbacks');
    const css=readFileSync('app/liquid-glass.css','utf8');
    assert.doesNotMatch(css,/g-rise/,'no staggered card entrances');
    const page=css.match(/\.page-view:not\(\[hidden\]\)[^{]*{[^}]*animation:g-page (\d+)ms/s) || css.match(/today-workspace { animation:g-page (\d+)ms/);
    assert.ok(page&&Number(page[1])<=120,'tab entrance is 120 ms or less');
  }finally{await h.close()}
});

test('Messages opens a thread with the last saved texts while the live list is still loading',async t=>{
  const {default:MessagesCenter}=await import('../../app/components/MessagesCenter.tsx');
  const dom=new JSDOM('<div id="root"></div>',{url:'https://crm.test',pretendToBeVisual:true});const w=dom.window;
  Object.assign(globalThis,{window:w,document:w.document,Element:w.Element,Node:w.Node,Event:w.Event,HTMLTextAreaElement:w.HTMLTextAreaElement,localStorage:w.localStorage,IS_REACT_ACT_ENVIRONMENT:true});
  const old=globalThis.fetch;globalThis.fetch=()=>new Promise(()=>{});
  const messagesScope=JSON.stringify(['msg-ws','agent@example.com']);
  writeViewCache('messages',messagesScope,{phone:'+18185550199',smsReady:true,smsMessage:'Ready',sms:[{id:'SM1',direction:'inbound',from:'+18185550100',to:'+18185550199',body:'Can you call me after 5?',status:'received',sentAt:new Date().toISOString()}]});
  const root=createRoot(document.getElementById('root'));
  t.after(async()=>{await act(async()=>root.unmount());globalThis.fetch=old;w.close()});
  const lead={id:1,name:'Lucía',phone:'8185550100',email:'l@example.test',stage:'New lead',outcome:'Not contacted',notes:'',product:'Home',city:'',line:'home-auto',followUp:'',importedAt:'',lastContact:'',sourceDisposition:'',doNotCall:false,smsConsent:true,emailConsent:true};
  await act(async()=>root.render(React.createElement(MessagesCenter,{workspaceId:'msg-ws',memberId:'agent@example.com',profile:defaultWorkspaceProfile,leads:[lead],initialLeadId:1,onPatch(){},onProfileChange(){},onOpenContact(){},onCloseLead(){}})));
  assert.match(document.querySelector('.message-thread').textContent,/Can you call me after 5\?/);
  assert.doesNotMatch(document.body.textContent,/Checking SMS sending setup/);
});

test('a Calendar waiting in the background ignores its keyboard shortcuts',async()=>{
  const h=await setup();globalThis.fetch=async()=>Response.json({items:[],events:[]});
  const props={workspaceId:'ws-1',cacheScope:scope,leads:[],profile:defaultWorkspaceProfile,isOwner:true,onProfile(){},onOpen(){}};
  const pressed=()=>[...document.querySelectorAll('[aria-label="Calendar view"] button')].find(b=>b.getAttribute('aria-pressed')==='true'||/active|selected/.test(b.className))?.textContent;
  try{
    await h.render(React.createElement(OfficeDesk,{...props,visible:false}));
    const before=pressed();
    await act(async()=>window.dispatchEvent(new window.KeyboardEvent('keydown',{key:'w',bubbles:true})));
    assert.equal(pressed(),before,'hidden Calendar keeps its view');
    await h.render(React.createElement(OfficeDesk,{...props,visible:true}));
    await act(async()=>window.dispatchEvent(new window.KeyboardEvent('keydown',{key:'w',bubbles:true})));
    assert.equal(pressed(),'Week');
  }finally{await h.close()}
});

test('Today shows the last saved follow-ups before the network answers, then saves the live list',async()=>{
  const {default:NoteReminders}=await import('../../app/components/NoteReminders.tsx');
  const h=await setup();
  const reminder=(id,title)=>({id,leadId:1,title,evidence:'Call notes',dueAt:new Date(Date.now()-60e3).toISOString(),status:'open',snoozedUntil:'',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()});
  writeViewCache('followups',scope,{items:[reminder('a','Send the saved quote')],reviewedAt:Date.now()});
  let answer;globalThis.fetch=()=>new Promise(resolve=>{answer=resolve});
  try{
    await h.render(React.createElement(NoteReminders,{leads:[{id:1,name:'Ana Ruiz'}],onOpen(){},cacheScope:scope}));
    assert.match(document.body.textContent,/Send the saved quote/,'cached follow-up on screen before the fetch returns');
    await act(async()=>new Promise(r=>setTimeout(r,5)));
    await act(async()=>{answer(Response.json({items:[reminder('b','Call back about renewal')],configured:true,review:{lastRunAt:Date.now()}}));await new Promise(r=>setTimeout(r,5))});
    assert.match(document.body.textContent,/Call back about renewal/);
    assert.equal(readViewCache('followups',scope).items[0].title,'Call back about renewal');
  }finally{await h.close()}
});

test('Today, Clients and Reports stay mounted behind Activity and scroll bars are one short pill',()=>{
  const client=readFileSync('app/CRMClient.tsx','utf8');
  assert.match(client,/<Activity mode=\{view==="today"\?"visible":"hidden"\}><TodayWorkspace/);
  assert.match(client,/\(backgroundTabs\|\|view==="clients"\)&&<Activity mode=\{view==="clients"/);
  assert.match(client,/\(backgroundTabs\|\|view==="activity"\)&&<Activity mode=\{view==="activity"/);
  const css=readFileSync('app/detail-polish.css','utf8');
  assert.match(css,/--pill-y:url\([^)]*width='6' height='32'/,'the pill has a fixed short length');
  assert.match(css,/scrollbar-thumb:vertical \{ background-image:var\(--pill-y\); background-position:50% var\(--scroll-y\)/);
  assert.match(css,/content-visibility:auto/);
  const layout=readFileSync('app/layout.tsx','utf8');
  assert.ok(layout.indexOf('detail-polish.css')>layout.indexOf('liquid-glass.css'),'detail layer loads after liquid glass');
});

test('the top switch reads Life / Home & Auto and the Messages list can scroll', () => {
  const client = readFileSync('app/CRMClient.tsx','utf8');
  assert.match(client, /line==="life"\?"Life":"Home & Auto"/);
  assert.doesNotMatch(client, /"Home & Auto leads"/);
  assert.match(client, /<CarrierWorkspace line=\{workspaceProfile\.mode==="insurance"\?activeLine:undefined\}/);
  const css = readFileSync('app/detail-polish.css','utf8');
  assert.match(css, /\.messages-layout>\.message-contacts \{[^}]*overflow-y:auto!important/);
});
