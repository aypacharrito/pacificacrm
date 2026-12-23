import test from 'node:test';
import assert from 'node:assert/strict';
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {scenesFor,messageLimit} from '../../app/lib/vyra-video.ts';
import FacebookDesk from '../../app/components/FacebookDesk.tsx';
import Vyra from '../../app/components/InstagramWorkspace.tsx';
import InboundDesk from '../../app/components/InboundDesk.tsx';
import {ideaPrompt,readIdeas} from '../../app/lib/vyra-ideas.ts';
import {openTabIntent,sidebarTabs,defaultSidebarLayout,videoRequest} from '../../app/lib/workspace-layout.ts';
// Previews draw on animation frames, which Node doesn’t have.
globalThis.requestAnimationFrame??=callback=>setTimeout(()=>callback(performance.now()),16);
globalThis.cancelAnimationFrame??=clearTimeout;
test('Inbound desk review keeps budget blank, never launches on validation and respects a canceled confirmation',async()=>{
 const host=document.createElement('div'),root=createRoot(host),saved=globalThis.fetch,oldConfirm=window.confirm;
 const old=globalThis.IS_REACT_ACT_ENVIRONMENT;
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 const writes=[];
 const click=async text=>{const node=[...host.querySelectorAll('button')].find(b=>b.textContent===text);assert.ok(node,text);await act(async()=>node.click());};
 async function enter(label,value){
  const el=[...host.querySelectorAll('label')].find(n=>n.textContent.startsWith(label))?.querySelector('input,select');
  assert.ok(el,label);
  await act(async()=>{
   if(el.type==='checkbox'){el.click();return;}
   Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,value);
   el.dispatchEvent(new window.Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));
  });
 }
 globalThis.fetch=async(url,init={})=>{
  assert.equal(url,'/api/vyra/inbound');
  if(!init.method)return Response.json({name:'Test Insurance',license:'1234567',phone:'+18005550101',url:'https://example.test',line:{route:'outside'}});
  const body=JSON.parse(init.body);writes.push(body);
  if(body.action==='validate')return Response.json({plan:body.plan,name:'Test Ad',ticket:'review',location:'Los Angeles',expires:Date.now()+600000});
  return Response.json({receipt:{stage:'submitted',name:'Test Ad',id:'12345678'}});
 };
 try{
  await act(async()=>root.render(React.createElement(InboundDesk,{active:true,show:()=>{},open:()=>{}})));
  const next=()=>[...host.querySelectorAll('button')].find(b=>/^(Continue|Check it)/.test(b.textContent));
  assert.ok(next().disabled,'needs staffed hours and a test call first');
  await click('Mon');await enter('From','09:00');await enter('Until','17:00');await enter('I called it');await click('Continue');
  assert.ok(next().disabled);
  await click('Los Angeles');await enter('My license');await click('Continue');
  assert.equal(host.querySelector('input[inputmode=decimal]').value,'');
  assert.ok(next().disabled,'no budget is assumed');
  await enter('Google Ads account','1234567890');await enter('First day','2099-02-02');
  await enter('Total for the week','87');await enter('Most per click','2');
  assert.match(host.textContent,/at least 43 clicks/);
  await click('Check it with Google');
  assert.deepEqual(writes.map(x=>x.action),['validate']);
  assert.match(host.textContent,/Google checked the ad. Nothing is running yet/);
  await click('Approve and launch paid campaign');
  assert.equal(writes.length,1);
  await enter('Type LAUNCH','LAUNCH 7890 $87.00');
  window.confirm=()=>false;await click('Approve and launch paid campaign');
  assert.equal(writes.length,1);
  window.confirm=()=>true;await click('Approve and launch paid campaign');
  assert.deepEqual(writes[1],{action:'launch',ticket:'review',confirmation:'LAUNCH 7890 $87.00',confirmPaidLaunch:true});
  assert.match(host.textContent,/Submitted to Google/);
 }finally{
  await act(async()=>root.unmount());
  globalThis.fetch=saved;window.confirm=oldConfirm;globalThis.IS_REACT_ACT_ENVIRONMENT=old;
 }
});

