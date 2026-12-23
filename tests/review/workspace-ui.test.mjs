import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {JSDOM}=createRequire(process.env.PACIFICA_UI_TEST_PACKAGE || new URL("../../package.json",import.meta.url))('jsdom');
import React,{act} from 'react';
import CRM from '../../app/CRMClient.tsx';
import {defaultWorkspaceProfile} from '../../app/lib/workspace-profile.ts';
import {appearanceBootstrap,appearanceCacheKey} from '../../app/lib/workspace-appearance.ts';
// Lazy (next/dynamic) panels can finish loading after act() resolves, especially on Node 22.
async function waitForText(pattern,timeout=5000){const end=Date.now()+timeout;while(!pattern.test(document.body.textContent)&&Date.now()<end)await act(async()=>new Promise(resolve=>setTimeout(resolve,25)));return document.body.textContent}
async function setup(fail,mode=defaultWorkspaceProfile.mode,preferences={}){
 const dom=new JSDOM('<div id="root"></div>',{url:'https://example.test',pretendToBeVisual:true,runScripts:'outside-only'});
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,Node:dom.window.Node,localStorage:dom.window.localStorage,Element:dom.window.Element,requestAnimationFrame:dom.window.requestAnimationFrame.bind(dom.window),cancelAnimationFrame:dom.window.cancelAnimationFrame.bind(dom.window),IS_REACT_ACT_ENVIRONMENT:true});
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:dom.window.navigator});
 globalThis.MutationObserver=dom.window.MutationObserver;
 if(preferences.deferBackground){dom.window.requestIdleCallback=()=>1;dom.window.cancelIdleCallback=()=>{}}
 dom.window.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
 dom.window.HTMLCanvasElement.prototype.getContext=()=>null;
 if(preferences.appearance)localStorage.setItem(appearanceCacheKey,JSON.stringify({appearance:preferences.appearance,displaySize:'large'}));
 if(preferences.collapsed)localStorage.setItem('pacifica:sidebar-collapsed','true');
 if(preferences.local){localStorage.setItem('pacifica:test-workspace:profile',JSON.stringify({...defaultWorkspaceProfile,onboardingCompleted:true}));localStorage.setItem('pacifica:test-workspace:tour-v1','done')}
 dom.window.eval(appearanceBootstrap);
 dom.window.HTMLElement.prototype.getClientRects=function(){return [{width:30,height:30}]};
 const requests=[];
 globalThis.fetch=async(url,options)=>{
  requests.push({url,options});
  if(url==='/api/diagnostics/system')return Response.json({status:'launch ready',ready:1,total:1,checks:{storage:{ready:true,detail:'Test storage'}}});
  if(url==='/api/ai/assistant-preference'&&preferences.assistant){
   if(options?.method==='POST')preferences.assistant.name=JSON.parse(options.body).name;
   return Response.json({name:preferences.assistant.name});
  }
  if(url==='/api/crm/workspace'){
   if(typeof fail==='function'&&options?.method!=='PUT')return fail();
   if(fail&&options?.method!=='PUT')return new Response('{}',{status:503});
   return new Response(JSON.stringify({found:true,leads:[],callLogs:[],profile:{...defaultWorkspaceProfile,mode,serverAutomationEnabled:false,...preferences.profile}}));
  }
  return new Response(JSON.stringify({configured:false,phone:'',leads:[]}));
 };
 const {createRoot}=await import('react-dom/client');const root=createRoot(document.getElementById('root'));
 await act(async()=>root.render(React.createElement(CRM,{clerkEnabled:!preferences.local,isOwner:true,archonOwner:preferences.archonOwner,workspaceId:'test-workspace',featureAccess:preferences.features,...preferences.galleryAccess})));
 await act(async()=>new Promise(resolve=>setTimeout(resolve,750)));
 return {dom,root,requests,cleanup:async()=>{await act(async()=>root.unmount());dom.window.close()}};
}
test('Plugins can be searched on the first Settings render while connection checks are still pending',async()=>{
 const h=await setup(false,defaultWorkspaceProfile.mode,{local:true,deferBackground:true});
 const originalFetch=globalThis.fetch;
 try{
  const pending=[];
  globalThis.fetch=(url,options)=>String(url).startsWith('/api/connected/')?new Promise((_,reject)=>{
   pending.push(url);
   options.signal.addEventListener('abort',()=>reject(options.signal.reason),{once:true});
  }):originalFetch(url,options);
  await act(async()=>document.querySelector('.sidebar [aria-label="Owner settings"]').click());
  const plugins=[...document.querySelectorAll('.settings-nav button')].find(b=>b.textContent==='Plugins');
  act(()=>plugins.click());
  assert.ok(document.querySelector('input[aria-label="Search plugins"]'));
  assert.deepEqual(pending.sort(),['/api/connected/accounts','/api/connected/plugins']);
  assert.equal(document.querySelector('button[aria-label^="Gmail,"]'),null);
  assert.match(document.body.textContent,/Checking available plugins/);
 }finally{globalThis.fetch=originalFetch;await h.cleanup()}
});
test('Cove opens as an integrated navigation page with follow-ups and a composer',async()=>{
 const h=await setup(false,defaultWorkspaceProfile.mode,{local:true,deferBackground:true});
 try {
  const bubble=document.querySelector('button[aria-label="Ask Cove on this page"]');
  const mark=bubble.querySelector('[data-cove-mark]');
  const crest=mark.querySelector('[data-cove-wave]');
  const resting=crest.getAttribute('d');
  assert.equal(mark.dataset.coveFace,'false');
  await act(async()=>bubble.click());
  assert.equal(mark.dataset.coveFace,'true');
  assert.notEqual(crest.getAttribute('d'),resting);
  await act(async()=>document.querySelector('button[aria-label="Close assistant"]').click());
  assert.equal(crest.getAttribute('d'),resting);
  assert.equal(document.activeElement,bubble);
  const trigger=document.querySelector('.day-ask');
  assert.equal(trigger.textContent.trim(),'Ask Cove');
  assert.equal(document.querySelector('.messages-center'),null);
  const inboxRequests=()=>h.requests.filter(request=>request.url==='/api/email/messages').length;
  const inboxBefore=inboxRequests();
  trigger.focus();
  await act(async()=>trigger.click());
  await waitForText(/What Cove watches/);
  const dialog=document.getElementById('pacifica-assistant');
  assert.ok(dialog.querySelector('textarea[aria-label="Message Cove"]'));
  assert.deepEqual([...dialog.querySelectorAll('.cove-side button span')].map(node=>node.textContent),['Follow-ups','Tasks','Email','Meetings','Texts & calls','Activity','Research','Stars','What Cove watches','Shortcuts']);
  assert.deepEqual([...dialog.querySelectorAll('.cove-tabs button')].map(node=>node.firstChild.textContent),['Today','Later','Done','Removed']);
  assert.equal(dialog.querySelector('.ai-starters'),null,'no "Plan my calls" / "Write a follow-up" buttons');
  assert.equal(dialog.querySelector('.ai-compact-transcript'),null,'no saved chat transcript');
  assert.equal(inboxRequests(),inboxBefore);
  const nav=document.querySelector('.sidebar .cove-nav-link');
  assert.equal(nav.getAttribute('aria-current'),'page');
  assert.equal(dialog.getAttribute('role'),null);
  assert.equal(document.querySelector('main[data-view="cove"]')!==null,true);
  assert.equal(dialog.querySelector('button[aria-label="Close Cove"]'),null);
  assert.equal(document.querySelector('.workspace > .topbar [data-cove-mark]').dataset.coveFace,'true');
  assert.equal(nav.querySelector('[data-cove-mark]').dataset.coveFace,'true');
  assert.equal(document.querySelector('button[aria-label="Ask Cove on this page"]'),null,'the full page already has a mark and its Send button must stay clear');
  assert.equal(document.querySelectorAll('#cove-page-title').length,1);
  assert.equal(dialog.querySelector('#cove-page-title'),null);
  await act(async()=>document.querySelector('.sidebar nav button[aria-label="Today"]').click());
  assert.equal(dialog.hidden,true);
  await act(async()=>nav.click());
  assert.equal(dialog.hidden,false);
  assert.equal(document.querySelector('.sidebar .cove-nav-link').getAttribute('aria-current'),'page');
 } finally {await h.cleanup()}
});

