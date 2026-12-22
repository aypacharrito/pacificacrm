import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {cleanContactPatch, contactEditRequest, credentialIntent, planCoveChanges} from '../app/lib/cove-settings.ts';
import {carrierNamed,cleanCarrierOverrides,nativeCarrierId,quoterIntent,workspaceCarriers} from '../app/lib/carrier-portals.ts';
import {cleanWorkspaceProfile, defaultWorkspaceProfile} from '../app/lib/workspace-profile.ts';
import {createCarrierTabs, resolveCarrier, signInKey} from '../desktop/carrier-tabs.mjs';
import {createSignInVault} from '../desktop/carrier-sign-ins.mjs';

const none = {setting:null, value:null, carrierAction:null, carrierId:null, carrierName:null, url:null, templateAction:null, templateId:null,
  name:null, channel:null, subject:null, body:null, sequenceId:null, active:null, stopOnReply:null};
const change = value => ({...none, ...value});
const profile = (extra = {}) => cleanWorkspaceProfile({...defaultWorkspaceProfile, ...extra});

test('Cove changes the National General address in the Quoter and can put it back', () => {
  const start = profile();
  const usual = planCoveChanges(start, [change({kind:'carrier', carrierAction:'set-url', carrierId:'national-general', url:'https://www.natgenagency.com/agent/login'})]);
  assert.deepEqual(usual.errors, []);
  assert.match(usual.ready[0].summary, /National General website: natgenagency\.com → www\.natgenagency\.com\/agent\/login/);
  assert.equal(usual.ready[0].warning, '');
  const saved = cleanWorkspaceProfile({...start, ...usual.patch});
  const natgen = workspaceCarriers(saved.carrierPortals).find(item => item.id === 'national-general');
  assert.equal(natgen.url, 'https://www.natgenagency.com/agent/login');
  assert.equal(natgen.changed, true);
  assert.deepEqual(natgen.domains, ['natgenagency.com', 'nationalgeneral.com']);

  // An address on another website is allowed, with a warning, and only that site is added for this carrier.
  const outside = planCoveChanges(start, [change({kind:'carrier', carrierAction:'set-url', carrierName:'NatGen', url:'agents.example-portal.com/ng'})]);
  assert.match(outside.ready[0].warning, /won’t fill your saved National General password there/);
  const moved = workspaceCarriers(cleanWorkspaceProfile({...start, ...outside.patch}).carrierPortals).find(item => item.id === 'national-general');
  assert.equal(moved.url, 'https://agents.example-portal.com/ng');
  assert.ok(moved.domains.includes('example-portal.com'));

  const reset = planCoveChanges(saved, [change({kind:'carrier', carrierAction:'reset', carrierId:'national-general'})]);
  assert.deepEqual(reset.patch.carrierPortals, []);
  assert.match(planCoveChanges(start, [change({kind:'carrier', carrierAction:'reset', carrierId:'national-general'})]).errors[0], /already uses/);
});

test('carrier addresses must be plain https on a real host name', () => {
  for (const url of ['http://www.natgenagency.com', 'https://user:pw@natgenagency.com', 'https://natgenagency.com:8443/', 'https://127.0.0.1/', 'https://localhost/', 'javascript:alert(1)', ''])
    assert.match(planCoveChanges(profile(), [change({kind:'carrier', carrierAction:'set-url', carrierId:'national-general', url})]).errors[0] || 'accepted ' + url, /https/);
  assert.deepEqual(cleanCarrierOverrides([{id:'mercury', url:'http://mercuryfirst.com'}, {id:'evil', name:'X', url:'https://x.com', custom:true}, {id:'custom-x', name:'', url:'https://x.com'}]), []);
});

test('the owner can add a carrier to the Quoter, open it by name, and remove it; built-ins can only be reset', () => {
  const added = planCoveChanges(profile(), [change({kind:'carrier', carrierAction:'add', carrierName:'Progressive', url:'https://www.foragentsonly.com/login/'})]);
  assert.deepEqual(added.errors, []);
  const saved = cleanWorkspaceProfile({...profile(), ...added.patch});
  const carriers = workspaceCarriers(saved.carrierPortals);
  const progressive = carriers.at(-1);
  assert.deepEqual([progressive.id, progressive.name, progressive.custom, progressive.domains], ['custom-progressive', 'Progressive', true, ['foragentsonly.com']]);
  assert.equal(quoterIntent('open progressive', carriers), 'custom-progressive');
  assert.match(planCoveChanges(saved, [change({kind:'carrier', carrierAction:'remove', carrierId:'mercury'})]).errors[0], /built in/);
  assert.deepEqual(planCoveChanges(saved, [change({kind:'carrier', carrierAction:'remove', carrierName:'Progressive'})]).patch.carrierPortals, []);
});