test('Cove’s ideas become three openings with one shared middle and ending, and anything else is refused',()=>{
 const five=['1. Did your renewal jump?','2) “Same car, higher price?”','- Before you pay…','Middle: Rates change without a claim.','Call us to compare.'];
 assert.deepEqual(readIdeas(five.join('\n\n')),{openings:['Did your renewal jump?','Same car, higher price?','Before you pay…'],detail:'Rates change without a claim.',action:'Call us to compare.'});
 assert.deepEqual(readIdeas('24 months of rates?\n2 cars, 1 price?\nThree\nFour\nFive').openings.slice(0,2),['24 months of rates?','2 cars, 1 price?']);
 for(const bad of ['One\nTwo\nThree',[...five,'Extra'].join('\n'),['x'.repeat(messageLimit+1),...five.slice(1)].join('\n'),''])assert.equal(readIdeas(bad),null);
 assert.match(ideaPrompt('renewals',['Old one?']),/Do not reuse these openings: Old one\?/);
});
test('asking Cove for a video opens Vyra with the subject, and other requests are left alone',()=>{
 const tabs=sidebarTabs(defaultSidebarLayout);
 for(const [ask,topic] of [['Make a video about renewals going up.','renewals going up'],['Hey Cove, create three trial reels for Instagram about buying a car','buying a car'],
  ['can you make me a campaign brief for new drivers?','new drivers'],['Create a video',''],['make trial batches',''],['haz un video sobre renovaciones','renovaciones']]){
  assert.equal(videoRequest(ask),topic,ask);assert.equal(openTabIntent(ask,tabs),'vyra',ask);
 }
 for(const ask of ['Make a video call to Ana','create an SMS campaign for renewals','make a note about the video','Did the video post?','create a facebook ad','Do not make a video'])assert.equal(videoRequest(ask),null,ask);
 assert.equal(openTabIntent('Make a video about renewals',[]),null);
});

