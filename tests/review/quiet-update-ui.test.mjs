import test from 'node:test';import assert from 'node:assert/strict';
import React,{act} from 'react';import {createRoot} from 'react-dom/client';import {JSDOM} from 'jsdom';
import ReleaseUpdateNotice from '../../app/components/ReleaseUpdateNotice.tsx';
import TikTokWorkspace from '../../app/components/TikTokWorkspace.tsx';

async function fixture(){
 const dom=new JSDOM('<div id="root"></div>',{url:'https://example.test',pretendToBeVisual:true});
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,IS_REACT_ACT_ENVIRONMENT:true});
 let callback,installs=0,checks=0,cleaned=false,sequence=0;const timers=new Map();
 window.setTimeout=(fn,delay)=>{timers.set(++sequence,{fn,delay});return sequence};window.clearTimeout=id=>timers.delete(id);
 window.pacificaDesktop={isDesktop:true,getUpdateStatus:async()=>({phase:'ready',version:'0.2.99',percent:100,message:''}),checkForUpdates:async()=>{checks++;return {phase:'checking',version:'',percent:0,message:''}},onUpdateState:fn=>{callback=fn;return()=>cleaned=true},installUpdate:async()=>{installs++;return true}};
 const root=createRoot(document.getElementById('root'));
 await act(async()=>root.render(React.createElement(ReleaseUpdateNotice,{busy:true})));
 return {root,installs:()=>installs,checks:()=>checks,cleaned:()=>cleaned,receive:value=>act(async()=>callback(value)),
   fire:async()=>{const entry=[...timers].find(([,value])=>value.delay===30000);assert.ok(entry);timers.delete(entry[0]);await act(async()=>{entry[1].fn();await Promise.resolve()})},
   close:async()=>{await act(async()=>root.unmount());dom.window.close()}};
}
test('native ready status is a quiet logo, automatic install waits for the real React busy state',async()=>{
 const f=await fixture();try{
   assert.equal(document.querySelector('.release-update'),null);assert.equal(document.querySelector('[role=status] img').getAttribute('src'),'/pacifica-mark.png');
   assert.match(document.querySelector('[role=status]').getAttribute('aria-label'),/waiting for your work/);
   await f.fire();assert.equal(f.installs(),0);
   await act(async()=>f.root.render(React.createElement(ReleaseUpdateNotice,{busy:false})));
   await f.fire();assert.equal(f.installs(),1);
 }finally{await f.close()}assert.equal(f.cleaned(),true);
});

test('focus also checks the installed desktop engine, without installing during owner work',async()=>{
 const f=await fixture();try{
  await act(async()=>window.dispatchEvent(new window.Event('focus')));
  assert.equal(f.checks(),1);assert.equal(f.installs(),0);
  await act(async()=>window.dispatchEvent(new window.Event('focus')));
  assert.equal(f.checks(),1); // Both web/native checks share the one-minute throttle.
 }finally{await f.close()}
});
test('native downloading/error state stays inline without an update popup',async()=>{
 const f=await fixture();try{
   await f.receive({phase:'downloading',version:'0.2.99',percent:35,message:''});
   assert.match(document.querySelector('[role=status]').getAttribute('aria-label'),/35%/);
   await f.receive({phase:'error',version:'0.2.99',percent:35,message:'offline'});
   assert.match(document.querySelector('[role=status]').getAttribute('aria-label'),/attention/);
   assert.equal(document.querySelector('[role=dialog]'),null);assert.equal(f.installs(),0);
 }finally{await f.close()}
});

// Every deploy answered the same fixed version, so open windows never heard about new code (2026-12-22).
test('the version the site reports is the running deploy, and a page without a release never asks to reload',async()=>{
 const {GET}=await import('../../app/api/version/route.ts');const {isNewRelease}=await import('../../app/lib/release-version.ts');const before=process.env.ONYX_COMMIT_SHA;
 const ask=async query=>(await GET(new Request('https://example.test/api/version'+query)).json()).version;
 try{process.env.ONYX_COMMIT_SHA='1111111122222222';assert.equal(await ask('?release=x'),'11111111');process.env.ONYX_COMMIT_SHA='3333333344444444';assert.equal(await ask('?release=x'),'33333333');assert.equal(await ask(''),'v57','a page without the typing guard is not told to reload')}
 finally{if(before===undefined)delete process.env.ONYX_COMMIT_SHA;else process.env.ONYX_COMMIT_SHA=before}
 assert.equal(isNewRelease('11111111','33333333'),true);assert.equal(isNewRelease('','33333333'),false);assert.equal(isNewRelease('11111111','local'),false);
});
test('a web update waits for half-typed text, then reloads once',async()=>{
 const f=await fixture(),fetchBefore=globalThis.fetch,previous=globalThis.sessionStorage;
 Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:window.sessionStorage});
 try{
  window.pacificaDesktop=undefined;globalThis.fetch=async()=>Response.json({version:'new00000'});
  const show=key=>act(async()=>f.root.render(React.createElement(ReleaseUpdateNotice,{key,busy:false,release:'old00000'})));
  const focus=()=>act(async()=>{window.dispatchEvent(new window.Event('focus'));await new Promise(resolve=>setTimeout(resolve,20))});
  await show('a');await focus();assert.ok(document.querySelector('.release-update'));
  const box=document.createElement('textarea');document.body.append(box);box.value='Half a quote';box.dispatchEvent(new window.Event('input',{bubbles:true}));
  await f.fire();assert.equal(sessionStorage.getItem('pacifica:reloaded-for'),null,'typing holds the reload');
  box.value='';await f.fire();assert.equal(sessionStorage.getItem('pacifica:reloaded-for'),'new00000');
  await show('b');await focus();assert.ok(document.querySelector('.release-update'));await assert.rejects(f.fire(),'no second automatic reload');
 }finally{globalThis.fetch=fetchBefore;Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:previous});await f.close()}
});

// Vyra keeps recordings and exported ads in the window only, and watching one back is idle time (2026-12-22).
test('an update waits while Vyra holds a video, and installs once it is gone',async()=>{
 const f=await fixture(),fetchBefore=globalThis.fetch;
 const host=document.createElement('div');document.body.append(host);const vyra=createRoot(host);
 try{
  globalThis.fetch=async()=>Response.json({ready:true,account:{id:'1',name:'Agency'},items:[],videos:[]});
  await act(async()=>f.root.render(React.createElement(ReleaseUpdateNotice,{busy:false})));
  await act(async()=>vyra.render(React.createElement(TikTokWorkspace,{caption:'',onEdit(){}})));
  const input=host.querySelector('input[type=file]');assert.ok(input);
  Object.defineProperty(input,'files',{configurable:true,value:[new window.File(['clip'],'ad.mp4',{type:'video/mp4'})]});
  await act(async()=>input.dispatchEvent(new window.Event('change',{bubbles:true})));
  await f.fire();assert.equal(f.installs(),0,'a chosen video holds the update');
  await act(async()=>vyra.unmount());
  await f.fire();assert.equal(f.installs(),1);
 }finally{globalThis.fetch=fetchBefore;await f.close()}
});
