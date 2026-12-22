import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createSignInVault, cleanLogin} from '../desktop/carrier-sign-ins.mjs';
import {createHash} from 'node:crypto';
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

function harness({memory = null} = {}) {
  const views = [];
  class View {
    constructor(options) {
      this.options = options; views.push(this);
      const wc = new EventEmitter(); wc.navigationHistory = {canGoBack:() => false}; wc.sent = [];
      wc.reloads = 0; wc.reload = () => { wc.reloads++; };
      Object.assign(wc, {getURL:() => this.url, isLoading:() => false, isDestroyed:() => false, close() {}, send:(channel, value) => wc.sent.push([channel, value]),
        setWindowOpenHandler() {}, loadURL:async url => { this.url = url; }});
      this.webContents = wc;
    }
    setVisible() {} setBounds() {}
  }
  const win = {isDestroyed:() => false, getContentSize:() => [800, 600], contentView:{addChildView() {}, removeChildView() {}}};
  const vault = createSignInVault({file:tempFile(), crypto:fakeCrypto()});
  const states = [];
  const tabs = createCarrierTabs({getWindow:() => win, WebContentsView:View, vault, memory, preload:'/app/carrier-preload.cjs', onState:state => states.push(state),
    session:{fromPartition:() => ({setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, clearStorageData:async () => {}, clearAuthCache:async () => {}})}});
  return {views, vault, tabs, states};
}
const from = view => ({sender:view.webContents, senderFrame:{parent:null, url:view.url}});

test('signing in once inside a carrier tab saves it with no other step, then fills it next time', async () => {
  const {views, tabs} = harness();
  tabs.select('mercury', 'agency/member-a');
  const mercury = views[0];
  assert.equal(mercury.options.webPreferences.preload, '/app/carrier-preload.cjs');
  assert.equal(mercury.options.webPreferences.sandbox, true);
  // Two-step sign-in: username page, then password page.
  tabs.login(from(mercury), {type:'submit', username:'dcarranza', password:''});
  assert.equal(tabs.state().saved, '');
  tabs.login(from(mercury), {type:'submit', username:'', password:'hunter22'});
  assert.equal(tabs.state().saved, 'dcarranza');
  assert.match(tabs.state().notice, /Saved your Mercury sign-in/);
  assert.equal(JSON.stringify(tabs.state()).includes('hunter22'), false, 'the password never goes to the CRM page');
  tabs.login(from(mercury), {type:'form', user:true, password:true});
  assert.deepEqual(mercury.webContents.sent.at(-1), ['pacifica:carrier-fill', {username:'dcarranza', password:'hunter22', submit:true}]);
  // A changed password replaces the saved one.
  tabs.login(from(mercury), {type:'submit', username:'dcarranza', password:'newer33'});
  assert.match(tabs.state().notice, /Updated/);
  tabs.login(from(mercury), {type:'form', user:false, password:true});
  assert.deepEqual(mercury.webContents.sent.at(-1)[1], {username:'', password:'newer33', submit:true});
  await tabs.action('mercury', 'remove-login');
  assert.equal(tabs.state().saved, '');
  // Another member never sees this member's sign-in.
  tabs.login(from(mercury), {type:'submit', username:'a', password:'one'});
  tabs.select('mercury', 'agency/member-b');
  assert.equal(tabs.state().saved, '');
});

test('sign-ins are ignored from other sites, subframes and unknown senders', () => {
  const {views, tabs} = harness();
  tabs.select('mercury', 'agency/member-a');
  const mercury = views[0];
  tabs.login({sender:mercury.webContents, senderFrame:{parent:{}, url:mercury.url}}, {type:'submit', username:'x', password:'y'});
  tabs.login({sender:mercury.webContents, senderFrame:{parent:null, url:'https://evil.example.test/'}}, {type:'submit', username:'x', password:'y'});
  tabs.login({sender:new EventEmitter(), senderFrame:{}}, {type:'submit', username:'x', password:'y'});
  mercury.url = 'https://evil.example.test/login';
  tabs.login(from(mercury), {type:'submit', username:'x', password:'y'});
  assert.equal(tabs.state().saved, '');
  mercury.url = 'https://www.mercuryfirst.com/';
  tabs.login(from(mercury), {type:'submit', username:'x', password:'y'});
  assert.equal(tabs.state().saved, 'x');
  mercury.url = 'https://evil.example.test/login';
  mercury.webContents.sent.length = 0;
  tabs.login(from(mercury), {type:'form', user:true, password:true});
  assert.equal(mercury.webContents.sent.length, 0, 'a saved password is never handed to another website');
});

