import test from 'node:test';
import assert from 'node:assert/strict';
import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import SocialConnect from '../../app/components/SocialConnect.tsx';

function setup(t, socialSignIn) {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const saved = {};
  for (const [key, value] of Object.entries({
    IS_REACT_ACT_ENVIRONMENT:true, MutationObserver:window.MutationObserver,
    ResizeObserver:class {observe(){} disconnect(){}},
    requestAnimationFrame:window.requestAnimationFrame.bind(window),
    cancelAnimationFrame:window.cancelAnimationFrame.bind(window),
  })) {
    saved[key] = globalThis[key];
    globalThis[key] = value;
  }
  window.pacificaDesktop = {socialSignIn};
  let refreshes = 0;
  t.after(async()=>{
    await act(async()=>root.unmount());
    host.remove();
    delete window.pacificaDesktop;
    Object.assign(globalThis, saved);
  });
  const render = provider=>act(async()=>root.render(React.createElement(SocialConnect, {
    provider, onRefresh:()=>{refreshes++;},
  })));
  return {host, render, refreshes:()=>refreshes};
}

test('Back to Vyra cancels a stalled login, a late reply cannot dismiss a retry, and the account refreshes once',async t=>{
  const attempts = [], boxes = [];
  let cancelled = 0;
  const {host, render, refreshes} = setup(t, {
    start:provider=>new Promise(resolve=>attempts.push({provider,resolve})),
    bounds:async value=>{boxes.push(value);},
    cancel:async()=>{cancelled++;},
  });
  await render('Instagram');
  const connect = host.querySelector('button'), dialog = host.querySelector('dialog');
  const back = dialog.querySelector('button');
  assert.equal(back.textContent, 'Back to Vyra');
  dialog.showModal = ()=>{dialog.open=true;};
  dialog.close = ()=>{dialog.open=false;};
  dialog.querySelector('div').getBoundingClientRect = ()=>({x:60,y:130,width:820,height:600});
  const frame = ()=>new Promise(resolve=>requestAnimationFrame(resolve));
  await act(async()=>connect.click());
  await frame();
  assert.equal(attempts[0].provider, 'Instagram');
  assert.equal(dialog.open, true);
  assert.equal(boxes.at(-1).visible, true);
  const overlay = document.body.appendChild(document.createElement('dialog'));
  overlay.open = true;
  await frame(); await frame();
  assert.equal(boxes.at(-1).visible, false);
  overlay.remove();
  await act(async()=>back.click());
  assert.equal(cancelled, 1);
  assert.equal(dialog.open, false);
  await act(async()=>connect.click());
  await act(async()=>attempts[0].resolve('cancelled'));
  assert.equal(dialog.open, true);
  assert.equal(refreshes(), 0);
  await act(async()=>attempts[1].resolve('connected'));
  assert.equal(dialog.open, false);
  assert.equal(refreshes(), 1);
  await act(async()=>connect.click());
  await act(async()=>attempts[2].resolve('failed'));
  assert.equal(dialog.open, false);
  assert.match(host.querySelector('[role=status]').textContent,/Try again/);
});

test('browser and older desktop versions keep Vyra open and refresh when the user comes back', async t=>{
  const {host, render, refreshes} = setup(t);
  for (const name of ['Instagram','TikTok']) {
    await render(name);
    const link = host.querySelector('a');
    assert.equal(link.target, '_blank');
    assert.equal(link.getAttribute('href'), '/api/'+name.toLowerCase()+'/connect');
    assert.match(link.rel,/noopener/);
    link.addEventListener('click', event=>event.preventDefault());
    await act(async()=>link.click());
    window.dispatchEvent(new window.Event('focus'));
    window.dispatchEvent(new window.Event('focus'));
  }
  assert.equal(refreshes(),2);
});
