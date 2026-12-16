import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import PluginDirectory from '../../app/components/connected/PluginDirectory.tsx';

async function fixture(t, configured = false) {
  const dom = new JSDOM('<div id="root"></div>', {url:'https://crm.test/dashboard', pretendToBeVisual:true});
  const {window} = dom;
  const previous = Object.fromEntries(['window','document','Event','fetch','IS_REACT_ACT_ENVIRONMENT','requestAnimationFrame']
    .map(key => [key,globalThis[key]]));
  const calls = [];
  const account = {id:'test-mail',provider:'google',email:'office@example.test',state:'connected',
    enabled:{mail:true,calendar:false,mailWrite:true},granted:{mail:true,calendar:false,mailWrite:true},folders:[]};
  const overview = {accounts:[account],preferences:{view:'starred',selected:[]},
    providers:{storage:true,google:true,microsoft:true,icloud:{mail:true,calendar:false}}};
  const bridge = {configured, accounts:configured ? [{slug:'dropbox',name:'Dropbox',id:'apn_test',label:'Office files',state:'connected'}] : []};
  const fetch = async (path, init) => {
    if (init.method === 'POST') {
      const body = JSON.parse(init.body);
      calls.push(body);
      if (body.action === 'disconnect') bridge.accounts = [];
      if (body.action === 'browse') return Response.json({apps:[{name:'Test app',slug:'fixture',category:'Test'}],more:false});
      return Response.json({});
    }
    return Response.json(path.endsWith('/plugins') ? bridge : overview);
  };
  Object.assign(globalThis,{window,document:window.document,Event:window.Event,fetch,IS_REACT_ACT_ENVIRONMENT:true,
    requestAnimationFrame:fn=>fn()});
  const root=createRoot(document.getElementById('root'));
  t.after(async()=>{await act(async()=>root.unmount());window.close();Object.assign(globalThis,previous);});
  await act(async()=>root.render(React.createElement(PluginDirectory)));
  return {calls,window,overview,bridge};
}
const button = label => [...document.querySelectorAll('button')].find(el =>
  !el.closest('[hidden]') && (el.getAttribute('aria-label') || el.textContent.trim()) === label);
const click = label => act(async()=>{const target=button(label);assert.ok(target,label);target.click();});
const permissions = () => [...document.querySelectorAll('form input[type=checkbox]')].map(el=>el.checked);

test('a stalled account check times out independently and Retry restores account status',async t=>{
  const {window}=await fixture(t,true);
  const respond=globalThis.fetch;
  t.mock.timers.enable({apis:['setTimeout']});
  globalThis.fetch=(url,init)=>url.endsWith('/accounts')?new Promise((_,reject)=>{
    init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true});
  }):respond(url,init);
  await click('Refresh');
  await act(async()=>t.mock.timers.tick(15000));
  assert.match(window.document.querySelector('[role=alert]')?.textContent || '',/timed out/i);
  assert.ok(button('Dropbox, Connected'));
  await click('Manage');
  assert.doesNotMatch(window.document.body.textContent,/Loading connected accounts/);
  globalThis.fetch=respond;
  await click('Retry');
  assert.equal(window.document.querySelector('[role=alert]'),null);
  await click('Discover');
  assert.ok(button('Gmail, Connected'));
});

test('Discover and Manage share availability and preserve access to existing accounts',async t=>{
  const {overview}=await fixture(t);
  overview.providers.microsoft=false;
  overview.providers.icloud.mail=false;
  overview.legacy=['microsoft'];
  await click('Refresh');
  assert.ok(button('Gmail, Connected'));
  assert.ok(button('Google Calendar, Connect'));
  assert.doesNotMatch(document.body.textContent,/ChatGPT|Outlook|iCloud|Dropbox|Setup required|In Pacifica/i);
  assert.ok(!document.querySelector('a,select'));
  await click('Manage');
  assert.equal(document.querySelectorAll('[data-add-account] button').length,1);
  assert.doesNotMatch(document.body.textContent,/Microsoft|iCloud|Setup required/i);
  overview.providers.storage=false;
  await click('Refresh');
  assert.ok(!document.querySelector('[data-add-account]'));
  assert.ok(button('Disconnect'));
  await click('Discover');
  assert.match(document.body.textContent,/No plugins are available/);
  assert.equal(button('Gmail, Connected'),undefined);
});

test('catalog scopes new grants, preserves existing access and never asks for an unavailable iCloud service', async t=>{
  const {calls}=await fixture(t);
  assert.equal(button('Workspace'),undefined);
  assert.equal(button('More apps'),undefined);
  await click('Outlook Calendar, Connect');
  assert.deepEqual(permissions(),[false,true,false]);
  await click('Cancel');
  assert.doesNotMatch(document.body.textContent,/iCloud Calendar|Setup required/);
  assert.equal(document.querySelector('input[type=password]'),null);
  await click('iCloud Mail, Connect');
  assert.equal(document.querySelector('input[type=password]').autocomplete,'new-password');
  assert.deepEqual(permissions(),[true,false]);
  await click('Cancel');
  await click('Google Calendar, Connect');
  await click('Add calendar access');
  assert.deepEqual(permissions(),[true,true,true]);
  await click('Continue');
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0],{action:'connect',provider:'google',id:'test-mail',services:{mail:true,calendar:true,mailWrite:true}});
});

test('only live app results and linked accounts are offered and removal requires confirmation',async t=>{
  const {calls,window}=await fixture(t,true);
  await click('Dropbox, Connected');
  assert.ok(!document.querySelector('a'));
  window.confirm=()=>false;
  await click('Disconnect');
  assert.deepEqual(calls,[]);
  window.confirm=()=>true;
  await click('Disconnect');
  assert.deepEqual(calls,[{action:'disconnect',id:'apn_test'}]);
  assert.ok(!button('Back to results'));
  assert.doesNotMatch(document.body.textContent,/Dropbox|ChatGPT/);
  await click('More apps');
  await click('Search apps');
  await click('Test app, Connect');
  assert.ok(button('Connect Test app'));
  assert.equal(calls.length,2);
});
