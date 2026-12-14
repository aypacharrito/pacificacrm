import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createRequire} from 'node:module';
const {JSDOM}=createRequire(process.env.PACIFICA_UI_TEST_PACKAGE || new URL("../../package.json",import.meta.url))('jsdom');
import React,{act} from 'react';
import CRM from '../../app/CRMClient.tsx';
import {defaultWorkspaceProfile} from '../../app/lib/workspace-profile.ts';
class FakeCall extends EventEmitter {
 state='connecting';digits=[];remote={enabled:true};parameters={CallSid:'CA-test'};customParameters=new Map();
 status(){return this.state}
 getRemoteStream(){return {getAudioTracks:()=>[this.remote]}}
 sendDigits(value){this.digits.push(value)}
 answer(){this.state='open';this.emit('accept')}
 disconnect(){this.state='closed';this.emit('disconnect')}
 muted=false;
 mute(value){this.muted=value}
 isMuted(){return this.muted}
 accept(){this.answer()}
 reject(){this.state="closed";this.emit("reject")}
}
class FakeDevice extends EventEmitter {
 static calls=[];static instance;static alreadyOpen=false;
 constructor(_token,options){super();this.options=options;FakeDevice.instance=this}
 audio={availableInputDevices:new Map([['default',{deviceId:'default'}]]),availableOutputDevices:new Map([['default',{deviceId:'default'}]]),isOutputSelectionSupported:true,setAudioConstraints:async()=>{},setInputDevice:async()=>{},outgoing(){},disconnect(){},on(){},speakerDevices:{set:async()=>{}},ringtoneDevices:{set:async()=>{}}};
 updateToken(){}
 async connect(options){const call=new FakeCall();call.number=options.params.To;FakeDevice.calls.push(call);if(FakeDevice.alreadyOpen)call.answer();setTimeout(()=>call.emit('ringing'),0);return call}
 disconnectAll(){for(const call of FakeDevice.calls)if(call.status()!=='closed')call.disconnect()}
 destroy(){}
}
globalThis.PacificaTestDevice=FakeDevice;
const base={id:1,name:'Open Person',phone:'8185550101',email:'',city:'Los Angeles',status:'Ready',stage:'New lead',outcome:'Not contacted',notes:'',followUp:'',doNotCall:false,lastContact:'Never',line:'home-auto',source:'Manual',leadCost:0,product:'Home',sourceDisposition:'New',received:'2026-09-08T12:00:00Z',importedAt:'2026-09-08T12:00:00Z',communications:[]};
async function pause(ms=20){await act(async()=>new Promise(resolve=>setTimeout(resolve,ms)))}
async function click(element){assert.ok(element,'expected interactive element');await act(async()=>element.click());await pause()}
const byText=(selector,text)=>[...document.querySelectorAll(selector)].find(element=>element.textContent.trim()===text);
async function setup(leads=[base],options={}){
 FakeDevice.calls=[];FakeDevice.alreadyOpen=Boolean(options.alreadyOpen);
 const dom=new JSDOM('<div id="root"></div>',{url:'https://example.test',pretendToBeVisual:true});
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,Node:dom.window.Node,localStorage:dom.window.localStorage,IS_REACT_ACT_ENVIRONMENT:true});
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:dom.window.navigator});
 Object.assign(globalThis,{requestAnimationFrame:dom.window.requestAnimationFrame.bind(dom.window),cancelAnimationFrame:dom.window.cancelAnimationFrame.bind(dom.window)});
 dom.window.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
 if(options.desktop)dom.window.pacificaDesktop=options.desktop;
 dom.window.HTMLElement.prototype.getClientRects=function(){return [{width:30,height:30}]};
 Object.defineProperty(dom.window.navigator,'mediaDevices',{value:{getUserMedia:async()=>({getTracks:()=>[{stop(){}}]})}});
 localStorage.setItem('pacific-audio-preferences',JSON.stringify({clearVoiceEnabled:false}));
 localStorage.setItem('pacifica:test-call:leads',JSON.stringify(leads));
 localStorage.setItem('pacifica:test-call:profile',JSON.stringify({...defaultWorkspaceProfile,serverAutomationEnabled:false,...options.profile}));
 const requests=[];
 globalThis.fetch=async(url,requestOptions)=>{
  requests.push({url,options:requestOptions});
  if(url==='/api/phone/status')return Response.json({configured:true,phoneNumber:'+18185550999'});
  if(String(url).startsWith('/api/phone/status?')&&options.statusFailure)return new Response('Unavailable',{status:503});
  if(String(url).startsWith('/api/phone/status?'))return Response.json({result:{callSid:'CA-test',detectionStatus:options.confirmNoAnswer&&FakeDevice.calls.at(-1)?.state==='closed'?'no-answer':FakeDevice.calls.at(-1)?.state==='open'?'in-progress':'ringing'}});
  if(url==='/api/phone/token')return Response.json({token:'test-token',routeToken:'test-route'});
  if(url==='/api/phone/recordings'){const tries=(globalThis.recordingTries=(globalThis.recordingTries||0)+1);return tries<=(options.recordingNotReady||0)?Response.json({error:"This call isn't ready to record yet."},{status:409}):Response.json({ok:true,recordingSid:'CA-test',status:'in-progress'})}
  if(url==='/api/integrations/dispositions')return Response.json({synced:false,message:'Saved locally'});
  return Response.json({configured:false,leads:[]});
 };
 const {createRoot}=await import('react-dom/client');const root=createRoot(document.getElementById('root'));
 await act(async()=>root.render(React.createElement(CRM,{workspaceId:'test-call',isOwner:true})));
 await pause(80);
 return {dom,requests,nav:async name=>click(document.querySelector(`.sidebar nav button[aria-label="${name}"]`)),saved:()=>JSON.parse(localStorage.getItem('pacifica:test-call:leads')),cleanup:async()=>{await act(async()=>root.unmount());dom.window.close()}};
}
test('actual dialer sends keyboard 5 then 7, restores audio at answer and exposes keypad across views',async()=>{
 const h=await setup();try{
  await h.nav('Dialer');await click(document.querySelector('.start-call'));assert.equal(FakeDevice.calls.length,1);
  const call=FakeDevice.calls[0],audio={muted:false};await act(async()=>call.emit('audio',audio));assert.equal(audio.muted,true);
  await click(document.querySelector('[aria-controls="dialer-keypad"]'));
  const input=document.getElementById('manual-dial-number');
  await act(async()=>input.dispatchEvent(new window.KeyboardEvent('keydown',{key:'5',bubbles:true})));
  assert.equal(call.digits.length,0);assert.match(document.getElementById('keypad-feedback').textContent,/Wait for the call/);
  await act(async()=>call.answer());assert.equal(audio.muted,false);
  await act(async()=>{for(const key of ['5','7'])input.dispatchEvent(new window.KeyboardEvent('keydown',{key,bubbles:true}))});
  await pause(340);assert.deepEqual(call.digits,['5','7']);assert.equal(input.value,'57');
  await h.nav('Contacts');await click(document.querySelector('.table-row'));
  const notes=document.querySelector('.contact-drawer textarea');
  await act(async()=>notes.dispatchEvent(new window.KeyboardEvent('keydown',{key:'9',bubbles:true})));
  assert.deepEqual(call.digits,['5','7']);await click(document.querySelector('[aria-label="Close contact"]'));
  await click(byText('.active-call-actions button','Keypad'));assert.equal(document.activeElement.id,'manual-dial-number');
  await act(async()=>call.disconnect());assert.ok(document.querySelector('.post-call-modal'));
 }finally{await h.cleanup()}
});
test('Call again saves a result, retries the same person exactly once and leaves the queue paused',async()=>{
 const h=await setup([base,{...base,id:2,name:'Next Person',phone:'8185550102'}]);try{
  await h.nav('Dialer');await click(document.querySelector('.start-call'));const first=FakeDevice.calls[0];
  await act(async()=>first.answer());await act(async()=>first.disconnect());
  await click(document.querySelector('.post-call-again'));
  assert.equal(FakeDevice.calls.length,2);assert.equal(FakeDevice.calls[1].number,first.number);
  assert.equal(document.querySelector('.post-call-modal'),null);assert.equal(document.querySelector('.inline-pause'),null);
  await pause(650);const called=h.saved().find(item=>item.phone===first.number);assert.equal(called.outcome,'Completed');
  await act(async()=>FakeDevice.calls[1].disconnect());await pause(500);assert.equal(FakeDevice.calls.length,2);
 }finally{await h.cleanup()}
});
test('closed contacts remain in Contacts, stay out of the auto queue, and can be manually called',async()=>{
 const closed={...base,id:2,name:'Closed Person',phone:'8185550102',stage:'Closed',status:'Closed',outcome:'Not interested',sourceDisposition:'Lost - Not Interested',automationEnabled:false,automationStatus:'complete',automationNextAt:''};
 const h=await setup([base,closed]);try{
  assert.equal([...document.querySelectorAll('nav button')].some(x=>x.textContent.trim()==='Pipeline'),false);await h.nav('Contacts');
  await click([...document.querySelectorAll('.crm-table .table-row')].find(x=>x.textContent.includes('Closed Person')));assert.equal(byText('.record-actions button','Call').disabled,false);
  await click(byText('.record-actions button','Call'));assert.match(document.querySelector('.contact-card').textContent,/Closed Person/);
  await click(document.querySelector('.start-call'));assert.equal(FakeDevice.calls[0].number,closed.phone);assert.equal(document.querySelector('.inline-pause'),null);
  await act(async()=>FakeDevice.calls[0].disconnect());assert.equal(document.querySelector('.post-call-modal select').value,'Closed');
  await click(document.querySelector('.post-call-again'));assert.equal(FakeDevice.calls[1].number,closed.phone);
  await act(async()=>FakeDevice.calls[1].disconnect());await click(document.querySelector('.post-call-save'));
  const saved=h.saved().find(item=>item.id===2);assert.equal(saved.stage,'Closed');assert.equal(saved.automationEnabled,false);assert.equal(saved.automationNextAt,'');
  await click(document.querySelector('.start-call'));assert.equal(FakeDevice.calls[2].number,base.phone);
  await act(async()=>FakeDevice.calls[2].disconnect());
 }finally{await h.cleanup()}
});
test('typed closed numbers work while Do Not Call records remain blocked',async()=>{
 const closed={...base,id:2,name:'Closed Person',phone:'8185550102',stage:'Closed',status:'Closed',outcome:'Not interested',sourceDisposition:'Lost - Not Interested',automationEnabled:false};
 const h=await setup([closed,{...base,id:3,name:'Do Not Call Person',phone:'8185550103',doNotCall:true}]);try{
  await h.nav('Dialer');await click(document.querySelector('[aria-controls="dialer-keypad"]'));
  async function enter(value){const input=document.getElementById('manual-dial-number');await act(async()=>{Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new window.Event('input',{bubbles:true}))});}
  await enter('8185550103');await click(document.querySelector('.phone-call'));assert.equal(FakeDevice.calls.length,0);
  await enter('8185550102');await click(document.querySelector('.phone-call'));assert.equal(FakeDevice.calls.length,1);assert.equal(FakeDevice.calls[0].number,closed.phone);
  await act(async()=>FakeDevice.calls[0].disconnect());
 }finally{await h.cleanup()}
});
test('neutral callback saves notes and time while remaining eligible for follow-ups',async()=>{
 const h=await setup();try{
  await h.nav('Dialer');await click(document.querySelector('.start-call'));
  await act(async()=>FakeDevice.calls[0].answer());await act(async()=>FakeDevice.calls[0].disconnect());
  await click(byText('.post-call-outcomes button','Call back later'));
  const modal=document.querySelector('.post-call-modal');
  await act(async()=>{
   const input=modal.querySelector('input[type="datetime-local"]');Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(input,'2099-09-09T12:00');input.dispatchEvent(new window.Event('input',{bubbles:true}));
   const notes=modal.querySelector('textarea');Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set.call(notes,'Asked me to call tomorrow.');notes.dispatchEvent(new window.Event('input',{bubbles:true}));
  });
  await click(document.querySelector('.post-call-save'));
  await pause(650);const saved=h.saved()[0];assert.equal(saved.outcome,'Call back later');assert.equal(saved.stage,'Follow-up');assert.equal(saved.sourceDisposition,'Contacted');assert.equal(saved.followUp,'2099-09-09T12:00');assert.equal(saved.notes,'Asked me to call tomorrow.');assert.ok(saved.automationNextAt);assert.equal(saved.automationStatus,'scheduled');
  assert.equal(FakeDevice.calls.length,1);
 }finally{await h.cleanup()}
});