test('settings are checked one by one; later changes see earlier ones', () => {
  const plan = planCoveChanges(profile(), [
    change({kind:'setting', setting:'callbackNumber', value:'(818) 555-0100'}),
    change({kind:'setting', setting:'callRecordingEnabled', value:'on'}),
    change({kind:'setting', setting:'dialerRingTimeoutSeconds', value:'30'}),
    change({kind:'setting', setting:'automationTimezone', value:'Mars/Olympus'}),
    change({kind:'setting', setting:'replyToEmail', value:'not-an-email'}),
    change({kind:'setting', setting:'stripeSecret', value:'x'}),
  ]);
  assert.deepEqual(plan.patch, {callbackNumber:'(818) 555-0100', callRecordingEnabled:true, dialerRingTimeoutSeconds:30});
  assert.match(plan.ready[1].warning, /California/);
  assert.equal(plan.errors.length, 3);
});

test('templates and follow-up sequences', () => {
  const start = profile();
  const created = planCoveChanges(start, [change({kind:'template', templateAction:'create', name:'Renewal nudge', channel:'sms', body:'Hi! Your policy renews soon. Want me to re-shop it?'})]);
  const withTemplate = {...start, ...created.patch};
  const template = withTemplate.communicationTemplates.at(-1);
  assert.equal(template.name, 'Renewal nudge');
  const edited = planCoveChanges(withTemplate, [change({kind:'template', templateAction:'edit', name:'renewal nudge', body:'Shorter.'})]);
  assert.equal(edited.patch.communicationTemplates.at(-1).body, 'Shorter.');
  assert.match(planCoveChanges(start, [change({kind:'template', templateAction:'create', name:'E', channel:'email', body:'Hi'})]).errors[0], /subject/);
  // A template an active sequence still sends can't be deleted out from under it.
  const used = {...withTemplate, automationSequences:[{id:'s', name:'Fresh lead follow-up', trigger:'new-lead', active:true, stopOnReply:true, steps:[{id:'a', channel:'sms', delayMinutes:5, templateId:template.id, enabled:true}]}]};
  assert.match(planCoveChanges(used, [change({kind:'template', templateAction:'delete', templateId:template.id})]).errors[0], /used by the Fresh lead follow-up/);
  const paused = planCoveChanges(used, [change({kind:'sequence', sequenceId:'s', active:false})]);
  assert.equal(paused.patch.automationSequences[0].active, false);
  assert.match(paused.ready[0].summary, /turn off/);
  assert.match(planCoveChanges(used, [change({kind:'sequence', sequenceId:'s', stopOnReply:false})]).ready[0].warning, /keep getting/);
});

test('a password typed into Cove is caught before it is sent; talking about logins is not', () => {
  const carriers = workspaceCarriers();
  assert.deepEqual(credentialIntent('Can you change the national general login in the quoter, the URL? We have a login username and password on the actual National General agent website.', carriers), {secret:false, carrierId:'national-general'});
  assert.deepEqual(credentialIntent('my natgen password is Tr1cky!pass', carriers), {secret:true, carrierId:'national-general'});
  assert.equal(credentialIntent('Mercury user: dcarranza pass: hunter22', carriers).secret, true);
  assert.equal(credentialIntent('pw: Abc12345', carriers).secret, true);
  assert.equal(credentialIntent('la contraseña es Secreto99 para mercury', carriers).secret, true);
  assert.equal(credentialIntent('the mercury password is wrong, can you help?', carriers).secret, false);
  assert.equal(credentialIntent('reset my password on Farmers', carriers).secret, false);
});

test('contact edits keep only well-formed fields and never touch consent', () => {
  assert.deepEqual(cleanContactPatch({phone:'(818) 555-0199', stage:'quoted', followUp:'2026-12-09T10:00', email:'nope', smsConsent:true, outcome:'Bogus'}),
    {stage:'Quoted', outcome:null, followUp:'2026-12-09T10:00', notesToAppend:null, name:null, phone:'(818) 555-0199', email:null, city:null, state:null, product:null});
  assert.equal(cleanContactPatch({phone:'12', stage:'Married'}), null);
  assert.ok(contactEditRequest.test('Change Ana Ruiz phone to 818 555 0199'));
  assert.equal(contactEditRequest.test('Who should I call first?'), false);
});