test('the private Pacifica entry is limited to the authorized owner in desktop and phone navigation',async()=>{
 for (const archonOwner of [false,true]) {
  const h=await setup(false,defaultWorkspaceProfile.mode,{archonOwner});
  try {
   assert.equal(document.querySelectorAll('.sidebar nav a[href="/dashboard/archon"]').length,archonOwner?1:0);
   if(archonOwner)assert.match(document.querySelector('.sidebar nav a[href="/dashboard/archon"]').textContent,/Pacifica/);
   await act(async()=>document.querySelector('button[aria-label="More navigation"]').click());
   assert.equal(document.querySelectorAll('.mobile-menu a[href="/dashboard/archon"]').length,archonOwner?1:0);
  } finally {await h.cleanup()}
 }
});
test('a failed initial cloud read never starts an empty workspace save',async()=>{
 const h=await setup(true);
 assert.match(document.querySelector('.workspace-load-card').textContent,/couldn’t load/);
 assert.equal(h.requests.filter(r=>r.options?.method==='PUT').length,0);
 assert.ok(document.querySelector('.workspace-load-card button'));
 await h.cleanup();
});
test('a successful cloud load unlocks the workspace and permits autosave',async()=>{
 const h=await setup(false);
 assert.equal(document.querySelector('.workspace-load-card'),null);
 assert.equal(h.requests.filter(r=>r.options?.method==='PUT').length,1);
 assert.equal(localStorage.getItem('pacifica:test-workspace:leads'),null,'cloud workspace must not synchronously serialize duplicate contacts into browser storage');
 await h.cleanup();
});
test('Retry recovers a failed cloud load in place without an empty save',async()=>{
 let available=false;
 const h=await setup(()=>available?Response.json({found:true,leads:[],callLogs:[],profile:defaultWorkspaceProfile}):Response.json({code:'STORAGE_UNAVAILABLE',requestId:'request-123'},{status:503}));
 try{
  assert.match(document.querySelector('.workspace-load-card').textContent,/Support reference · request-123/);
  assert.doesNotMatch(document.querySelector('.workspace-load-card').textContent,/STORAGE_UNAVAILABLE|HTTP 503|Error details/);
  assert.equal(h.requests.filter(r=>r.options?.method==='PUT').length,0);
  available=true;await act(async()=>document.querySelector('.workspace-load-card button').click());
  await act(async()=>new Promise(resolve=>setTimeout(resolve,650)));
  assert.equal(document.querySelector('.workspace-load-card'),null);
  assert.equal(h.requests.filter(r=>r.options?.method==='PUT').length,1);
 }finally{await h.cleanup()}
});
test('a transient startup failure retries automatically, then stops retrying after success',async()=>{
 let reads=0;
 const h=await setup(()=>++reads===1?new Response('{}',{status:503}):Response.json({found:true,leads:[],callLogs:[],profile:defaultWorkspaceProfile}));
 try{
  assert.equal(reads,1);
  await act(async()=>new Promise(resolve=>setTimeout(resolve,1500)));
  assert.equal(document.querySelector('.workspace-load-card'),null);assert.equal(reads,2);
  await act(async()=>window.dispatchEvent(new window.Event('online')));
  assert.equal(reads,2,'reconnecting must not replace an already loaded workspace');
 }finally{await h.cleanup()}
});
test('expired sign-in shows the sign-in action and never starts autosave',async()=>{
 const h=await setup(()=>new Response('{}',{status:401}));
 try{assert.equal(document.querySelector('.workspace-load-action').getAttribute('href'),'/login');assert.equal(document.querySelector('.workspace-load-card button'),null);assert.equal(h.requests.some(r=>r.options?.method==='PUT'),false)}finally{await h.cleanup()}
});
test('imported numeric fields load successfully and preserve contact details',async()=>{
 const contact={id:1,name:'Numeric import',phone:8185550100,source:123,vendorId:123,email:'',importedFields:{Drivers:2},notes:'Keep my note'};
 const h=await setup(()=>Response.json({found:true,leads:[contact,{...contact,id:2}],callLogs:[],profile:{...defaultWorkspaceProfile,serverAutomationEnabled:false}}));
 try{
  assert.equal(document.querySelector('.workspace-load-card'),null);
  const saves=h.requests.filter(r=>r.options?.method==='PUT');assert.equal(saves.length,1);
  const saved=JSON.parse(saves[0].options.body).leads[0];assert.equal(saved.phone,'8185550100');assert.equal(saved.notes,'Keep my note');assert.equal(saved.importedFields.Drivers,'2');
 }finally{await h.cleanup()}
});
test('dialer contact, keypad and queue are independently editable siblings',async()=>{
 const h=await setup(false);
 const nav=[...document.querySelectorAll('.sidebar nav button')].find(b=>b.getAttribute('aria-label')==='Dialer');
 await act(async()=>nav.click());
 await act(async()=>document.querySelector('[aria-controls="dialer-keypad"]').click());
 const primary=document.querySelector('[data-dialer-widget=contact]');const keypad=document.getElementById('dialer-keypad').closest('[data-dialer-widget]');
 assert.ok(primary.querySelector('.hero-call'));assert.ok(document.querySelector('[data-dialer-widget=queue] .queue-card'));assert.equal(keypad.parentElement,primary.parentElement);assert.equal(primary.contains(keypad),false);
 assert.equal(document.activeElement.id,'manual-dial-number');
 await h.cleanup();
});
test('the owner switches hide Trading, Arbitrage and Vyra from the sidebar',async()=>{
 const h=await setup(false,'insurance',{features:{miner:false,industryTools:false,trading:false,arbitrage:true,vyra:false,finance:true},profile:{sidebarLayout:{items:[{id:'trading',label:'',hidden:false},{id:'arbitrage',label:'Arbitrage',hidden:false},{id:'vyra',label:'',hidden:false}],apps:[]}}});
 try{
  const labels=[...document.querySelectorAll('.sidebar nav button')].map(b=>b.getAttribute('aria-label')||b.textContent);
  assert.equal(labels.some(l=>/Trading/.test(l)),false,'Trading is hidden when switched off');
  assert.equal(labels.some(l=>/Arbitrage/.test(l)),true,'Arbitrage stays when switched on');
  assert.equal(labels.some(l=>/Vyra/.test(l)),false,'Vyra is hidden when switched off');
 }finally{await h.cleanup()}
});
// Vyra, Trading and Arbitrage start out of the sidebar; switching one on used to leave it there.
const ownerSidebar=async(features,profile={})=>{const h=await setup(false,'insurance',{features,profile:{industry:'insurance',onboardingCompleted:true,...profile},galleryAccess:{isPlatformOwner:true,memberId:'test-workspace'}});
 return {...h,labels:()=>[...document.querySelectorAll('.sidebar nav button')].map(b=>b.getAttribute('aria-label')||b.textContent)}};