test('deleting a test lead removes it from contacts and dialing, survives save, and supports Undo',async()=>{
 const h=await setup();try{
  h.dom.window.confirm=()=>true;
  await h.nav('Contacts');await click(document.querySelector('.table-row'));
  await click(byText('.contact-drawer button','Delete contact'));
  assert.equal(document.querySelectorAll('.table-row').length,0);
  await pause(650);assert.ok(h.saved()[0].deletedAt);
  await h.nav('Dialer');assert.match(document.querySelector('.dialer-toolbar').textContent,/0 remaining/);
  await click(byText('.contact-deleted-notice button','Undo'));
  await pause(650);assert.equal(h.saved()[0].deletedAt,'');
  await h.nav('Contacts');assert.equal(document.querySelectorAll('.table-row').length,1);
 }finally{await h.cleanup()}
});

test('Hold is removed from both live call surfaces while Mute stays available',async()=>{
 const h=await setup();try{
  await h.nav('Dialer');await click(document.querySelector('.start-call'));
  await act(async()=>FakeDevice.calls[0].answer());
  assert.ok(document.querySelector('[aria-label="Mute"]'));
  assert.equal(byText('.call-controls button','Hold'),undefined);
  await h.nav('Contacts');assert.ok(byText('.active-call-actions button','Mute'));
  assert.equal(byText('.active-call-actions button','Hold'),undefined);
 }finally{await h.cleanup()}
});