const fakeCrypto = {available:() => true, encrypt:text => Buffer.from([...Buffer.from(text)].map(b => b ^ 0x5a)), decrypt:buffer => Buffer.from([...buffer].map(b => b ^ 0x5a)).toString()};
function harness() {
  const views = [];
  class View {
    constructor(options) {
      this.options = options; views.push(this);
      const wc = new EventEmitter(); wc.navigationHistory = {canGoBack:() => false}; wc.sent = [];
      Object.assign(wc, {getURL:() => this.url, isLoading:() => false, isDestroyed:() => false, close:() => { this.closed = true; }, send:(c, v) => wc.sent.push([c, v]),
        setWindowOpenHandler() {}, loadURL:async url => { this.url = url; }});
      this.webContents = wc;
    }
    setVisible() {} setBounds() {}
  }
  const win = {isDestroyed:() => false, getContentSize:() => [800, 600], contentView:{addChildView() {}, removeChildView() {}}};
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pacifica-cove-')), 'vault.json');
  const vault = createSignInVault({file, crypto:fakeCrypto});
  const tabs = createCarrierTabs({getWindow:() => win, WebContentsView:View, vault, onState() {},
    session:{fromPartition:() => ({setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, clearStorageData:async () => {}, clearAuthCache:async () => {}})}});
  return {views, tabs, vault, file};
}

test('desktop: a new address reopens the tab, and saved passwords stay with the website they belong to', () => {
  const {views, tabs, file} = harness();
  const scope = JSON.stringify(['ws', 'member']);
  tabs.select('national-general', scope);
  assert.equal(views[0].url, 'https://natgenagency.com/');
  // The secure form in Cove saves straight into the encrypted vault.
  const saved = tabs.saveSignIn('national-general', scope, {url:'https://natgenagency.com/', name:'National General'}, {username:'dcarranza', password:'S3cret!pw'});
  assert.equal(saved.saved, 'dcarranza');
  assert.equal(fs.readFileSync(file, 'utf8').includes('S3cret'), false);
  // Same carrier, another of its usual websites: same saved sign-in, tab reopened at the new address.
  tabs.select('national-general', scope, {url:'https://www.natgenagency.com/login', name:'National General'});
  assert.equal(views[0].closed, true);
  assert.equal(views[1].url, 'https://www.natgenagency.com/login');
  assert.equal(tabs.savedSignIn('national-general', scope, {url:'https://www.natgenagency.com/login'}).saved, 'dcarranza');
  // A website outside National General's own never gets that password.
  const outside = {url:'https://agents.example-portal.com/', name:'National General'};
  assert.equal(tabs.savedSignIn('national-general', scope, outside).saved, '');
  assert.notEqual(signInKey(scope, resolveCarrier('national-general', outside)), signInKey(scope, resolveCarrier('national-general')));
  tabs.select('national-general', scope, outside);
  const view = views[2];
  view.webContents.sent.length = 0;
  tabs.login({sender:view.webContents, senderFrame:{parent:null, url:view.url}}, {type:'form', user:true, password:true});
  assert.deepEqual(view.webContents.sent, []);
  assert.equal(tabs.removeSignIn('national-general', scope, {url:'https://natgenagency.com/'}).saved, '');
});

test('desktop: carriers the owner added open only with a valid address', () => {
  assert.equal(resolveCarrier('custom-progressive', {name:'Progressive', url:'http://foragentsonly.com'}), null);
  assert.equal(resolveCarrier('custom-progressive', {url:'https://www.foragentsonly.com/'}), null);
  assert.equal(resolveCarrier('../mercury', {name:'x', url:'https://x.com'}), null);
  const progressive = resolveCarrier('custom-progressive', {name:'Progressive', url:'https://www.foragentsonly.com/login/'});
  assert.deepEqual([progressive.domains, progressive.usual], [['foragentsonly.com'], false]);
  const {views, tabs} = harness();
  tabs.select('custom-progressive', 'scope', {name:'Progressive', url:'https://www.foragentsonly.com/login/'});
  assert.equal(views[0].url, 'https://www.foragentsonly.com/login/');
  assert.throws(() => tabs.select('custom-nothing', 'scope'), /Select a carrier/);
});