const allOff={miner:false,industryTools:false,trading:false,arbitrage:false,vyra:false,finance:false};
test('every owner switch adds its tab to the sidebar at once and takes it away again',async()=>{
 const h=await ownerSidebar(allOff,{sidebarLayout:{items:[{id:'vyra',label:'',hidden:true,visibility:'hide'}],apps:[]}});
 const originalFetch=globalThis.fetch;let saved=allOff;
 globalThis.fetch=async(url,options)=>{if(url!=='/api/admin/features')return originalFetch(url,options);if(options?.method==='POST')saved=JSON.parse(options.body).features;return Response.json({features:saved})};
 try{
  await act(async()=>document.querySelector('.sidebar [aria-label="Owner settings"]').click());
  await act(async()=>[...document.querySelectorAll('.settings-nav button')].find(b=>/Accounts & trials/.test(b.textContent)).click());
  await waitForText(/Optional tools/);
  for(const [name,tab] of [['Miner',/^Miner/],['Industry Tools',/^Industry Tools/],['Trading',/^AI Trading/],['Arbitrage',/^AI Arbitrage/],['Vyra',/^Vyra/],['Finance',/^Finance/]]){
   const flip=()=>act(async()=>document.querySelector(`[aria-label="Enable ${name}"]`).click());
   assert.equal(h.labels().some(l=>tab.test(l)),false,name+' starts off');
   await flip();assert.equal(h.labels().some(l=>tab.test(l)),true,name+' shows when switched on');
   await flip();assert.equal(h.labels().some(l=>tab.test(l)),false,name+' leaves when switched off');
  }
 }finally{globalThis.fetch=originalFetch;await h.cleanup()}
});
test('a tool already switched on is in the owner sidebar in its usual place, and hiding it afterwards sticks',async()=>{
 let h=await ownerSidebar({...allOff,vyra:true});
 try{const labels=h.labels();assert.ok(labels.some(l=>/^Vyra/.test(l)));assert.match(labels[0],/^Today/)}finally{await h.cleanup()}
 h=await ownerSidebar({...allOff,vyra:true},{sidebarLayout:{items:[{id:'vyra',label:'',hidden:true,visibility:'hide'}],apps:[],switched:['vyra']}});
 try{assert.equal(h.labels().some(l=>/^Vyra/.test(l)),false)}finally{await h.cleanup()}
});
// David's sidebar: Vyra hidden through Cove long before the switch was turned on (2026-12-22).
test('a switch that is on wins over a tab hidden before it',async()=>{
 const h=await ownerSidebar({...allOff,vyra:true},{sidebarLayout:{items:[{id:'vyra',label:'',hidden:true,visibility:'hide'}],apps:[]}});
 try{assert.equal(h.labels().some(l=>/^Vyra/.test(l)),true)}finally{await h.cleanup()}
});
test('a sidebar saved before the switches existed still gets Vyra, whichever id the workspace has',async()=>{
 const items=['today','dialer','leads','messages','connected-mail','office','quoter','clients','activity','vyra','trading','arbitrage'].map(id=>({id,label:'',hidden:['vyra','trading','arbitrage'].includes(id)}));
 const h=await setup(false,'insurance',{features:{...allOff,vyra:true},profile:{industry:'insurance',onboardingCompleted:true,sidebarLayout:{items,apps:[]}},galleryAccess:{isPlatformOwner:true,memberId:'another-id'}});
 try{const labels=[...document.querySelectorAll('.sidebar nav button')].map(b=>b.getAttribute('aria-label')||b.textContent);assert.ok(labels.some(l=>/^Vyra/.test(l)));assert.equal(labels.some(l=>/Trading|Arbitrage/.test(l)),false)}finally{await h.cleanup()}
});
test('the small Cove window changes the sidebar itself, with the voice spelling and an undo',async()=>{
 const h=await ownerSidebar({...allOff,vyra:true},{sidebarLayout:{items:[{id:'vyra',label:'',hidden:true,visibility:'hide'}],apps:[],switched:['vyra']}});
 const has=()=>h.labels().some(l=>/^Vyra/.test(l));
 const ask=async words=>{const box=document.querySelector('textarea[aria-label="Message"]');await act(async()=>{Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set.call(box,words);box.dispatchEvent(new window.Event('input',{bubbles:true}))});await act(async()=>document.querySelector('button[aria-label="Send"]').click())};
 try{
  await act(async()=>document.querySelector('button[aria-label="Ask Cove on this page"]').click());
  await ask('Hey Cove, add Vira to my sidebar.');assert.equal(has(),true);assert.match(document.body.textContent,/Done: Show Vyra/);
  await act(async()=>[...document.querySelectorAll('button')].find(b=>b.textContent==='Undo').click());assert.equal(has(),false);
  await ask('turn on Vyra');assert.equal(has(),true);
  await ask('hide Vyra');assert.equal(has(),false,'hiding through Cove sticks while the switch is on');
  await ask('add trading to my sidebar');assert.match(document.body.textContent,/AI Trading is switched off/);
  assert.equal(h.requests.some(r=>String(r.url).startsWith('/api/ai/studio')&&r.options?.method==='POST'),false);
 }finally{await h.cleanup()}
});
test('video navigation merges quote preparation into Industry Tools and billing into Settings',async()=>{
 const h=await setup(false,'insurance',{features:{miner:false,industryTools:true}});
 try{
  const nav=label=>document.querySelector(`.sidebar nav button[aria-label="${label}"]`);
  assert.equal(nav('Quote desk'),null);assert.equal(nav('Plans & Billing'),null);
  assert.equal(nav('Miner'),null);assert.equal(nav('Cove'),null);
  assert.ok(nav('Cove, full page'), 'the sidebar opens the full Cove workspace');
  await act(async()=>nav('Industry Tools').click());assert.match(await waitForText(/Quote preparation/),/Quote preparation/);assert.match(document.body.textContent,/Scan license or policy/);assert.doesNotMatch(document.querySelector('.industry-tools').textContent,/COMING SOON/);
  await act(async()=>nav('Contacts').click());assert.ok([...document.querySelectorAll('button')].find(b=>/Export CSV/.test(b.textContent)));
  const settings=[...document.querySelectorAll('.sidebar button')].find(b=>b.getAttribute('aria-label')==='Owner settings');await act(async()=>settings.click());
  const billing=[...document.querySelectorAll('.settings-nav button')].find(b=>/Plans & Billing/.test(b.textContent));assert.ok(billing);await act(async()=>billing.click());assert.ok(document.querySelector('.settings-content .pricing-grid'));
 }finally{await h.cleanup()}
});

