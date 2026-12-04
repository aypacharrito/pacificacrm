import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import {JSDOM} from 'jsdom';
test('native call and message surfaces use the black/charcoal and ivory CRM colors',()=>{
 for(const [file,selector,dark,light]of [['overlay.html','body[data-theme="dark"]','rgb(0, 0, 0)','rgb(243, 242, 236)'],['message.html','body.dark','rgba(20, 20, 20, 0.96)','rgba(250, 249, 244, 0.97)']]){
  const html=fs.readFileSync(new URL(`../../desktop/${file}`,import.meta.url),'utf8').replace(/<script[\s\S]*?<\/script>/g,'');
  const dom=new JSDOM(html);try{
   // The message banner is a rounded card inside a transparent window.
   const surface=()=>dom.window.document.querySelector('.card')||dom.window.document.body;
   assert.equal(dom.window.getComputedStyle(surface()).backgroundColor,light);
   if(selector.includes('.dark'))dom.window.document.body.className='dark';else dom.window.document.body.dataset.theme='dark';
   assert.equal(dom.window.getComputedStyle(surface()).backgroundColor,dark);
  }finally{dom.window.close()}
 }
});
test('Settings uses fixed desktop update IPC channels and can unsubscribe from progress',async()=>{
 let bridge,listener,removed=false;const channels=[];
 const ipc={invoke:async channel=>{channels.push(channel);return {phase:'idle'}},on:(channel,fn)=>{assert.equal(channel,'pacifica:update-state');listener=fn},removeListener:(channel,fn)=>{assert.equal(channel,'pacifica:update-state');assert.equal(fn,listener);removed=true}};
 vm.runInNewContext(fs.readFileSync(new URL('../../desktop/preload.cjs',import.meta.url),'utf8'),{window:{addEventListener(){}},process:{platform:'win32'},require:()=>({contextBridge:{exposeInMainWorld(_name,value){bridge=value}},ipcRenderer:ipc})});
 await bridge.getUpdateStatus();await bridge.checkForUpdates();await bridge.installUpdate();assert.deepEqual(channels,['pacifica:update-status','pacifica:update-check','pacifica:update-install']);
 let phase;const unsubscribe=bridge.onUpdateState(state=>{phase=state.phase});listener({}, {phase:'ready'});assert.equal(phase,'ready');unsubscribe();assert.equal(removed,true);
});
test('desktop controls share the CRM header; updates remain hidden unless a release is known',async()=>{
 const dom=new JSDOM('<html><head></head><body></body></html>');await new Promise(resolve=>dom.window.addEventListener('load',resolve,{once:true}));
 let nativeRight=134;
 const caption=new dom.window.EventTarget();
 caption.getTitlebarAreaRect=()=>({x:0,width:dom.window.innerWidth-nativeRight});
 Object.defineProperty(dom.window.navigator,'windowControlsOverlay',{value:caption});
 const listeners=new Map();const ipc={on:(event,fn)=>listeners.set(event,fn),invoke:async event=>event==='pacifica:desktop-version'?'0.2.26':{phase:'idle',version:''},send(){},removeListener(){}};
 vm.runInNewContext(fs.readFileSync(new URL('../../desktop/preload.cjs',import.meta.url),'utf8'),{window:dom.window,document:dom.window.document,MutationObserver:dom.window.MutationObserver,process:{platform:'win32'},require:()=>({contextBridge:{exposeInMainWorld(){}},ipcRenderer:ipc})});
 dom.window.dispatchEvent(new dom.window.Event('DOMContentLoaded'));await Promise.resolve();await Promise.resolve();
 try{
 const root=dom.window.document.documentElement;
 assert.equal(root.dataset.captionSurface,'workspace');
 assert.equal(root.style.getPropertyValue('--pacifica-caption-inset'),'146px');
 nativeRight=172;caption.dispatchEvent(new dom.window.Event('geometrychange'));
 assert.equal(root.style.getPropertyValue('--pacifica-caption-inset'),'184px');
 nativeRight=0;dom.window.dispatchEvent(new dom.window.Event('resize'));
 assert.equal(root.style.getPropertyValue('--pacifica-caption-inset'),'154px');
 const bar=dom.window.document.getElementById('pacifica-window-bar');assert.equal(bar.querySelector('[aria-label="Go back"]'),null);assert.equal(bar.querySelector('span'),null);const update=dom.window.document.getElementById('pacifica-desktop-update');assert.equal(update.hidden,true);assert.equal(dom.window.document.documentElement.dataset.desktopChrome,'fallback');
 const app=dom.window.document.createElement('div');app.className='app-shell';app.innerHTML='<section class="workspace"><header class="topbar"><div class="top-actions"><button>Import</button></div></header></section>';dom.window.document.body.appendChild(app);await new Promise(resolve=>dom.window.setTimeout(resolve,0));
 assert.equal(bar.hidden,true);assert.equal(dom.window.document.documentElement.dataset.desktopChrome,'integrated');assert.equal(update.parentElement.className,'top-actions');assert.doesNotMatch(bar.textContent,/Pacifica|0\.2/);
 const render=state=>listeners.get('pacifica:update-state')({},state);
 render({phase:'error',version:''});assert.equal(update.hidden,true);
 render({phase:'downloading',version:'0.2.27',percent:45});assert.equal(update.hidden,false);assert.equal(update.disabled,true);
 render({phase:'ready',version:'0.2.27'});assert.equal(update.hidden,false);assert.equal(update.disabled,false);assert.equal(update.textContent,'');assert.equal(update.querySelector('img').getAttribute('src'),'/pacifica-mark.png');assert.equal(update.dataset.working,'true');
 const quiet=dom.window.document.createElement('span');quiet.dataset.quietUpdate='true';app.querySelector('.top-actions').appendChild(quiet);await new Promise(resolve=>dom.window.setTimeout(resolve,0));assert.equal(update.hidden,true);render({phase:'downloading',version:'0.2.27',percent:80});assert.equal(update.hidden,true);quiet.remove();
 render({phase:'idle',version:''});assert.equal(update.hidden,true);
 app.remove();await new Promise(resolve=>dom.window.setTimeout(resolve,0));assert.equal(dom.window.document.documentElement.dataset.desktopChrome,'fallback');assert.equal(update.parentElement,bar);assert.equal(bar.hidden,false);
 }finally{dom.window.close()}
});