test('a saved sign-in is pressed once per step; a sign-in form that comes back means the password was refused', () => {
  const {views, tabs, vault} = harness();
  tabs.select('mercury', 'agency/member-a');
  const mercury = views[0];
  const sent = () => mercury.webContents.sent.at(-1);
  // Nothing saved: nothing filled or pressed.
  tabs.login(from(mercury), {type:'form', user:true, password:true});
  assert.equal(mercury.webContents.sent.length, 0);
  tabs.login(from(mercury), {type:'submit', username:'dcarranza', password:'hunter22'});
  // A home page with only a "Log in" link: Pacifica asks the page to open it, once.
  tabs.login(from(mercury), {type:'page'});
  assert.deepEqual(sent(), ['pacifica:carrier-open-login', undefined]);
  tabs.login(from(mercury), {type:'auto', step:'open'});
  mercury.webContents.sent.length = 0;
  tabs.login(from(mercury), {type:'page'});
  assert.equal(mercury.webContents.sent.length, 0, 'the Log in link is pressed once');
  // Username page, then password page: each pressed once.
  tabs.login(from(mercury), {type:'form', user:true, password:false});
  assert.deepEqual(sent()[1], {username:'dcarranza', password:'', submit:true});
  tabs.login(from(mercury), {type:'auto', step:'user'});
  tabs.login(from(mercury), {type:'form', user:false, password:true});
  assert.equal(sent()[1].submit, true);
  tabs.login(from(mercury), {type:'auto', step:'password'});
  assert.match(tabs.state().notice, /Signing in to Mercury/);
  assert.equal(JSON.stringify(tabs.state()).includes('hunter22'), false);
  // The password form again: the saved password was refused. Fill it, don't press, say so.
  tabs.login(from(mercury), {type:'form', user:true, password:true});
  assert.equal(sent()[1].submit, false);
  assert.match(tabs.state().notice, /didn’t work/);
  tabs.login(from(mercury), {type:'form', user:true, password:true});
  assert.equal(sent()[1].submit, false, 'never a second try');
  // The owner signs in with the new password: saved, and automatic sign-in works again.
  tabs.login(from(mercury), {type:'submit', username:'dcarranza', password:'newer33'});
  assert.match(tabs.state().notice, /Updated/);
  tabs.login(from(mercury), {type:'form', user:true, password:true});
  assert.deepEqual(sent()[1], {username:'dcarranza', password:'newer33', submit:true});
  assert.ok(vault.available());
});

test('a refused password is never tried again after a restart, until the owner signs in', () => {
  const file = tempFile();
  const vault = createSignInVault({file, crypto:fakeCrypto()});
  vault.set('k', {username:'a', password:'old'});
  vault.refuse('k');
  assert.equal(createSignInVault({file, crypto:fakeCrypto()}).refused('k'), true);
  vault.set('k', {username:'a', password:'new'});
  assert.equal(createSignInVault({file, crypto:fakeCrypto()}).refused('k'), false);

  const {views, tabs, vault:used} = harness();
  tabs.select('mercury', 'agency/member-a');
  const view = views[0];
  const pressed = () => { tabs.login(from(view), {type:'form', user:true, password:true}); return view.webContents.sent.at(-1)[1].submit; };
  tabs.login(from(view), {type:'submit', username:'a', password:'one'});
  assert.equal(pressed(), true);
  // The carrier says the account is locked: no more tries, and wandering around the site doesn't change that.
  tabs.login(from(view), {type:'blocked', reason:'locked'});
  assert.match(tabs.state().notice, /locked/);
  tabs.login(from(view), {type:'auto', step:'user'});
  tabs.login(from(view), {type:'page'});
  assert.equal(pressed(), false);
  // The owner unlocks it and signs in himself with the same password.
  tabs.login(from(view), {type:'submit', username:'a', password:'one'});
  assert.equal(pressed(), false, 'not before he is in');
  tabs.login(from(view), {type:'submit', username:'a', password:'one'});
  tabs.login(from(view), {type:'page'});
  tabs.login(from(view), {type:'form', user:false, password:true});
  assert.equal(view.webContents.sent.at(-1)[1].submit, true);
  assert.ok(used.available());
});

test('a CAPTCHA or verification code is handed back to the owner', () => {
  const {views, tabs} = harness();
  tabs.select('mercury', 'agency/member-a');
  const mercury = views[0];
  tabs.login(from(mercury), {type:'blocked', reason:'captcha'});
  assert.match(tabs.state().notice, /not a robot/);
  tabs.login(from(mercury), {type:'blocked', reason:'code'});
  assert.match(tabs.state().notice, /verification code/);
  tabs.login(from(mercury), {type:'blocked', reason:'<b>other</b>'});
  assert.match(tabs.state().notice, /verification code/, 'unknown reasons are ignored');
  // From another site nothing is shown.
  mercury.url = 'https://evil.example.test/';
  tabs.login(from(mercury), {type:'blocked', reason:'captcha'});
  assert.match(tabs.state().notice, /verification code/);
});

test('carriers with a saved sign-in open hidden in the background, only for the same member', () => {
  const {views, tabs, vault} = harness();
  assert.deepEqual(tabs.warm([{id:'mercury'}], 'agency/member-a'), [], 'nothing saved, nothing opened');
  tabs.select('mercury', 'agency/member-a');
  tabs.login(from(views[0]), {type:'submit', username:'a', password:'one'});
  tabs.select('farmers', 'agency/member-a');
  tabs.login(from(views[1]), {type:'submit', username:'b', password:'two'});
  void tabs.action('mercury', 'close');
  void tabs.action('farmers', 'close');
  const before = views.length;
  assert.deepEqual(tabs.warm([{id:'mercury'}, {id:'farmers'}, {id:'hagerty'}, {id:'nope'}, null], 'agency/member-a'), ['mercury']);
  assert.equal(views.length, before + 1);
  assert.equal(tabs.state().id, '', 'warming never switches the shown tab');
  assert.deepEqual(tabs.warm([{id:'mercury'}], 'agency/member-b'), [], 'never another member');
  assert.deepEqual(tabs.warm('x', 'agency/member-a'), []);
  // Selecting a warmed carrier reuses its page.
  tabs.select('mercury', 'agency/member-a');
  assert.equal(views.length, before + 1);
  assert.ok(vault);
});