test('three ad lines stay intact even with multiple sentences in a scene',()=>{
 const lines=['Stuck on a question in an auto quote?','Tell us which part is unclear. Keep personal details out of comments.','Call our independent agency for help with your quote.'];
 assert.deepEqual(scenesFor(lines.join('\r\n')),lines);
 assert.deepEqual(scenesFor('First? Second. Third!'),['First?','Second.','Third!']);
 assert.ok(scenesFor(lines.join('\n')).every(line=>line.length<=messageLimit));
});
test('Vyra keeps the desktop site, draft and editor together and never sends an ad',async()=>{
 const host=document.createElement('div'),root=createRoot(host),opened=[],writes=[],old=globalThis.fetch;
 const globals={};
 const shim=(key,value)=>{globals[key]=globalThis[key];globalThis[key]=value};
 shim('IS_REACT_ACT_ENVIRONMENT',true);
 shim('MutationObserver',window.MutationObserver);
 shim('ResizeObserver',class{observe(){}disconnect(){}});
 shim('requestAnimationFrame',window.requestAnimationFrame.bind(window));
 shim('cancelAnimationFrame',window.cancelAnimationFrame.bind(window));
 const savedCanvas=window.HTMLCanvasElement.prototype.getContext;
 window.HTMLCanvasElement.prototype.getContext=()=>null;
 let closes=0;
 window.pacificaDesktop={connectedBrowser:{
  open:async(url,scope)=>{opened.push({url,scope});return {url,title:'Social site'}},
  onState:()=>()=>{},close:async()=>{closes++},bounds:async()=>true
 }};
 globalThis.fetch=async(url,init={})=>{
  if(url==='/api/vyra/inbound'){
   assert.equal(init.method??'GET','GET');
   return Response.json({name:'Test Insurance',license:'1234567',phone:'+18005550101',url:'https://example.test',line:{route:'outside'}});
  }
  if(url==='/api/google-ads/connect')return Response.json({ready:true,saved:true,email:'ad@example.test',endings:['7890']});
  if(url==='/api/instagram/reels')return Response.json({account:null,ready:false,storage:false,items:[]});
  assert.equal(url,'/api/ai/studio?area=marketing');
  if(init.method==='POST')writes.push(JSON.parse(init.body));
  return Response.json({records:writes.map(row=>({...row,at:1})),writingConfigured:true});
 };
 const click=async text=>{
  const b=[...host.querySelectorAll('button')].find(b=>b.textContent===text&&!b.closest('[hidden]'));
  assert.ok(b,text);await act(async()=>b.click());
 };
 const type=async(el,text)=>act(async()=>{
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,text);
  el.dispatchEvent(new window.Event('input',{bubbles:true}));
 });
 const mount=async(scope,insurance)=>act(async()=>root.render(React.createElement(Vyra,{key:scope,scope,workspaceId:'w',owner:false,insurance,brief:''})));
 const ask=async brief=>act(async()=>root.render(React.createElement(Vyra,{key:'member-1',scope:'member-1',workspaceId:'w',owner:false,insurance:true,brief})));
 const editor=()=>host.querySelector('[aria-label="Reel caption"]');
 try{
  await mount('member-1',true);
  const heading=()=>[...host.querySelectorAll('h1,h2')].find(h=>!h.closest('[hidden]'))?.textContent;
  assert.equal(host.querySelector('nav[aria-label="Vyra"]'),null,'one page, no tabs');
  assert.match(heading(),/next video be about/);
  assert.match(host.textContent,/\(800\) 555-0101/);
  assert.equal(writes.length,0);
  await click('InstagramNot connected');
  assert.deepEqual(opened,[{url:'https://www.instagram.com/',scope:'member-1'}]);
  await click('Back to Vyra');
  assert.match(heading(),/next video be about/);
  await click('InstagramNot connected');
  await act(async()=>document.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape'})));
  assert.match(heading(),/next video be about/);
  assert.equal(opened.length,1);assert.equal(closes,0);
  await ask('Marketing Studio');
  assert.match(host.textContent,/OpenAI key is configured/);
  await type(host.querySelector('[aria-label="Marketing copy"]'),'Keep campaign');
  await click('Use as Reel caption');
  await type(editor(),'Keep this caption');
  await click('Vyra');
  await click('Facebook');await click('Compare quotes');
  await click('Upload MP4s');
  assert.equal(heading(),'Edit your recordings');
  const recordings=host.querySelector('input[type=file][multiple]');
  assert.ok(recordings.accept.includes('video/mp4'));
  Object.defineProperty(recordings,'files',{value:[new File(['no'],'wrong.txt',{type:'text/plain'})]});
  await act(async()=>recordings.dispatchEvent(new window.Event('change',{bubbles:true})));
  assert.match(host.textContent,/No new recordings added/);
  assert.equal(writes.length,0);
  await click('Vyra');await click('Facebook');
  assert.ok([...host.querySelectorAll('textarea')].some(field=>field.value.startsWith('Two auto quotes')));
  await click('Make video from ad');
  assert.match(heading(),/next video be about/);
  await click('Edit words');
  assert.match([...host.querySelectorAll('label')].find(l=>l.textContent==='Opening').querySelector('input').value,/Two auto quotes/);
  await click('Facebook');
  const inputs=host.querySelectorAll('input[type=number]');
  for(const [i,value] of ['40','8','4','2','1'].entries())await type(inputs[i],value);
  assert.match(host.textContent,/\$10.00 per qualified call/);
  await click('Save results');
  assert.equal(writes.length,1);assert.equal(writes[0].data.kind,'facebook');
  await click('Business Suite');await click('Back to Vyra');
  assert.equal(heading(),'Facebook');
  await click('Ads Manager');
  assert.deepEqual(opened.slice(1).map(o=>o.url),['https://business.facebook.com/','https://adsmanager.facebook.com/']);
  await click('Back to Vyra');await click('Vyra');await click('Google Ads');await click('Check Google Ads access');
  assert.match(host.textContent,/Account ending in 7890/);
  assert.match(host.textContent,/permission allows ad management/);
  assert.equal(host.querySelector('input[name=email]').value,'ad@example.test');
  await click('Open Google Ads');
  assert.equal(opened.at(-1).url,'https://ads.google.com/');
  await click('Back to Vyra');
  assert.equal(heading(),'Google Ads');
  const inbound=async seq=>act(async()=>root.render(React.createElement(Vyra,{key:'member-1',scope:'member-1',workspaceId:'w',owner:false,insurance:true,brief:'Inbound calls '+seq})));
  await inbound(1);
  assert.equal(heading(),'Get calls');
  assert.match(host.textContent,/rings outside Pacifica/);
  assert.match(host.textContent,/\(800\) 555-0101/);
  const next=()=>[...host.querySelectorAll('button')].find(b=>b.textContent==='Continue');
  assert.ok(next().disabled);
  assert.doesNotMatch(host.textContent,/Approve and launch paid campaign/);
  await click('Vyra');
  await inbound(2);
  assert.equal(heading(),'Get calls');
  assert.ok(next().disabled);
  await ask('Marketing Studio');
  assert.equal(host.querySelector('[aria-label="Marketing copy"]').value,'Keep campaign');
  assert.equal(editor().value,'Keep this caption');
  await mount('member-2',false);assert.equal(editor().value,'');assert.doesNotMatch(host.textContent,/quotes/);
  await click('Facebook');assert.doesNotMatch(host.textContent,/New car|Quote help/);
  assert.equal(writes.length,1);
 }finally{
  await act(async()=>root.unmount());
  window.HTMLCanvasElement.prototype.getContext=savedCanvas;
  globalThis.fetch=old;delete window.pacificaDesktop;Object.assign(globalThis,globals);
 }
});

