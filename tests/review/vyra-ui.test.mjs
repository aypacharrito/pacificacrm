import test from 'node:test';
import assert from 'node:assert/strict';
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {scenesFor,messageLimit} from '../../app/lib/vyra-video.ts';
import FacebookDesk from '../../app/components/FacebookDesk.tsx';
import Vyra from '../../app/components/InstagramWorkspace.tsx';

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
