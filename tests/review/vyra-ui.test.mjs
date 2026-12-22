import test from 'node:test';
import assert from 'node:assert/strict';
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {scenesFor,messageLimit} from '../../app/lib/vyra-video.ts';
import FacebookDesk from '../../app/components/FacebookDesk.tsx';
import Vyra from '../../app/components/InstagramWorkspace.tsx';
import InboundDesk from '../../app/components/InboundDesk.tsx';
import {insuranceBanks,variants,readPlan} from '../../app/lib/vyra-batch.ts';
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
  await act(async()=>root.render(React.createElement(InboundDesk,{active:true,insurance:true,show:()=>{},open:()=>{},compose:()=>{}})));
  assert.equal(host.querySelector('input[inputmode=decimal]').value,'');
  await enter('Google Ads customer ID','1234567890');await enter('Service area','Los Angeles');
  await click('Mon');await enter('From','09:00');await enter('Until','17:00');await enter('First day','2099-02-02');
  await enter('Seven-day','87');await enter('Max per click','2');await enter('I tested');await enter('I verified');
  await click('Validate without launching');
  assert.deepEqual(writes.map(x=>x.action),['validate']);
  assert.match(host.textContent,/Google validation passed/);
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

test('unique controlled trials preserve selections and reject unsafe plan sizes',()=>{
 const {rows,counts}=variants(insuranceBanks);
 assert.deepEqual(counts,[10,10,10]);
 assert.equal(new Set(rows.map(r=>r.lines.join('\n'))).size,1000);
 assert.equal(new Set(rows.map(r=>r.id)).size,1000);
 assert.equal(new Set(rows.slice(0,10).map(r=>r.lines.slice(1).join('\n'))).size,1);
 assert.equal(variants(['A?\na!\n  A  ','B','C']).rows.length,1);
 assert.match(variants([insuranceBanks[0]+'\nNew hook',...insuranceBanks.slice(1)]).issue,/1,000/);
 const data={format:'vyra-trials-v1',banks:insuranceBanks,selected:['unknown',rows[12].id,rows[12].id],identity:'Demo'};
 assert.deepEqual(readPlan(JSON.stringify(data)).selected,[rows[12].id]);
 assert.throws(()=>readPlan(JSON.stringify({...data,banks:['x'.repeat(57),'B','C']})));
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
 const editor=()=>host.querySelector('[aria-label="Reel caption"]');
 try{
  await mount('member-1',true);
  await type(editor(),'Keep this caption');
  await click('Make trial variations');
  assert.match(host.textContent,/1,000 variations/);
  const choice=host.querySelector('input[type=checkbox]:not([disabled])');
  await act(async()=>choice.click());
  assert.match(host.textContent,/Render selected \(1\)/);
  await click('Next');
  assert.match(host.textContent,/H1-D2-C1/);
  await click('Reels');
  assert.equal(writes.length,0);
  await click('Open Instagram');
  assert.equal(host.querySelector('nav [aria-pressed=true]').textContent,'Instagram');
  assert.equal(host.querySelector('[aria-label="Back"]').disabled,true);
  await click('Back to Vyra');
  assert.equal(host.querySelector('nav [aria-pressed=true]').textContent,'Reels');
  assert.equal(editor().value,'Keep this caption');
  await click('Instagram');
  await act(async()=>document.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape'})));
  assert.equal(host.querySelector('nav [aria-pressed=true]').textContent,'Reels');
  assert.deepEqual(opened,[{url:'https://www.instagram.com/',scope:'member-1'}]);
  assert.equal(closes,0);
  await click('Marketing Studio');
  assert.match(host.textContent,/OpenAI key is configured/);
  await type(host.querySelector('[aria-label="Marketing copy"]'),'Keep campaign');
  await click('Facebook');await click('Compare quotes');
  await click('Upload MP4s');
  assert.equal(host.querySelector('[aria-label="Video source"] [aria-pressed=true]').textContent,'MP4 recordings');
  const recordings=host.querySelector('input[type=file][multiple]');
  assert.ok(recordings.accept.includes('video/mp4'));
  Object.defineProperty(recordings,'files',{value:[new File(['no'],'wrong.txt',{type:'text/plain'})]});
  await act(async()=>recordings.dispatchEvent(new window.Event('change',{bubbles:true})));
  assert.match(host.textContent,/No new recordings added/);
  assert.equal(writes.length,0);
  await click('Facebook');
  assert.ok([...host.querySelectorAll('textarea')].some(field=>field.value.startsWith('Two auto quotes')));
  await click('Make video from ad');
  assert.match(host.querySelector('[aria-label="Opening question"]').value,/Two auto quotes/);
  await click('Facebook');
  const inputs=host.querySelectorAll('input[type=number]');
  for(const [i,value] of ['40','8','4','2','1'].entries())await type(inputs[i],value);
  assert.match(host.textContent,/\$10.00 per qualified call/);
  await click('Save results');
  assert.equal(writes.length,1);assert.equal(writes[0].data.kind,'facebook');
  await click('Business Suite');await click('Back to Vyra');
  assert.equal(host.querySelector('nav [aria-pressed=true]').textContent,'Facebook');
  await click('Ads Manager');
  assert.deepEqual(opened.slice(1).map(o=>o.url),['https://business.facebook.com/','https://adsmanager.facebook.com/']);
  await click('Google Ads');await click('Check Google Ads access');
  assert.match(host.textContent,/Account ending in 7890/);
  assert.match(host.textContent,/permission allows ad management/);
  assert.equal(host.querySelector('input[name=email]').value,'ad@example.test');
  await click('Open Google Ads');
  assert.equal(opened.at(-1).url,'https://ads.google.com/');
  await click('Back to Vyra');
  assert.equal(host.querySelector('nav [aria-pressed=true]').textContent,'Google Ads');
  const inbound=async seq=>act(async()=>root.render(React.createElement(Vyra,{key:'member-1',scope:'member-1',workspaceId:'w',owner:false,insurance:true,brief:'Inbound calls '+seq})));
  await inbound(1);
  assert.equal(host.querySelector('nav [aria-pressed=true]').textContent,'Inbound calls');
  assert.match(host.textContent,/outside the workspace phone system/);
  assert.match(host.textContent,/\(800\) 555-0101/);
  const validate=[...host.querySelectorAll('button')].find(b=>b.textContent==='Validate without launching');
  assert.ok(validate.disabled);
  assert.doesNotMatch(host.textContent,/Approve and launch paid campaign/);
  assert.equal(host.querySelector('input[inputmode=decimal]').value,'');
  await click('Check Google connection');
  await inbound(2);
  assert.equal(host.querySelector('nav [aria-pressed=true]').textContent,'Inbound calls');
  assert.ok(validate.disabled);
  await click('Marketing Studio');
  assert.equal(host.querySelector('[aria-label="Marketing copy"]').value,'Keep campaign');
  await click('Reels');assert.equal(editor().value,'Keep this caption');
  await mount('member-2',false);assert.equal(editor().value,'');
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
  const checks=[...host.querySelectorAll('input[type=checkbox]')].filter(c=>c.parentElement.textContent.includes('Include this'));
  assert.equal(checks.length,3);
  for(const c of checks)await act(async()=>c.click());
  const submit=()=>act(async()=>[...host.querySelectorAll('button')].find(b=>b.textContent.startsWith('Review and publish selected')).click());
  await submit();assert.equal(posted,0);
  allow=true;await submit();assert.equal(posted,0);assert.match(host.textContent,/remaining API quota/);
  total=10;await submit();assert.equal(posted,2);assert.match(host.textContent,/1 confirmed. Group stopped/);
 }finally{await act(async()=>root.unmount());globalThis.fetch=original;window.confirm=confirm}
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
  assert.match(host.textContent,/Before you spend/);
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