test('optional discovery and industry tools are hidden unless enabled in developer settings',async()=>{
 const h=await setup(false,'insurance');try{for(const name of ['Miner','Industry Tools'])assert.equal(document.querySelector(`.sidebar nav button[aria-label="${name}"]`),null);assert.ok(document.querySelector('.sidebar nav button[aria-label="Contacts"]'))}finally{await h.cleanup()}
});
test('PDF drops in a message conversation never activate the global lead scanner',async()=>{
 const h=await setup(false);globalThis.Element=h.dom.window.Element;
 try{const thread=document.createElement('section');thread.className='message-thread';thread.innerHTML='<footer><textarea></textarea></footer>';document.querySelector('.app-shell').appendChild(thread);
 for(const type of ['dragenter','drop']){const event=new window.Event(type,{bubbles:true,cancelable:true});Object.defineProperty(event,'dataTransfer',{value:{types:['Files'],files:[new window.File(['%PDF-1.4'],'quote.pdf',{type:'application/pdf'})]}});await act(async()=>thread.querySelector('textarea').dispatchEvent(event))}
 assert.equal(document.querySelector('.file-drop-overlay'),null);assert.equal(document.querySelector('.new-lead-modal'),null);assert.equal(h.requests.some(r=>String(r.url).includes('scan')),false);
 }finally{await h.cleanup()}
});