for(const mode of [20,30])test(`mode ${mode} opens two-way audio on SDK answer even when status requests fail`,async()=>{
 const h=await setup([base],{profile:{dialerRingTimeoutSeconds:mode},statusFailure:true});try{
  await h.nav('Dialer');await click(document.querySelector('.start-call'));
  const call=FakeDevice.calls[0],audio={muted:false};await act(async()=>call.emit('audio',audio));
  assert.equal(audio.muted,true);
  await act(async()=>call.answer());
  assert.equal(call.isMuted(),false,'an answered customer must hear the agent without an HTTP callback');
  assert.equal(audio.muted,false,'answered audio must play without an HTTP callback');
  assert.ok(document.querySelector('.contact-card .timer'));
  assert.equal(byText('.contact-card button','Connect now'),undefined);
  await act(async()=>call.disconnect());assert.ok(document.querySelector('.post-call-modal'));
 }finally{await h.cleanup()}
});
test('an explicit microphone mute while ringing survives SDK answer and a duplicate answer event',async()=>{
 const h=await setup([base],{statusFailure:true});try{
  await h.nav('Dialer');await click(document.querySelector('.start-call'));const call=FakeDevice.calls[0];
  await click(document.querySelector('[aria-label="Mute"]'));assert.equal(call.isMuted(),true);
  await act(async()=>call.answer());assert.equal(call.isMuted(),true);
  await act(async()=>call.emit('accept'));assert.equal(call.isMuted(),true);
  await click(document.querySelector('[aria-label="Unmute"]'));assert.equal(call.isMuted(),false);
 }finally{await h.cleanup()}
});
test('a call already open when connect resolves is initialized as connected',async()=>{
 const h=await setup([base],{alreadyOpen:true,statusFailure:true});try{
  await h.nav('Dialer');await click(document.querySelector('.start-call'));
  assert.equal(FakeDevice.calls[0].isMuted(),false);
  assert.ok(document.querySelector('.contact-card .timer'));
 }finally{await h.cleanup()}
});

