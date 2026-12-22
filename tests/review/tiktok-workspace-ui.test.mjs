import test from 'node:test';
import assert from 'node:assert/strict';
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import InstagramWorkspace from '../../app/components/InstagramWorkspace.tsx';

test('TikTok tab: setup state, sending a draft, and opening the signed-in site',async()=>{
 const old=globalThis.fetch,host=document.createElement('div'),root=createRoot(host),calls=[],opened=[];
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 let state={ready:false,account:null,items:[]};
 globalThis.fetch=async(url,init={})=>{
  if(String(url).startsWith('/api/instagram'))return Response.json({ready:false,account:null,items:[],storage:false});
  calls.push(init.method||'GET');
  if(String(url).includes('view=recent'))return Response.json({videos:[{id:'7',title:'Rate tip',url:'',created:0,views:1200,likes:3,comments:null,shares:0}]});
  if(init.method==='PUT')state={...state,items:[{id:'1',account:'open-1',name:'clip.mp4',size:3,created:1,sent:3,state:'processing',publish:'p'}]};
  return Response.json(state);
 };
 const settle=()=>act(async()=>{await new Promise(r=>setTimeout(r,20))});
 const find=text=>[...host.querySelectorAll('button,a')].find(b=>b.textContent===text);
 const show=()=>act(async()=>root.render(React.createElement(InstagramWorkspace,{key:String(state.ready),scope:'x',owner:false,brief:'TikTok',onOpenSite:name=>opened.push(name)})));
 try{
  await show();await settle();
  assert.match(host.textContent,/TikTok app set up first/);assert.equal(find('Connect TikTok'),undefined);
  await act(async()=>find('Open TikTok').click());assert.deepEqual(opened,['TikTok']);
  state={ready:true,account:{id:'open-1',name:'Studio'},items:[]};
  await show();await settle();
  assert.match(host.textContent,/1,200 views · 3 likes · – comments/);
  assert.ok(find('Send to Studio’s drafts').disabled);
  const input=host.querySelectorAll('input[type=file]')[0];
  Object.defineProperty(input,'files',{configurable:true,value:[new File(['abc'],'clip.mp4',{type:'video/mp4'})]});
  await act(async()=>input.dispatchEvent(new window.Event('change',{bubbles:true})));
  await act(async()=>host.querySelector('input[type=checkbox]').click());
  await act(async()=>find('Send to Studio’s drafts').click());await settle();
  assert.deepEqual(calls.filter(c=>c!=='GET'),['POST','PUT']);
  assert.match(host.textContent,/Sent\. TikTok will notify you/);assert.match(host.textContent,/processing/);
 }finally{await act(async()=>root.unmount());globalThis.fetch=old}
});