test('a failed cloud read retains the cached light theme instead of flashing the default',async()=>{
 const h=await setup(true,'sales',{appearance:'light'});
 try{assert.equal(document.documentElement.dataset.theme,'light');assert.equal(JSON.parse(localStorage.getItem(appearanceCacheKey)).appearance,'light')}finally{await h.cleanup()}
});
test('the collapsed sidebar removes language controls and restores them on expansion',async()=>{
 const h=await setup(false,'sales',{collapsed:true});
 try{
  assert.equal(document.querySelector('.language-select'),null);assert.ok(document.querySelector('.app-shell.sidebar-collapsed'));
  await act(async()=>document.querySelector('[aria-label="Expand sidebar"]').click());
  assert.ok(document.querySelector('.language-select select'));assert.equal(document.documentElement.dataset.sidebarCollapsed,'false');assert.equal(localStorage.getItem('pacifica:sidebar-collapsed'),'false');
  await act(async()=>document.querySelector('[aria-label="Collapse sidebar"]').click());assert.equal(document.querySelector('.language-select'),null);
 }finally{await h.cleanup()}
});
test('5,000 contacts use bounded pages, search all records, and export every matching record',async()=>{
 const contacts=Array.from({length:5000},(_,i)=>({id:i+1,name:i===4999?'Offscreen target':`Contact ${String(i+1).padStart(4,'0')}`,phone:String(8185500000+i),email:'',line:'home-auto',importedAt:new Date(Date.UTC(2026,8,1)-i*1000).toISOString(),source:'Import',notes:'',stage:'New lead'}));
 const h=await setup(()=>Response.json({found:true,leads:contacts,callLogs:[],profile:{...defaultWorkspaceProfile,onboardingCompleted:true}}));
 const nav=label=>document.querySelector(`.sidebar nav button[aria-label="${label}"]`);
 const beforeCreate=URL.createObjectURL,beforeRevoke=URL.revokeObjectURL;let csv;
 URL.createObjectURL=blob=>{csv=blob;return 'blob:test-export'};URL.revokeObjectURL=()=>{};
 h.dom.window.HTMLAnchorElement.prototype.click=()=>{};
 try{
  assert.equal(document.querySelectorAll('.crm-table .table-row').length,0);
  await act(async()=>nav('Contacts').click());assert.equal(document.querySelectorAll('.crm-table .table-row').length,100);assert.doesNotMatch(document.querySelector('.crm-table').textContent,/Offscreen target/);
  const exportButton=[...document.querySelectorAll('.module-bar button')].find(b=>/Export CSV/.test(b.textContent));assert.match(exportButton.textContent,/5000/);
  await act(async()=>exportButton.click());assert.equal((await csv.text()).trim().split('\n').length,5001);
  await act(async()=>document.querySelector('[aria-label="Next contacts"]').click());assert.equal(document.querySelectorAll('.crm-table .table-row').length,100);assert.match(document.querySelector('.contact-pagination').textContent,/101–200 of 5000/);
  const search=document.querySelector('[aria-label="Search contacts"]');
  await act(async()=>{Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(search,'Offscreen target');search.dispatchEvent(new window.Event('input',{bubbles:true}))});
  assert.equal(document.querySelectorAll('.crm-table .table-row').length,1);assert.match(document.querySelector('.crm-table').textContent,/Offscreen target/);assert.equal(document.querySelector('.contact-pagination'),null);
  await act(async()=>{Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(search,'');search.dispatchEvent(new window.Event('input',{bubbles:true}))});assert.match(document.querySelector('.contact-pagination').textContent,/1–100 of 5000/);
  await act(async()=>nav('Messages').click());assert.equal(document.querySelector('.crm-table'),null);
  assert.equal(h.requests.some(r=>String(r.url).includes('/api/ai/')&&r.options?.method==='POST'),false);
 }finally{URL.createObjectURL=beforeCreate;URL.revokeObjectURL=beforeRevoke;await h.cleanup()}
});