test('with Record every call on, a connected call starts recording without asking, retrying until Telnyx reports the call',async()=>{
 globalThis.recordingTries=0;
 const h=await setup([base],{profile:{callRecordingEnabled:true},recordingNotReady:1});try{
  let asked=0;h.dom.window.confirm=()=>{asked++;return true};
  await h.nav('Dialer');await click(document.querySelector('.start-call'));
  await act(async()=>FakeDevice.calls[0].answer());await pause(1700);
  const starts=h.requests.filter(request=>request.url==='/api/phone/recordings').map(request=>JSON.parse(request.options.body));
  assert.equal(asked,0);assert.equal(starts.length,2);assert.equal(starts[1].action,'start');assert.equal(starts[1].callSid,'CA-test');assert.equal(starts[1].consentConfirmed,true);
  assert.ok(document.querySelector('[aria-label="Stop recording"]'));
 }finally{await h.cleanup()}
});
test('with Record every call off, nothing is recorded unless Record is pressed',async()=>{
 const h=await setup([base]);try{
  await h.nav('Dialer');await click(document.querySelector('.start-call'));
  await act(async()=>FakeDevice.calls[0].answer());await pause(100);
  assert.equal(h.requests.filter(request=>request.url==='/api/phone/recordings').length,0);
 }finally{await h.cleanup()}
});

