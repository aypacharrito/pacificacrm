import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createSignInVault, cleanLogin} from '../desktop/carrier-sign-ins.mjs';
import {createCarrierTabs} from '../desktop/carrier-tabs.mjs';

// Reversible stand-in for safeStorage, so the test can prove nothing is stored in plain text.
const fakeCrypto = (available = true) => ({available:() => available,
  encrypt:text => Buffer.from([...Buffer.from(text)].map(byte => byte ^ 0x5a)),
  decrypt:buffer => Buffer.from([...buffer].map(byte => byte ^ 0x5a)).toString()});
const tempFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pacifica-vault-')), 'carrier-sign-ins.json');

test('vault encrypts username and password together and refuses without OS encryption', () => {
  const file = tempFile();
  const vault = createSignInVault({file, crypto:fakeCrypto()});
  vault.set('k', {username:'agent7', password:'S3cret!pw'});
  const raw = fs.readFileSync(file, 'utf8');
  assert.equal(raw.includes('agent7'), false);
  assert.equal(raw.includes('S3cret'), false);
  assert.deepEqual(createSignInVault({file, crypto:fakeCrypto()}).get('k'), {username:'agent7', password:'S3cret!pw'});
  assert.equal(createSignInVault({file, crypto:fakeCrypto(false)}).get('k'), null);
  assert.throws(() => createSignInVault({file:tempFile(), crypto:fakeCrypto(false)}).set('k', {username:'a', password:'b'}), /encrypt/);
  assert.throws(() => vault.set('k', {username:'', password:'b'}));
  vault.remove('k');
  assert.equal(vault.get('k'), null);
  assert.equal(cleanLogin({username:'x'.repeat(300), password:'y'}), null);
});

function harness() {
  const views = [];
  class View {
    constructor(options) {
      this.options = options; views.push(this);
      const wc = new EventEmitter(); wc.navigationHistory = {canGoBack:() => false}; wc.mainFrame = {main:true}; wc.sent = [];
      Object.assign(wc, {getURL:() => this.url, isLoading:() => false, isDestroyed:() => false, close() {}, send:(channel, value) => wc.sent.push([channel, value]),
        setWindowOpenHandler() {}, loadURL:async url => { this.url = url; }});
      this.webContents = wc;
    }
    setVisible() {} setBounds() {}
  }
  const win = {isDestroyed:() => false, getContentSize:() => [800, 600], contentView:{addChildView() {}, removeChildView() {}}};
  const vault = createSignInVault({file:tempFile(), crypto:fakeCrypto()});
  const states = [];
  const tabs = createCarrierTabs({getWindow:() => win, WebContentsView:View, vault, preload:'/app/carrier-preload.cjs', onState:state => states.push(state),
    session:{fromPartition:() => ({setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, clearStorageData:async () => {}, clearAuthCache:async () => {}})}});
  return {views, vault, tabs, states};
}
const from = view => ({sender:view.webContents, senderFrame:view.webContents.mainFrame});

test('a sign-in typed in a carrier tab is offered for saving, then filled next time', async () => {
  const {views, tabs} = harness();
  tabs.select('mercury', 'agency/member-a');
  const mercury = views[0];
  assert.equal(mercury.options.webPreferences.preload, '/app/carrier-preload.cjs');
  assert.equal(mercury.options.webPreferences.sandbox, true);
  // Two-step sign-in: username page, then password page.
  tabs.login(from(mercury), {type:'submit', username:'dcarranza', password:''});
  tabs.login(from(mercury), {type:'submit', username:'', password:'hunter22'});
  assert.deepEqual(tabs.state().offer, {username:'dcarranza', update:false});
  assert.equal(JSON.stringify(tabs.state()).includes('hunter22'), false, 'the password never goes to the CRM page');
  await tabs.action('mercury', 'save-login');
  assert.equal(tabs.state().saved, 'dcarranza');
  assert.equal(tabs.state().offer, null);
  tabs.login(from(mercury), {type:'form', user:true, password:true});
  assert.deepEqual(mercury.webContents.sent.at(-1), ['pacifica:carrier-fill', {username:'dcarranza', password:'hunter22'}]);
  // The same sign-in again is not offered again; a changed password is offered as an update.
  tabs.login(from(mercury), {type:'submit', username:'dcarranza', password:'hunter22'});
  assert.equal(tabs.state().offer, null);
  tabs.login(from(mercury), {type:'submit', username:'dcarranza', password:'newer33'});
  assert.deepEqual(tabs.state().offer, {username:'dcarranza', update:true});
  await tabs.action('mercury', 'dismiss-login');
  tabs.login(from(mercury), {type:'form', user:true, password:true});
  assert.equal(mercury.webContents.sent.at(-1)[1].password, 'hunter22');
  await tabs.action('mercury', 'remove-login');
  assert.equal(tabs.state().saved, '');
});

test('always save stores later sign-ins without asking, per member', async () => {
  const {views, tabs} = harness();
  tabs.select('mercury', 'agency/member-a');
  tabs.login(from(views[0]), {type:'submit', username:'a', password:'one'});
  await tabs.action('mercury', 'always-save');
  assert.equal(tabs.state().autoSave, true);
  tabs.select('farmers', 'agency/member-a');
  tabs.login(from(views[1]), {type:'submit', username:'b', password:'two'});
  assert.equal(tabs.state().offer, null);
  assert.equal(tabs.state().saved, 'b');
  assert.match(tabs.state().notice, /Saved your Farmers sign-in/);
  tabs.select('farmers', 'agency/member-b');
  assert.equal(tabs.state().autoSave, false);
  assert.equal(tabs.state().saved, '', 'another member never sees this member’s sign-in');
});

test('sign-ins are ignored from other sites, subframes and unknown senders', () => {
  const {views, tabs} = harness();
  tabs.select('mercury', 'agency/member-a');
  const mercury = views[0];
  tabs.login({sender:mercury.webContents, senderFrame:{}}, {type:'submit', username:'x', password:'y'});
  tabs.login({sender:new EventEmitter(), senderFrame:{}}, {type:'submit', username:'x', password:'y'});
  mercury.url = 'https://evil.example.test/login';
  tabs.login(from(mercury), {type:'submit', username:'x', password:'y'});
  assert.equal(tabs.state().offer, null);
  mercury.url = 'https://www.mercuryfirst.com/';
  tabs.login(from(mercury), {type:'submit', username:'x', password:'y'});
  tabs.action('mercury', 'save-login');
  mercury.url = 'https://evil.example.test/login';
  mercury.webContents.sent.length = 0;
  tabs.login(from(mercury), {type:'form', user:true, password:true});
  assert.equal(mercury.webContents.sent.length, 0, 'a saved password is never handed to another website');
});