test('local appearance changes paint immediately and pending saves flush on page hide and unmount',async()=>{
 const h=await setup(false,'sales',{local:true});let closed=false;
 try{
  await act(async()=>document.querySelector('[aria-label="Owner settings"]').click());
  assert.equal(document.querySelector(".workspace-appearance-controls"),null);
  await act(async()=>[...document.querySelectorAll(".settings-sections button,.settings-nav button,.settings-menu button,.settings-layout button")].find(b=>b.textContent==="Appearance").click());
  const pick=theme=>[...document.querySelectorAll('.appearance-picker button')].find(b=>b.textContent.includes(theme));
  await act(async()=>pick('Light').click());assert.equal(document.documentElement.dataset.theme,'light');
  await act(async()=>window.dispatchEvent(new window.Event('pagehide')));
  assert.equal(JSON.parse(localStorage.getItem('pacifica:test-workspace:profile')).appearance,'light');
  await act(async()=>pick('Dark').click());assert.equal(document.documentElement.dataset.theme,'dark');
  await act(async()=>h.root.unmount());closed=true;
  assert.equal(JSON.parse(localStorage.getItem('pacifica:test-workspace:profile')).appearance,'dark');
 }finally{if(closed)h.dom.window.close();else await h.cleanup()}
});

test('the CRM assistant uses a saved name after reload and can reset to Cove',async()=>{
 const preference={name:''};
 const click=async label=>{
  const button=[...document.querySelectorAll('button')].find(item=>item.getAttribute('aria-label')?.startsWith(label)||item.textContent.trim()===label);
  assert.ok(button,label);
  await act(async()=>button.click());
 };
 let h=await setup(false,defaultWorkspaceProfile.mode,{assistant:preference});
 try{
  await click('Cove, full page');
  await click('Rename assistant');
  const input=document.querySelector('#assistant-name-form input');
  assert.ok(input);
  await act(async()=>{
   Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(input,'Aster');
   input.dispatchEvent(new window.Event('input',{bubbles:true}));
  });
  await click('Save name');
  assert.equal(preference.name,'Aster');
  assert.equal(document.getElementById('cove-page-title').textContent,'Aster');
  assert.ok(document.querySelector('button[aria-label="Aster, full page"]'));
 }finally{await h.cleanup()}
 h=await setup(false,defaultWorkspaceProfile.mode,{assistant:preference});
 try{
  await click('Aster, full page');
  await waitForText(/What Aster watches/);
  assert.ok(document.querySelector('[aria-label="Message Aster"]'));
  await click('Rename assistant');
  await click('Reset to Cove');
  assert.equal(preference.name,'');
  assert.ok(document.querySelector('[aria-label="Message Cove"]'));
 }finally{await h.cleanup()}
});
test('Calendar, Messages and Email start in the background after launch and stay ready while hidden',async()=>{
 const h=await setup(false);
 try {
  assert.equal(document.querySelector('.calendar-page'),null,'nothing extra starts while the workspace is first painting');
  await act(async()=>new Promise(resolve=>setTimeout(resolve,1800)));
  await waitForText(/./);
  const end=Date.now()+5000;
  while(!(document.querySelector('.calendar-page section')&&document.querySelector('.messages-view .messages-center, .messages-view section'))&&Date.now()<end)await act(async()=>new Promise(resolve=>setTimeout(resolve,25)));
  for(const selector of ['.calendar-page','.connected-mail-page','.messages-view'])assert.equal(document.querySelector(selector)?.hidden,true,selector+' is mounted and hidden');
  assert.ok(h.requests.some(request=>request.url==='/api/crm/office'),'calendar data loads in the background');
  assert.ok(h.requests.some(request=>request.url==='/api/phone/messages'),'texts load in the background');
  const calendar=[...document.querySelectorAll('.sidebar nav button')].find(button=>button.title==='Calendar');
  await act(async()=>calendar.click());
  assert.equal(document.querySelector('.calendar-page').hidden,false);
  assert.ok(document.querySelector('.calendar-page section'),'Calendar is already rendered when opened');
 } finally {await h.cleanup()}
});