test('batch publication requires approval, available quota and a confirmed result for every item',async()=>{
 const host=document.createElement('div'),root=createRoot(host);
 const original=globalThis.fetch,confirm=window.confirm;
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 let allow=false,total=1,posted=0;
 const rows=['a','b','c'].map(id=>({id,account:'12',state:'ready',caption:'Test '+id,hash:id.repeat(64),size:100,created:0}));
 window.confirm=message=>{assert.match(message,/Test a/);assert.match(message,/Test c/);return allow};
 globalThis.fetch=async(url,init={})=>{
  const state={items:rows,storage:true,account:{id:'12',username:'sample',expires:Date.now()+50000}};
  if(url.endsWith('?quota=1'))return Response.json({...state,quota:{used:0,total}});
  if(init.method==='POST'){
   const body=JSON.parse(init.body);
   assert.equal(body.action,'publish');assert.equal(body.approval,rows[posted].hash);
   posted++;
   if(posted===2)throw Error('Unconfirmed');
   rows[0].state='published';
  }
  return Response.json(state);
 };
 try{
  await act(async()=>root.render(React.createElement(Vyra,{scope:'member',owner:false,brief:''})));
  await act(async()=>new Promise(resolve=>setTimeout(resolve,20)));
  const submit=()=>act(async()=>[...host.querySelectorAll('button')].find(b=>b.textContent==='Post 3 trials').click());
  await submit();assert.equal(posted,0);
  allow=true;await submit();assert.equal(posted,0);assert.match(host.textContent,/remaining API quota/);
  total=10;await submit();assert.equal(posted,2);assert.match(host.textContent,/1 confirmed. Group stopped/);
 }finally{await act(async()=>root.unmount());globalThis.fetch=original;window.confirm=confirm}
});

