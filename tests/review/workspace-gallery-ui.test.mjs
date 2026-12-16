import test from 'node:test';
import assert from 'node:assert/strict';
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import WorkspaceProfileSettings from '../../app/components/WorkspaceProfileSettings.tsx';
import WorkspaceExample from '../../app/components/WorkspaceExample.tsx';
import {defaultWorkspaceProfile} from '../../app/lib/workspace-profile.ts';

async function setup(t){
  globalThis.IS_REACT_ACT_ENVIRONMENT=true;
  for(const key of ['HTMLElement','HTMLSelectElement','Element','requestAnimationFrame','cancelAnimationFrame'])globalThis[key]=window[key];
  const host=document.createElement('div');
  document.body.append(host);
  const root=createRoot(host);
  const requests=[];
  t.mock.method(globalThis,'fetch',async input=>{requests.push(String(input));throw Error('A sample must never call an API')});
  t.after(async()=>{
    await act(async()=>root.unmount());
    host.remove();
    assert.deepEqual(requests,[]);
  });
  return {host,render:node=>act(async()=>root.render(node)),click:label=>act(async()=>{
    const btn=[...host.querySelectorAll('button')].find(b=>b.textContent.includes(label));
    assert.ok(btn,label);btn.click();
  })};
}

test('the workspace profile only offers the built previews with the server grant',async t=>{
  const {host,render}=await setup(t);
  let choice;
  const show=gallery=>render(React.createElement(WorkspaceProfileSettings,{profile:defaultWorkspaceProfile,onChange:()=>assert.fail('Preview changed the profile'),onPreview:gallery?type=>{choice=type}:undefined}));
  await show(false);
  assert.equal(host.querySelector('[aria-label="Workspace previews"]'),null);
  await show(true);
  const gallery=host.querySelector('[aria-label="Workspace previews"]');
  assert.match(gallery.textContent,/3 types/);
  assert.equal(gallery.querySelectorAll('button').length,3);
  await act(async()=>gallery.querySelector('[data-preview="tax"]').click());
  assert.equal(choice,'tax');
  assert.equal(document.querySelector('dialog'),null);
  for(const title of ['Tax preparation','Legal office','Dealership'])assert.ok(gallery.textContent.includes(title));
});

test('tax and legal examples have read-only files, sample balances, and their own navigable list',async t=>{
  const {host,render,click}=await setup(t);
  for(const type of ['tax','legal']){
    await render(React.createElement(WorkspaceExample,{key:type,type}));
    assert.ok(host.querySelector('main.app-shell[data-view="clients"] .sidebar'));
    assert.ok(host.querySelector('.mobile-navigation'));
    assert.equal(host.querySelector('dialog,.drawer-backdrop'),null);
    assert.doesNotMatch(host.querySelector('.sidebar').textContent,/Quoter|Miner|Accounts & trials/);
    await click('Sofia Rivera');
    const drawer=host.querySelector('.contact-drawer');
    assert.match(drawer.textContent,type==='tax'?/Federal worksheet/:/Immigration court/);
    assert.ok(drawer.querySelector('fieldset:disabled'));
    await click('Balance');
    assert.match(drawer.textContent,/Office fees outstanding/);
    assert.match(drawer.textContent,type==='tax'?/450\.00/:/1,050\.00/);
    await act(async()=>drawer.querySelector('button[aria-label="Close contact"]').click());
    await click('Jordan Ellis');
    assert.match(host.querySelector('.contact-drawer').textContent,/Jordan Ellis/);
    await act(async()=>host.querySelector('button[aria-label="Close contact"]').click());
    await click('Calendar');
    assert.ok(host.querySelector('[data-calendar-toolbar]'));
    await click('Today');
    assert.ok(host.querySelector('.daybook'));
    await click('Clients');
  }
});

test('dealership stock, deals and financing can be explored without a live workspace',async t=>{
  const {host,render,click}=await setup(t);
  let changed,exited=false;
  await render(React.createElement(WorkspaceExample,{type:'automotive',change:t=>{changed=t},exit:()=>{exited=true}}));
  assert.ok(host.querySelector('main.app-shell[data-view="leads"] .crm-view'));
  assert.match(host.querySelector('.sidebar').textContent,/Customers/);
  await click('Inventory');
  assert.match(host.textContent,/Start deal/);
  await click('Applications');
  assert.equal(host.querySelectorAll('.pf-case').length,3);
  await click('Loans');
  assert.ok(host.querySelector('.pf-steps'));
  assert.doesNotMatch(host.textContent,/Copy test link/);
  await click('Inventory');
  await click('Start deal');
  await click('Create application');
  await click('Deals');
  assert.equal(host.querySelectorAll('.pf-case').length,4);
  await click('Reset sample');
  assert.match(host.textContent,/Start deal/);
  await click('Applications');
  assert.equal(host.querySelectorAll('.pf-case').length,3);
  const selector=host.querySelector('.topbar select');
  await act(async()=>{selector.value='legal';selector.dispatchEvent(new window.Event('change',{bubbles:true}))});
  assert.equal(changed,'legal');
  await click('Back to my workspace');
  assert.equal(exited,true);
});