test('the carrier site makes room for the floating Cove window instead of covering it', async () => {
  const {avoidBox} = await import('../app/lib/native-view-bounds.ts');
  const site = {x:330, y:420, width:1580, height:800};
  assert.deepEqual(avoidBox(site, null), site);
  assert.deepEqual(avoidBox(site, {x:0, y:0, width:100, height:100}), site);
  // Cove in the bottom-right corner (like David's screenshot): the site keeps everything left of it.
  assert.deepEqual(avoidBox(site, {x:1430, y:580, width:510, height:620}), {x:330, y:420, width:1100, height:800});
  // Minimized Cove bar at the bottom: the site keeps everything above it.
  assert.deepEqual(avoidBox(site, {x:330, y:1160, width:1580, height:60}), {x:330, y:420, width:1580, height:740});
});

test('desktop: carrier sites follow dark mode and repaint when shown again', async () => {
  const {views, tabs} = harness();
  tabs.select('mercury', 'scope');
  const view = views[0], wc = view.webContents;
  const inserted = [], removed = [];
  let invalidated = 0, background = '';
  Object.assign(wc, {insertCSS:async css => { inserted.push(css); return 'key-' + inserted.length; }, removeInsertedCSS:async key => { removed.push(key); }, invalidate:() => { invalidated++; }});
  view.setBackgroundColor = color => { background = color; };
  const box = {x:300, y:200, width:800, height:600};
  tabs.bounds('mercury', {visible:true, bounds:box, dark:true});
  await new Promise(resolve => setImmediate(resolve));
  assert.match(inserted[0], /invert/);
  assert.equal(background, '#161618');
  assert.equal(invalidated, 1);
  tabs.bounds('mercury', {visible:true, bounds:box, dark:true});
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([inserted.length, invalidated], [1, 1]);
  tabs.bounds('mercury', {visible:false, bounds:box, dark:true});
  tabs.bounds('mercury', {visible:true, bounds:box, dark:false});
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(removed, ['key-1']);
  assert.equal(background, '#ffffff');
  assert.equal(invalidated, 2);
  // A new page in dark mode gets the style again.
  tabs.bounds('mercury', {visible:true, bounds:box, dark:true});
  await new Promise(resolve => setImmediate(resolve));
  wc.emit('did-navigate'); wc.emit('dom-ready');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(inserted.filter(css => /invert/.test(css)).length, 3);
  // Every page also gets the hairline scrollbar (no wide grey bar with arrows), in light and dark mode.
  assert.equal(inserted.filter(css => /::-webkit-scrollbar-button\{display:none/.test(css)).length, 1);
});

/* ---- The sidebar: only Cove arranges it ---- */
import {cleanSidebarLayout, findTab, openTabIntent, sidebarTabs, cleanOpenTab} from '../app/lib/workspace-layout.ts';
const side = value => change({kind:'sidebar', layoutAction:null, target:null, position:null, ...value});
const shown = p => sidebarTabs(p.sidebarLayout).filter(tab => !tab.hidden).map(tab => tab.label);

test('Cove adds Instagram to the sidebar by name, and it opens like any tab', () => {
  const start = profile();
  const plan = planCoveChanges(start, [side({layoutAction:'add-app', name:'Instagram', position:2})]);
  assert.deepEqual(plan.errors, []);
  assert.match(plan.ready[0].summary, /Add Instagram to the sidebar \(position 2\) · instagram\.com/);
  const saved = cleanWorkspaceProfile({...start, ...plan.patch});
  assert.deepEqual(shown(saved).slice(0, 3), ['Today', 'Instagram', 'Dialer']);
  const tabs = sidebarTabs(saved.sidebarLayout);
  assert.equal(tabs[1].app.url, 'https://www.instagram.com/');
  assert.equal(findTab('my instagram', tabs), tabs[1].id);
  assert.equal(openTabIntent('open Instagram', tabs), tabs[1].id);
  assert.match(planCoveChanges(saved, [side({layoutAction:'add-app', name:'IG'})]).errors[0], /already in your sidebar/);
  // Unknown sites need the exact address; Cove never invents one.
  assert.match(planCoveChanges(start, [side({layoutAction:'add-app', name:'My agency portal'})]).errors[0], /exact https/);
  assert.match(planCoveChanges(start, [side({layoutAction:'add-app', name:'Portal', url:'http://portal.example.com'})]).errors[0], /exact https/);
  const removed = planCoveChanges(saved, [side({layoutAction:'remove-app', target:'Instagram'})]);
  assert.deepEqual(cleanWorkspaceProfile({...saved, ...removed.patch}).sidebarLayout.apps, []);
});

test('Cove hides, renames, moves and brings back insurance tabs, and can reset the sidebar', () => {
  const start = profile({mode:'insurance',industry:'insurance'});
  const plan = planCoveChanges(start, [
    side({layoutAction:'hide', target:'Miner'}),
    side({layoutAction:'rename', target:'contacts', name:'Leads'}),
    side({layoutAction:'move', target:'Quoter', position:1}),
  ]);
  assert.deepEqual(plan.errors, []);
  const saved = cleanWorkspaceProfile({...start, ...plan.patch});
  assert.deepEqual(shown(saved), ['Quoter', 'Today', 'Dialer', 'Leads', 'Messages', 'Email', 'Calendar', 'Clients', 'Reports', 'Industry Tools']);
  assert.match(plan.ready[0].warning, /Nothing is deleted/);
  // Hidden tabs still open when asked.
  assert.equal(openTabIntent('go to the miner tab', sidebarTabs(saved.sidebarLayout)), 'miner');
  assert.equal(openTabIntent('open reports', sidebarTabs(saved.sidebarLayout)), 'activity');
  assert.equal(openTabIntent('open settings', sidebarTabs(saved.sidebarLayout)), 'settings');
  assert.equal(openTabIntent('show me leads who never answered', sidebarTabs(saved.sidebarLayout)), null);
  assert.match(planCoveChanges(saved, [side({layoutAction:'hide', target:'Miner'})]).errors[0], /already hidden/);
  const back = planCoveChanges(saved, [side({layoutAction:'show', target:'miner'}), side({layoutAction:'rename', target:'Leads', name:'Contacts'})]);
  const restored = cleanWorkspaceProfile({...saved, ...back.patch});
  assert.ok(shown(restored).includes('Miner') && shown(restored).includes('Contacts'));
  assert.equal(restored.sidebarLayout.items.find(item => item.id === 'leads').label, '');
  const reset = planCoveChanges(saved, [side({layoutAction:'reset'})]);
  assert.deepEqual(reset.patch.sidebarLayout, {items:[], apps:[]});
  assert.match(planCoveChanges(start, [side({layoutAction:'reset'})]).errors[0], /already has/);
  assert.match(planCoveChanges(start, [side({layoutAction:'hide', target:'Facebook'})]).errors[0], /no “Facebook” tab/);
});

test('A saved sidebar keeps only clean entries, and Cove opens only safe addresses', () => {
  const layout = cleanSidebarLayout({items:[{id:'today', hidden:true}, {id:'evil', label:'x'}, {id:'app-ig', label:'<b>IG</b>'}, {id:'today'}],
    apps:[{id:'app-ig', name:'Instagram', url:'https://www.instagram.com/'}, {id:'app-bad', name:'Bad', url:'javascript:alert(1)'}, {id:'nope', name:'X', url:'https://x.com'}]});
  assert.deepEqual(layout.apps.map(app => app.id), ['app-ig']);
  assert.deepEqual(layout.items, [{id:'today', label:'', hidden:true}, {id:'app-ig', label:'bIG/b', hidden:false}]);
  assert.equal(cleanOpenTab('https://user:pw@evil.com'), null);
  assert.equal(cleanOpenTab('http://example.com'), null);
  assert.equal(cleanOpenTab('https://www.facebook.com/business'), 'https://www.facebook.com/business');
  assert.equal(cleanOpenTab('Instagram'), 'Instagram');
  assert.equal(openTabIntent('open https://www.example.com/portal', []), 'https://www.example.com/portal');
  assert.equal(openTabIntent('open facebook', []), 'Facebook');
  // A new workspace has the usual sidebar.
  assert.deepEqual(shown(profile()), ['Today', 'Dialer', 'Contacts', 'Messages', 'Email', 'Calendar', 'Quoter', 'Miner', 'Clients', 'Reports', 'Industry Tools']);
});

test('plain sidebar requests become sidebar changes without the AI', async () => {
  const {sidebarRequest} = await import('../app/lib/workspace-layout.ts');
  const layout = profile().sidebarLayout;
  const run = text => sidebarRequest(text, layout);
  assert.deepEqual(run('Hey Cove, can you add trading to our sidebar?'), {layoutAction:'show', target:'trading', name:null, url:null, position:null});
  assert.equal(run('put Vyra in the sidebar please').target, 'vyra');
  assert.equal(run('show arbitrage again').layoutAction, 'show');
  for (const text of ['Hey Cove, add Vira to my sidebar.', 'add Vera to my sidebar', 'turn on Vyra']) assert.equal(run(text)?.target, 'vyra', text);
  assert.deepEqual(run('add Instagram to the sidebar'), {layoutAction:'add-app', target:null, name:'Instagram', url:null, position:null});
  assert.equal(run('add https://agents.example.com/portal to my sidebar').url, 'https://agents.example.com/portal');
  assert.deepEqual(run('hide Miner from the sidebar'), {layoutAction:'hide', target:'miner', name:null, url:null, position:null});
  assert.equal(run('remove reports from the menu').target, 'activity');
  assert.deepEqual(run('Rename Clients to My Book'), {layoutAction:'rename', target:'clients', name:'My Book', url:null, position:null});
  assert.deepEqual(run('move quoter to the top'), {layoutAction:'move', target:'quoter', name:null, url:null, position:1});
  assert.equal(run('move Calendar to position 3').position, 3);
  assert.equal(run('reset the sidebar').layoutAction, 'reset');
  // Not sidebar requests, or too complex: left to the AI.
  for (const text of ['add Taylor to my contacts', 'who should I call first?', 'put Quoter first and hide Miner', 'add a note to Taylor', 'add trading', 'rename Taylor to Tay'])
    assert.equal(run(text), null, text);

  const plan = planCoveChanges(profile(), [change({kind:'sidebar', ...run('add trading to our sidebar')})]);
  assert.deepEqual(plan.errors, []);
  assert.equal(plan.ready[0].summary, 'Show AI Trading in the sidebar again');
  assert.equal(plan.patch.sidebarLayout.items.find(item => item.id === 'trading').hidden, false);
  // Fathom starts hidden; asking Cove for it puts it in the sidebar.
  assert.ok(!shown(profile()).includes('Fathom'));
  assert.deepEqual(run('Cove, add Fathom to my sidebar'), {layoutAction:'show', target:'fathom', name:null, url:null, position:null});
  const fathom = planCoveChanges(profile(), [change({kind:'sidebar', ...run('add Fathom to my sidebar')})]);
  assert.deepEqual(fathom.errors, []);
  assert.ok(sidebarTabs(fathom.patch.sidebarLayout).some(tab => tab.id === 'fathom' && !tab.hidden));
});

test('direct NatGen routing, older Windows clients and office-specific settings',()=>{
  const nat='national-general', legacy='https://portal.firstconnectinsurance.com/signin';
  const base=workspaceCarriers().find(c=>c.id===nat);
  assert.equal(base.url,'https://natgenagency.com/');
  assert.equal(credentialIntent('my First Connect login',workspaceCarriers()).carrierId||'', '');
  assert.equal(credentialIntent('my Bristol West login',workspaceCarriers()).carrierId,'farmers');
  assert.equal(carrierNamed('National General insurance').id,nat);
  const manual=workspaceCarriers([{id:nat,name:'National General',url:'https://agency.example.org/ng',custom:false},
    {id:'hagerty',name:'Hagerty',url:'https://www.hagertyagent.com/',custom:false},
    {id:'bristol-west',name:'Bristol West',url:'https://www.bwproducers.com/',custom:false}]);
  assert.equal(manual.find(c=>c.id===nat).url,'https://agency.example.org/ng');
  assert.ok(manual.some(c=>c.id==='hagerty')&&manual.some(c=>c.id==='bristol-west'));
  assert.equal(resolveCarrier(nat,{url:legacy}).url,base.url);
  assert.equal(resolveCarrier(nat,{url:legacy,configured:true}).url,legacy);
  assert.match(planCoveChanges(profile(),[change({kind:'carrier',carrierAction:'set-url',carrierId:nat,url:legacy})]).errors[0],/opens directly/);
  assert.equal(nativeCarrierId('mercury'), 'mercury');
  assert.equal(nativeCarrierId(nat,true),nat);
  const older=resolveCarrier(nativeCarrierId(nat),base);
  assert.equal(older.url,base.url);
  assert.equal(signInKey('office',older),signInKey('office',resolveCarrier(nat)));
});
