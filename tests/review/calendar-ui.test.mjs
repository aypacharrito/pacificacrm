import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import OfficeDesk from '../../app/components/OfficeDesk.tsx';
import CalendarConnection from '../../app/components/CalendarConnection.tsx';
import CalendarAlerts from '../../app/components/CalendarAlerts.tsx';
import {defaultWorkspaceProfile} from '../../app/lib/workspace-profile.ts';
async function setup(){const dom=new JSDOM('<div id="root"></div>',{url:'https://crm.test/dashboard',pretendToBeVisual:true});Object.assign(globalThis,{window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,localStorage:dom.window.localStorage,Event:dom.window.Event,IS_REACT_ACT_ENVIRONMENT:true});dom.window.HTMLElement.prototype.scrollIntoView=function(){};dom.window.HTMLElement.prototype.attachEvent=function(){};dom.window.HTMLElement.prototype.detachEvent=function(){};const root=createRoot(document.getElementById('root'));return {render:async view=>{await act(async()=>{root.render(view);await new Promise(r=>setTimeout(r,20))});await act(async()=>new Promise(r=>setTimeout(r,20)))},close:async()=>{await act(async()=>root.unmount());dom.window.close()}}}
const button=text=>[...document.querySelectorAll('button')].find(x=>x.textContent.trim()===text);
test('calendar editing loads existing fields, saves the same item and separates staff and customer reminders',async()=>{
 const h=await setup();let posted;const item={id:'a1',leadId:1,title:'Quote review',kind:'appointment',dueAt:new Date().toISOString(),status:'open',amount:0,reminderAt:'',reminderState:'off',staffReminderMinutes:30,durationMinutes:60};
 globalThis.fetch=async(url,options)=>{if(url==='/api/calendar/google')return Response.json({configured:false,canManage:true,connected:false});if(url==='/api/automation/run')return Response.json({configured:false});if(options?.method==='POST')posted=JSON.parse(options.body);return Response.json({items:[item]})};
 try{await h.render(React.createElement(OfficeDesk,{workspaceId:'a',leads:[{id:1,name:'Client',phone:'8185550101'}],profile:defaultWorkspaceProfile,isOwner:true,onProfile(){},onOpen(){}}));await act(async()=>[...document.querySelectorAll('button')].find(x=>x.title.startsWith('Quote review')).click());await act(async()=>button('Edit').click());assert.match(document.body.textContent,/Edit event/);const labels=[...document.querySelectorAll('#calendar-editor label')];assert.equal(labels.find(x=>x.textContent.startsWith('Remind me')).querySelector('select').value,'30');assert.equal(document.querySelector('#calendar-editor input[type=checkbox]').checked,false);await act(async()=>button('Save changes').click());assert.equal(posted.action,'edit');assert.equal(posted.id,'a1');assert.equal(posted.durationMinutes,60);assert.equal(posted.staffReminderMinutes,30);assert.equal(posted.reminderState,'off');assert.equal(document.querySelector('#calendar-editor'),null)}finally{await h.close()}
});
test('Google connection reports setup failures, actual sync state and requires confirmation to disconnect',async()=>{
 const h=await setup();let connected=true,posts=0;globalThis.fetch=async(url,options)=>{if(options?.method==='POST'){posts++;const {action}=JSON.parse(options.body);if(action==='disconnect')connected=false;return Response.json({pending:0})}return Response.json({configured:true,canManage:true,connected,lastSyncAt:'2027-01-01T16:00:00Z',pending:0,error:'',calendarUrl:'https://calendar.google.com/'})};
 try{await h.render(React.createElement(CalendarConnection));await act(async()=>button('Sync Google now').click());assert.match(document.body.textContent,/up to date/);window.confirm=()=>false;await act(async()=>button('Disconnect Google').click());assert.equal(posts,1);window.confirm=()=>true;await act(async()=>button('Disconnect Google').click());assert.equal(posts,2);assert.ok(button('Connect Google Calendar'));assert.match(document.body.textContent,/Existing events remain/)}finally{await h.close()}
});
test('personal desktop reminders fire once per scheduled time and open the calendar',async()=>{
 const h=await setup();const notifications=[];let opened=0;class MockNotification{static permission='granted';constructor(title,options){notifications.push({title,options})}}globalThis.Notification=MockNotification;
 const item={id:'a1',leadId:1,title:'Quote review',kind:'appointment',dueAt:new Date(Date.now()+14*60000).toISOString(),status:'open',reminderState:'off',staffReminderMinutes:15};
 localStorage.setItem('pacifica:a:calendar-alerts','on');globalThis.fetch=async url=>Response.json(url==='/api/crm/office'?{items:[item]}:{connected:false});
 try{await h.render(React.createElement(CalendarAlerts,{workspaceId:'a',onOpen(){opened++}}));await act(async()=>{window.dispatchEvent(new Event('pacifica:calendar-changed'));await new Promise(r=>setTimeout(r,10))});assert.equal(notifications.length,1);assert.match(document.querySelector('[role=alert]').textContent,/Quote review/);await act(async()=>button('Open calendar').click());assert.equal(opened,1);await act(async()=>{window.dispatchEvent(new Event('pacifica:calendar-changed'));await new Promise(r=>setTimeout(r,10))});assert.equal(notifications.length,1)}finally{await h.close();delete globalThis.Notification}
});

