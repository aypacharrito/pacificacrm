import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {screen} from '../../app/components/Screen.tsx';
import {rememberScreen,takeScreen} from '../../app/lib/reopen-screen.ts';

const settle=()=>act(async()=>{await new Promise(r=>setTimeout(r,700))});
async function mount(Panel){
  const dom=new JSDOM('<div id="root"></div>',{url:'https://crm.test/dashboard',pretendToBeVisual:true});
  Object.assign(globalThis,{window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,sessionStorage:dom.window.sessionStorage,IS_REACT_ACT_ENVIRONMENT:true});
  const root=createRoot(document.getElementById('root'),{onCaughtError(){}});
  const draw=()=>act(async()=>{root.render(React.createElement('main',{'data-pacifica-workspace':'','data-view':'vyra'},React.createElement('nav',null,'Sidebar'),React.createElement(Panel)));});
  await draw();await settle();
  return {press:async name=>{await act(async()=>{[...document.querySelectorAll('button')].find(b=>b.textContent===name).click()});await settle()},close:async()=>{await act(async()=>root.unmount());dom.window.close()}};
}
const text=()=>document.getElementById('root').textContent;
const Ready=()=>React.createElement('h1',null,'Vyra is open');

test('a screen whose file was replaced by a release leaves the workspace up and offers a reload',async()=>{
  const h=await mount(screen(async()=>{throw TypeError('Failed to fetch dynamically imported module: https://crm.test/assets/Vyra-old.js')},'Loading'));
  try{
    assert.match(text(),/Sidebar/);assert.match(text(),/needs a quick reload/);assert.match(text(),/Reload Pacifica/);
    rememberScreen();assert.equal(takeScreen(),'vyra');assert.equal(takeScreen(),'','used once');
    rememberScreen();assert.equal(takeScreen(Date.now()+61_000),'','an old note is ignored');
  }finally{await h.close()}
});

test('one dropped connection is retried without bothering anyone',async()=>{
  let tries=0;
  const h=await mount(screen(async()=>{if(!tries++)throw TypeError('Failed to fetch');return {default:Ready}},'Loading'));
  try{assert.match(text(),/Vyra is open/);assert.equal(tries,2)}finally{await h.close()}
});

test('a screen that breaks while drawing can be tried again and leaves the rest alone',async()=>{
  let broken=true;
  const h=await mount(screen(async()=>({default:()=>{if(broken)throw Error('Unexpected data');return React.createElement(Ready)}}),'Loading'));
  try{
    assert.match(text(),/Sidebar.*ran into a problem/);
    broken=false;await h.press('Try again');assert.match(text(),/Vyra is open/);
  }finally{await h.close()}
});

test('every lazy workspace screen is guarded, and Vyra is fetched before it is needed',()=>{
  const source=readFileSync(new URL('../../app/CRMClient.tsx',import.meta.url),'utf8');
  assert.doesNotMatch(source,/next\/dynamic/);
  assert.match(source,/const Vyra=screen\(/);assert.match(source,/warmViews\(\["vyra"\]\)/);
});