test('asking Cove makes three videos to look at, and nothing is sent to Instagram without a press',async()=>{
 const host=document.createElement('div'),root=createRoot(host),saved=globalThis.fetch,calls=[];
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 let answer='Did your renewal jump?\nSame car, higher price?\nBefore you pay…\nRates change without a claim.\nCall us to compare.';
 globalThis.fetch=async(url,init={})=>{
  calls.push([url,init.method||'GET',init.body&&JSON.parse(init.body)]);
  if(url==='/api/vyra/inbound')return Response.json({name:'Test Insurance',license:'1234567',phone:'+18005550101',url:'https://example.test',line:{route:'assigned',answered:4,missed:1}});
  if(url.startsWith('/api/ai/studio'))return Response.json({answer});
  return Response.json({ready:true,storage:true,account:{id:'12',username:'sample',expires:Date.now()+50000},items:[]});
 };
 const settle=()=>act(async()=>{await new Promise(r=>setTimeout(r,20))});
 const render=(topic,active=true)=>act(async()=>root.render(React.createElement(Vyra,{scope:'m',owner:false,insurance:true,active,brief:'',topic})));
 const picks=()=>[...host.querySelectorAll('button[aria-pressed]')].map(b=>b.getAttribute('aria-label'));
 try{
  await render();await settle();
  assert.equal(picks().length,3,'there is something to see before typing');
  await render({text:'renewals going up',id:1},false);await render({text:'renewals going up',id:1});await settle();
  assert.deepEqual(picks(),['Leave out: Did your renewal jump?','Leave out: Same car, higher price?','Leave out: Before you pay…']);
  const asked=calls.filter(c=>c[1]==='POST');
  assert.equal(asked.length,1);assert.match(asked[0][2].prompt,/Topic: renewals going up$/);
  assert.equal(host.querySelector('[aria-label="Video idea"]').value,'renewals going up');
  await act(async()=>host.querySelector('button[aria-pressed]').click());
  assert.ok([...host.querySelectorAll('button')].some(b=>b.textContent==='Send 2 to Instagram'));
  answer='Sorry, I can’t.';
  await render({text:'something else',id:2});await settle();
  assert.match(host.textContent,/didn’t fit three short videos/);
  assert.match(picks()[0],/Did your renewal jump/,'the last good set stays');
  assert.equal(calls.some(c=>c[0].startsWith('/api/instagram')&&c[1]==='POST'),false);
 }finally{await act(async()=>root.unmount());globalThis.fetch=saved}
});

test('Facebook reviews a temporary MP4 without uploading it or changing saved text',async()=>{
 const host=document.createElement('div'),root=createRoot(host);
 const original=globalThis.fetch,proto=window.HTMLMediaElement.prototype,load=proto.load,pause=proto.pause;
 const requests=[];
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 globalThis.fetch=async(url,options={})=>{requests.push([url,options.method||'GET']);return Response.json({records:[]})};
 proto.pause=()=>{};proto.load=()=>{};
 const ad={file:new File(['synthetic'],'test.mp4',{type:'video/mp4'}),copy:'Review both quotes.'};
 const render=async active=>act(async()=>root.render(React.createElement(FacebookDesk,{active,ad,caption:'',insurance:true,onVideo(){},clearAd(){},open(){}})));
 try{
  await render(true);
  const player=host.querySelector('[aria-label="Facebook ad preview"]');
  assert.match(player.src,/^blob:/);
  assert.match(host.textContent,/Download MP4 for Meta/);
  assert.match(host.textContent,/Checklist before you spend/);
  assert.equal(host.querySelector('textarea').value,'');
  await act(async()=>[...host.querySelectorAll('button')].find(b=>b.textContent==='Use video caption').click());
  await render(false);await render(true);
  assert.equal(host.querySelector('textarea').value,ad.copy);
  assert.deepEqual(requests,[['/api/ai/studio?area=marketing','GET']]);
 }finally{
  await act(async()=>root.unmount());
  globalThis.fetch=original;proto.load=load;proto.pause=pause;
 }
});