test('the next launch opens remembered carriers before the workspace loads; unused ones are kept signed in', () => {
  let stored = null;
  const memory = {load:() => stored, save:value => { stored = JSON.parse(JSON.stringify(value)); }};
  const first = harness({memory});
  first.tabs.select('mercury', 'agency/member-a');
  first.tabs.login(from(first.views[0]), {type:'submit', username:'a', password:'one'});
  first.tabs.warm([{id:'mercury', portal:{url:'https://www.mercuryfirst.com/', name:'Mercury'}}, {id:'farmers'}], 'agency/member-a');
  assert.equal(stored.scope, 'agency/member-a');
  assert.deepEqual(stored.items.map(item => item.id), ['mercury']);
  assert.equal(JSON.stringify(stored).includes('one'), false, 'no sign-ins in the remembered list');
  // Another computer (empty vault) opens nothing; this one opens Mercury, the carrier with a saved sign-in.
  assert.deepEqual(harness({memory}).tabs.warmSaved(), []);
  assert.deepEqual(first.tabs.warmSaved(), ['mercury']);
  // Keep-warm reloads only background tabs nobody has looked at, and only after a while.
  void first.tabs.action('mercury', 'close');
  first.tabs.warmSaved();
  const warmed = first.views.at(-1);
  first.tabs.keepWarm(Date.now() + 1000);
  assert.equal(warmed.webContents.reloads, 0);
  first.tabs.keepWarm(Date.now() + 11 * 60 * 1000);
  assert.equal(warmed.webContents.reloads, 1);
  first.tabs.select('mercury', 'agency/member-a');
  first.tabs.bounds('mercury', {visible:true, bounds:{x:0, y:0, width:400, height:300}});
  first.tabs.keepWarm(Date.now() + 60 * 60 * 1000);
  assert.equal(warmed.webContents.reloads, 1, 'a tab the owner used is never reloaded');
});

test('the carrier page is read for a locked account', () => {
  const source = fs.readFileSync(new URL('../desktop/carrier-preload.cjs', import.meta.url), 'utf8');
  const locked = new RegExp(source.match(/^const LOCKED = \/(.+)\/i;$/m)[1], 'i');
  for (const text of ['Your account has been blocked after multiple consecutive login attempts', 'This account is temporarily locked.', 'Too many failed login attempts', 'User ID has been suspended'])
    assert.equal(locked.test(text), true, text);
  for (const text of ['Is your account locked?', 'Sign in to your account', 'Your policy was cancelled', 'Unlock my account']) assert.equal(locked.test(text), false, text);
});

test('startup repairs old routes, leaves Alta for an explicit click and never reuses a gateway password',()=>{
  const scope='agency/member-a', nat='national-general';
  let stored={scope,items:[{id:nat,portal:{url:'https://portal.firstconnectinsurance.com/signin'}},
    {id:'bristol-west'},{id:'farmers'},{id:'hagerty'},{id:'mercury'}]};
  const {views,tabs,vault}=harness({memory:{load:()=>stored,save:x=>{stored=x;}}});
  const oldKey=id=>createHash('sha256').update(JSON.stringify([scope,id])).digest('hex');
  for(const id of stored.items.map(i=>i.id))vault.set(oldKey(id),{username:'old',password:'fixture'});
  assert.deepEqual(tabs.warmSaved(),['mercury']);
  assert.deepEqual(stored.items.map(i=>i.id),[nat,'mercury']);
  assert.equal(stored.items[0].portal.url,'https://natgenagency.com/');
  assert.equal(views[0].url,'https://www.mercuryfirst.com/');
  tabs.select(nat,scope);
  assert.equal(views[1].url,'https://natgenagency.com/');
  views[1].webContents.sent.length=0;
  tabs.login(from(views[1]),{type:'form',user:true,password:false});
  assert.deepEqual(views[1].webContents.sent,[]);
  tabs.login(from(views[1]),{type:'submit',username:'agent',password:'direct-fixture'});
  assert.equal(tabs.savedSignIn(nat,scope).saved,'agent');
  assert.equal(vault.get(oldKey(nat)).username,'old');
  assert.deepEqual(tabs.warmSaved(),[nat,'mercury']);
  views[1].url='https://portal.firstconnectinsurance.com/signin';
  views[1].webContents.sent.length=0;
  tabs.login(from(views[1]),{type:'form',user:true,password:true});
  assert.deepEqual(views[1].webContents.sent,[]);
  assert.equal(tabs.state().id,nat);
});
