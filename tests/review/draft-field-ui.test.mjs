import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {JSDOM}=createRequire(process.env.PACIFICA_UI_TEST_PACKAGE || new URL("../../package.json",import.meta.url))('jsdom');
import React,{act,useState} from 'react';
import {DraftTextarea} from '../../app/components/DraftField.tsx';
import {useHeldWhileHidden} from '../../app/hooks/use-held-while-hidden.ts';

async function mount(element){
 const dom=new JSDOM('<div id="root"></div>',{url:'https://example.test',pretendToBeVisual:true});
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,Node:dom.window.Node,Element:dom.window.Element,IS_REACT_ACT_ENVIRONMENT:true});
 const {createRoot}=await import('react-dom/client');const root=createRoot(document.getElementById('root'));
 await act(async()=>root.render(element));
 return {root,cleanup:async()=>{await act(async()=>root.unmount());dom.window.close()}};
}
const pause=ms=>act(async()=>new Promise(resolve=>setTimeout(resolve,ms)));
async function type(field,text){
 const setter=Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set;
 for(const character of text){setter.call(field,field.value+character);await act(async()=>field.dispatchEvent(new window.Event('input',{bubbles:true})))}
}

test('notes typing stays local until the person pauses, then commits once',async()=>{
 const commits=[];
 function Notes(){const [notes,setNotes]=useState('Called once.');return React.createElement(DraftTextarea,{value:notes,onCommit:value=>{commits.push(value);setNotes(value)}})}
 const h=await mount(React.createElement(Notes));
 try{
  const field=document.querySelector('textarea');
  await type(field,' Wants a quote');
  assert.equal(field.value,'Called once. Wants a quote');
  assert.deepEqual(commits,[],'no workspace update per keystroke');
  await pause(400);
  assert.deepEqual(commits,['Called once. Wants a quote']);
 }finally{await h.cleanup()}
});

test('leaving the field or closing the contact saves typing right away',async()=>{
 const commits=[];
 function Drawer({open}){return open?React.createElement(DraftTextarea,{value:'',onCommit:value=>commits.push(value)}):null}
 const h=await mount(React.createElement(Drawer,{open:true}));
 try{
  const field=document.querySelector('textarea');
  await type(field,'abc');
  await act(async()=>field.dispatchEvent(new window.FocusEvent('focusout',{bubbles:true})));
  assert.deepEqual(commits,['abc']);
  await type(document.querySelector('textarea'),'d');
  await act(async()=>h.root.render(React.createElement(Drawer,{open:false})));
  assert.deepEqual(commits,['abc','abcd']);
 }finally{await h.cleanup()}
});

test('a draft is committed to the contact it was typed into when the drawer switches contacts',async()=>{
 const saved={1:'',2:''};
 function Drawer({id}){return React.createElement(DraftTextarea,{key:`notes:${id}`,value:saved[id],onCommit:value=>{saved[id]=value}})}
 const h=await mount(React.createElement(Drawer,{id:1}));
 try{
  await type(document.querySelector('textarea'),'first');
  await act(async()=>h.root.render(React.createElement(Drawer,{id:2})));
  assert.equal(saved[1],'first');
  assert.equal(saved[2],'');
  assert.equal(document.querySelector('textarea').value,'');
 }finally{await h.cleanup()}
});

test('an outside change shows up unless the person is mid-typing',async()=>{
 let setOutside;
 function Notes(){const [notes,setNotes]=useState('A');setOutside=setNotes;return React.createElement(DraftTextarea,{value:notes,onCommit:setNotes})}
 const h=await mount(React.createElement(Notes));
 try{
  const field=document.querySelector('textarea');
  await act(async()=>setOutside('B from sync'));
  assert.equal(field.value,'B from sync');
  await type(field,'!');
  await act(async()=>setOutside('C from sync'));
  assert.equal(field.value,'B from sync!','typing is never overwritten');
  await pause(400);
  assert.equal(field.value,'B from sync!');
 }finally{await h.cleanup()}
});

test('hidden views keep their last list while busy, then catch up when shown or idle',async()=>{
 const seen=[];
 function View({items,visible}){const held=useHeldWhileHidden(items,visible,200);seen.push(held);return null}
 const first=[1],second=[1,2],third=[1,2,3];
 const h=await mount(React.createElement(View,{items:first,visible:true}));
 try{
  await act(async()=>h.root.render(React.createElement(View,{items:second,visible:false})));
  assert.equal(seen.at(-1),first);
  await act(async()=>h.root.render(React.createElement(View,{items:third,visible:true})));
  assert.equal(seen.at(-1),third);
  await act(async()=>h.root.render(React.createElement(View,{items:first,visible:false})));
  assert.equal(seen.at(-1),third);
  await pause(300);
  assert.equal(seen.at(-1),first,'caught up in the background once quiet');
 }finally{await h.cleanup()}
});