test('only the administrator can enter a full sample and return to the same workspace settings',async()=>{
 const h=await setup(false,'insurance',{local:true,deferBackground:true,galleryAccess:{isPlatformOwner:true,workspaceGallery:true,memberId:'test-workspace'}});
 try{
  const press=async selector=>{
   const button=document.querySelector(selector);
   assert.ok(button,selector);
   await act(async()=>button.click());
  };
  await press('.sidebar [aria-label="Owner settings"]');
  const before=localStorage.getItem('pacifica:test-workspace:profile');
  const nav=()=>[...document.querySelectorAll('.sidebar nav button')].map(b=>b.textContent);
  const initial=nav();
  await press('#pacifica-workspace-types [data-preview="legal"]');
  await waitForText(/Immigration court/);
  assert.equal(document.querySelectorAll('main.app-shell').length,1);
  assert.ok(document.querySelector('main[data-workspace-preview="legal"][data-view="clients"]'));
  assert.ok(!nav().includes('Quoter'));
  assert.equal(document.querySelector('dialog'),null);
  await press('.sidebar [aria-label="Calendar"]');
  assert.ok(document.querySelector('[data-calendar-toolbar]'));
  await press('.topbar [aria-label="Back to my workspace"]');
  assert.ok(document.querySelector('main[data-view="settings"] #pacifica-workspace-types'));
  assert.deepEqual(nav(),initial);
  assert.equal(localStorage.getItem('pacifica:test-workspace:profile'),before);
  assert.ok(!h.requests.some(({url,options})=>url==='/api/crm/workspace'&&options?.method==='PUT'));
 }finally{await h.cleanup()}
});