test('calendar provides month, week and agenda navigation, excludes cold follow-ups and offers a personal event editor',async()=>{
 const h=await setup();let opened;
 globalThis.fetch=async()=>Response.json({items:[]});
 try{await h.render(React.createElement(OfficeDesk,{workspaceId:'a',leads:[{id:7,name:'Saved follow-up',phone:'8185550100',followUp:new Date().toISOString()}],profile:defaultWorkspaceProfile,isOwner:true,onProfile(){},onOpen:id=>{opened=id}}));
 const now=new Date(),first=new Date(now.getFullYear(),now.getMonth(),1),weeks=Math.ceil((first.getDay()+new Date(now.getFullYear(),now.getMonth()+1,0).getDate())/7);assert.equal(document.querySelectorAll('[aria-label^="Create event on"]').length,weeks*7);
 assert.equal([...document.querySelectorAll('button')].some(x=>x.title.startsWith('Saved follow-up')),false);assert.equal(opened,undefined);
 const week=[...document.querySelectorAll('[aria-label="Calendar view"] button')].find(button=>button.textContent==='Week');await act(async()=>{week.click()});assert.equal(document.querySelectorAll('[aria-label^="Create event on"]').length,7);
 const agenda=[...document.querySelectorAll('[aria-label="Calendar view"] button')].find(button=>button.textContent==='Agenda');await act(async()=>{agenda.click()});assert.doesNotMatch(document.body.textContent,/Saved follow-up/);
 await act(async()=>button('+ Create').click());assert.ok(document.querySelector('[role=dialog]'));const labels=[...document.querySelectorAll('#calendar-editor label')];assert.equal(labels.find(x=>x.textContent.startsWith('Contact')).querySelector('select').value,'0');assert.equal(document.querySelector('#calendar-editor input[type=checkbox]').disabled,true);
 await act(async()=>document.querySelector('[aria-label="Close calendar dialog"]').click());assert.equal(document.querySelector('[role=dialog]'),null);
 }finally{await h.close()}
});

test('outside events are read-only and never offer CRM mutation actions',async()=>{
 const h=await setup();let writes=0;globalThis.fetch=async(url,options)=>{if(options?.method==='POST')writes++;return Response.json(String(url).startsWith('/api/calendar/external')?{events:[{id:'external-one',leadId:0,kind:'appointment',title:'Outside meeting',dueAt:new Date().toISOString(),status:'open',external:'outlook',externalUrl:'https://outlook.office.com/calendar/',allDay:false}],errors:[]}:{items:[]})};try{await h.render(React.createElement(OfficeDesk,{workspaceId:'a',leads:[],profile:defaultWorkspaceProfile,isOwner:true,onProfile(){},onOpen(){}}));await act(async()=>[...document.querySelectorAll('button')].find(x=>x.title.startsWith('Outside meeting')).click());assert.match(document.querySelector('[aria-label="Event details"]').textContent,/Read-only/);assert.equal(button('Edit'),undefined);assert.equal(button('Remove'),undefined);assert.equal(button('Complete'),undefined);assert.equal(writes,0)}finally{await h.close()}
});

test('a busy month day shows "+N more" instead of spilling into the next week, and the list opens in place',async()=>{
 const h=await setup();const day=new Date();day.setDate(15);day.setHours(9,0,0,0);
 const items=Array.from({length:7},(_,i)=>({id:'b'+i,leadId:0,title:'Busy '+i,kind:'appointment',dueAt:new Date(day.getTime()+i*3600000).toISOString(),status:'open',amount:0,reminderAt:'',reminderState:'off',durationMinutes:30}));
 globalThis.fetch=async url=>Response.json(String(url).startsWith('/api/calendar/external')?{events:[],errors:[]}:{items});
 try{await h.render(React.createElement(OfficeDesk,{workspaceId:'a',leads:[],profile:defaultWorkspaceProfile,isOwner:true,onProfile(){},onOpen(){}}));
  const shown=[...document.querySelectorAll('button')].filter(x=>x.title.startsWith('Busy '));assert.equal(shown.length,3);
  const more=button('+4 more');assert.ok(more,'shows +4 more');
  await act(async()=>more.click());const list=document.querySelector('[role=dialog][aria-label^="Events on"]');assert.ok(list);assert.equal([...list.querySelectorAll('button')].filter(x=>x.title.startsWith('Busy ')).length,7);
  await act(async()=>window.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape'})));assert.equal(document.querySelector('[aria-label^="Events on"]'),null);
 }finally{await h.close()}
});

test('date numbers open the day, and Google-style keys switch views and move through time',async()=>{
 const h=await setup();globalThis.fetch=async()=>Response.json({items:[],events:[],errors:[]});
 const key=async k=>act(async()=>{document.body.dispatchEvent(new window.KeyboardEvent('keydown',{key:k,bubbles:true}))});
 const pressed=()=>document.querySelector('[aria-label="Calendar view"] [aria-pressed=true]').textContent;
 try{await h.render(React.createElement(OfficeDesk,{workspaceId:'a',leads:[],profile:defaultWorkspaceProfile,isOwner:true,onProfile(){},onOpen(){}}));
  const target=new Date();target.setDate(10);
  await act(async()=>document.querySelector(`[aria-label="Show ${target.toDateString()}"]`).click());assert.equal(pressed(),'Day');assert.match(document.querySelector('h2').textContent,new RegExp(target.toLocaleDateString('en-US',{weekday:'long'})));
  await key('w');assert.equal(pressed(),'Week');assert.equal(document.querySelectorAll('[aria-label^="Create event on"]').length,7);
  const before=document.querySelector('h2').textContent;await key('j');assert.notEqual(document.querySelector('h2').textContent,before);await key('k');assert.equal(document.querySelector('h2').textContent,before);
  await key('m');assert.equal(pressed(),'Month');await key('a');assert.equal(pressed(),'Agenda');
  await key('c');assert.ok(document.querySelector('#calendar-editor'));await key('d');assert.equal(pressed(),'Agenda','keys are ignored while the editor is open');
 }finally{await h.close()}
});