test('answering an incoming call preserves the outgoing log and ignores its late events',async()=>{
 const h=await setup([base],{statusFailure:true});try{
  await h.nav('Dialer');await click(document.querySelector('.start-call'));const old=FakeDevice.calls[0];
  await act(async()=>old.answer());await click(document.querySelector('[aria-label="Mute"]'));
  const incoming=new FakeCall();incoming.parameters={CallSid:'CA-incoming',From:'+18185550123'};
  await act(async()=>FakeDevice.instance.emit('incoming',incoming));
  await click(byText('.incoming-call-card button','End current & answer'));
  assert.equal(old.status(),'closed');assert.equal(incoming.isMuted(),false);
  await pause(650);const logs=JSON.parse(localStorage.getItem('pacifica:test-call:call-logs'));
  assert.ok(logs.some(log=>log.callSid==='CA-test'&&log.status==='Replaced by incoming call'));
  const status=document.querySelector('.phone-stat').textContent;
  await act(async()=>{old.emit('ringing');old.emit('accept');old.emit('disconnect')});
  assert.equal(incoming.status(),'open');assert.equal(document.querySelector('.phone-stat').textContent,status);
  assert.equal(document.querySelector('.post-call-modal'),null);
 }finally{await h.cleanup()}
});
test('an older incoming cancellation cannot clear a newer caller',async()=>{
 const h=await setup();try{
  await h.nav('Dialer');await click(document.querySelector('.start-call'));
  const first=new FakeCall();first.parameters={From:'+18185550120'};
  await act(async()=>FakeDevice.instance.emit('incoming',first));
  await click(byText('.incoming-call-card button','Decline'));
  const next=new FakeCall();next.parameters={From:'+18185550121'};
  await act(async()=>FakeDevice.instance.emit('incoming',next));
  await act(async()=>first.emit('cancel'));
  assert.match(document.querySelector('.incoming-call-card').textContent,/8185550121/);
 }finally{await h.cleanup()}
});

test('Home or Auto stays visible in Contacts, dialer and active call bar; Contacts omits VIN lookup',async()=>{
 const h=await setup();try{
  await h.nav('Contacts');await click(document.querySelector('.table-row'));
  assert.match(document.querySelector('.drawer-person small').textContent,/Home contact/);
  assert.equal(document.querySelector('.contact-drawer .vin-lookup-field'),null);
  await click(document.querySelector('[aria-label="Close contact"]'));
  await h.nav('Dialer');assert.equal(document.querySelector('.contact-card .lead-product-label').textContent,'Home');
  await click(document.querySelector('.start-call'));await act(async()=>FakeDevice.calls[0].answer());
  await h.nav('Contacts');assert.equal(document.querySelector('.active-call-bar .lead-product-label').textContent,'Home');
 }finally{await h.cleanup()}
});
for(const mode of [20,30])test(`SmartFinancial auto-skipped attempts report Attempted Contact once in mode ${mode}`,async()=>{
 const h=await setup([{...base,source:'SmartFinancial',vendorId:'sf-1',priorityOverride:'high'},{...base,id:2,phone:'8185550102'}],{confirmNoAnswer:true,profile:{dialerRingTimeoutSeconds:mode}});try{
  await h.nav('Dialer');await click(document.querySelector('.start-call'));await pause(50);
  await act(async()=>FakeDevice.calls[0].disconnect());await pause(550);
  const calls=h.requests.filter(r=>r.url==='/api/integrations/dispositions');
  assert.equal(calls.length,1,JSON.stringify({numbers:FakeDevice.calls.map(x=>x.number),saved:h.saved().map(x=>({id:x.id,source:x.source,attempts:x.attempts})),status:document.querySelector('.call-status-line')?.textContent}));const payload=JSON.parse(calls[0].options.body);
  assert.equal(payload.event,'call-ended');assert.equal(payload.disposition,'Attempted Contact');assert.equal(payload.vendorId,'sf-1');
  assert.equal(FakeDevice.calls.length,2);
 }finally{await h.cleanup()}
});

test('desktop elapsed state and saved duration catch up without a workspace timer',async()=>{
 const states=[];
 const desktop={isDesktop:true,supportsDesktopWrapUp:true,supportsAtomicCallState:true,setCallState:state=>states.push(state),syncCallState:async state=>{states.push(state);return true},exitCallOverlay:async()=>true};
 const h=await setup([base],{desktop});const originalNow=Date.now;
 try{
  await h.nav('Dialer');await click(document.querySelector('.start-call'));
  await act(async()=>FakeDevice.calls[0].answer());
  const connectedAt=Date.now();Date.now=()=>connectedAt+65000;
  await pause(1100);
  assert.equal(states.at(-1).elapsed,'01:05');
  assert.equal(document.querySelector('.timer time').textContent,'01:05');
  await act(async()=>FakeDevice.calls[0].disconnect());await pause(450);
  await pause(650);const logs=JSON.parse(localStorage.getItem('pacifica:test-call:call-logs'));
  assert.equal(logs[0].duration,65);
  assert.equal(states.at(-1).active,false);
 }finally{Date.now=originalNow;await h.cleanup()}
});