test('Developer tools are private, reversible and independent of workspace changes',async()=>{
 const access={isPlatformOwner:true,memberId:'test-workspace',developerAccess:true};
 const key='pacifica:developer-tools:'+JSON.stringify(['test-workspace','test-workspace']);
 const section=name=>[...document.querySelectorAll('.settings-nav button')].find(b=>b.textContent===name);
 const plugin=name=>[...document.querySelectorAll('.settings-content button')].find(b=>b.textContent===name);
 const select=button=>act(async()=>button.click());
 const open=()=>select(document.querySelector('.sidebar [aria-label="Owner settings"]'));
 const owner=await setup(false,'insurance',{galleryAccess:access,deferBackground:true});
 try{
  await open();
  const button=section('Developer tools');
  assert.equal(button.getAttribute('role'),'switch');
  assert.equal(button.getAttribute('aria-checked'),'false');
  assert.equal(section('System health'),undefined);
  await select(section('Plugins'));
  assert.ok(plugin('Discover')&&plugin('Manage'));
  assert.equal(plugin('Workspace'),undefined);
  await select(button);
  assert.equal(localStorage.getItem(key),'on');
  assert.equal(button.getAttribute('aria-checked'),'true');
  assert.ok(section('System health'));
  await select(plugin('Workspace'));
  assert.match(document.body.textContent,/Provider credentials/);
  assert.match(document.body.textContent,/Inbound API/);
  await select(button);
  assert.equal(plugin('Workspace'),undefined);
  assert.doesNotMatch(document.body.textContent,/Inbound API|Provider credentials|LEAD_WEBHOOK_SECRET/);
  assert.equal(plugin('Manage').getAttribute('aria-pressed'),'true');
  assert.equal(localStorage.getItem(key),null);
  assert.ok(!owner.requests.some(r=>r.url==='/api/diagnostics/system'));
  await select(button);
  await select(section('System health'));
  assert.ok(owner.requests.some(r=>r.url==='/api/diagnostics/system'));
  assert.match(document.body.textContent,/Test storage/);
  await select(button);
  assert.equal(section('Workspace').getAttribute('aria-current'),'page');
  assert.equal(section('System health'),undefined);
 }finally{await owner.cleanup()}
 const other=await setup(false,'insurance',{galleryAccess:{...access,developerAccess:false},deferBackground:true});
 try{
  localStorage.setItem(key,'on');
  await open();
  assert.equal(section('Developer tools'),undefined);
  assert.equal(section('System health'),undefined);
  await select(section('Plugins'));
  assert.equal(plugin('Workspace'),undefined);
  assert.ok(plugin('Discover')&&plugin('Manage'));
 }finally{await other.cleanup()}
});
