import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtempSync, readFileSync, rmSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {JSDOM} from 'jsdom';
import {carrierFlow, createFlowStore, placeOf} from '../desktop/carrier-flows.mjs';
import {createCarrierTabs, resolveCarrier} from '../desktop/carrier-tabs.mjs';
import {COMMIT, PERSONAL_LABEL, SAFE_ADVANCE, SENSITIVE_LABEL, createLessonStore, fillPlan, recipeFor} from '../desktop/quote-lessons.mjs';
import {SITE_SKIP, SNAPSHOT_CODE, cleanSnapshot, createMapper, mapSummary, mapTasks, mergeMap, emptyMap, missedBoxes, pagePress, pageSnapshot, pressCode} from '../desktop/quote-map.mjs';

const preloadSource = readFileSync(new URL('../desktop/carrier-preload.cjs', import.meta.url), 'utf8');
const fakeCrypto = () => ({available:() => true, encrypt:text => Buffer.from('sealed:' + Buffer.from(text).toString('hex')), decrypt:buffer => Buffer.from(buffer.toString().slice(7), 'hex').toString()});
const ana = {name:'Ana Ruiz', phone:'(213) 555-0147', email:'ana@example.test', zip:'90012', effectiveDate:'2026-12-15', vehicle:'2019 Toyota Camry LE', vin:'', annualMiles:'12000',
  bodilyInjury:'$100,000 / $300,000', propertyDamage:'', comprehensive:'', collision:'', uninsuredInjury:'', medicalPayments:'', towing:''};
const temp = () => mkdtempSync(path.join(tmpdir(), 'carrier-flows-'));

test('Farmers follows its dashboard into Apex and Alta; Bristol West quotes in Alta', () => {
  const farmers = carrierFlow(resolveCarrier('farmers'));
  const bristol = carrierFlow(resolveCarrier('bristol-west'));
  assert.deepEqual(placeOf(farmers, 'https://eagent.farmersinsurance.com/home'), {allowed:true, kind:'own', host:'eagent.farmersinsurance.com', site:'farmersinsurance.com', name:'eAgent'});
  assert.equal(placeOf(farmers, 'https://apex.farmersinsurance.com/start').name, 'Apex');
  assert.equal(placeOf(farmers, 'https://alta.farmers.com/quote').name, 'Alta');
  assert.equal(placeOf(farmers, 'https://alta-agent.farmers.com/quote/123').name, 'Alta');
  const alta = placeOf(bristol, 'https://alta.farmers.com/quote');
  assert.deepEqual([alta.allowed, alta.kind, alta.name], [true, 'linked', 'Alta']);
  assert.equal(placeOf(bristol, 'https://www.bwproducers.com/').kind, 'own');
  assert.equal(placeOf(bristol, 'https://company.okta.com/app/sso').kind, 'identity');
  // Not on any flow, not https, a port or sign-in details in the address: never followed.
  for (const url of ['https://evil.example.com/', 'http://alta.farmers.com/', 'https://alta.farmers.com:8443/', 'https://user:pw@alta.farmers.com/', 'javascript:alert(1)', 'about:blank']) {
    assert.equal(placeOf(bristol, url).allowed, false, url);
  }
  // Mercury has no flow file entry: only its own websites and sign-on providers.
  assert.equal(placeOf(carrierFlow(resolveCarrier('mercury')), 'https://alta.farmers.com/').allowed, false);
});

test('the workspace and the owner can add websites to a flow without a code change', () => {
  const dir = temp();
  try {
    const store = createFlowStore({file:path.join(dir, 'flows.json')});
    store.allow('farmers', 'apexquotes.net', 'Apex');
    assert.throws(() => store.allow('farmers', 'localhost'), /can’t/);
    const again = createFlowStore({file:path.join(dir, 'flows.json')});
    assert.deepEqual(again.sites('farmers'), ['apexquotes.net']);
    const flow = carrierFlow(resolveCarrier('farmers'), {learned:again.list('farmers')});
    assert.equal(placeOf(flow, 'https://agents.apexquotes.net/q').name, 'Apex');
    const fromWorkspace = resolveCarrier('mercury', {url:'https://www.mercuryfirst.com/', name:'Mercury', sites:['newrater.example.com', 'not a host', 'x.local']});
    assert.deepEqual(fromWorkspace.sites.map(s => s.domains[0]), ['newrater.example.com']);
    assert.equal(placeOf(carrierFlow(fromWorkspace), 'https://newrater.example.com/').allowed, true);
    again.remove('farmers', 'apexquotes.net');
    assert.deepEqual(again.sites('farmers'), []);
  } finally { rmSync(dir, {recursive:true, force:true}); }
});

function fakeTabs({flows = null, lessons = null, vault = null, exportDir = '', autoMapMs = 0} = {}) {
  const views = [];
  class View {
    constructor(options) {
      this.options = options; views.push(this);
      const wc = new EventEmitter();
      wc.navigationHistory = {canGoBack:() => false};
      wc.sent = []; wc.loads = [];
      const main = {parent:null, detached:false, processId:1, routingId:1, sent:[], send:(...args) => main.sent.push(args), executeJavaScript:async () => null};
      Object.defineProperty(main, 'url', {get:() => this.url});
      wc.mainFrame = main;
      main.framesInSubtree = [main];
      Object.assign(wc, {getURL:() => this.url, isLoading:() => false, isDestroyed:() => false, close() {}, send:(...args) => wc.sent.push(args),
        setWindowOpenHandler:fn => { wc.openHandler = fn; }, loadURL:async (url, options) => { wc.loads.push([url, options]); this.url = url; }});
      this.webContents = wc;
    }
    setVisible() {} setBounds() {}
  }
  const win = {isDestroyed:() => false, getContentSize:() => [800, 600], contentView:{addChildView() {}, removeChildView() {}}};
  const tabs = createCarrierTabs({getWindow:() => win, WebContentsView:View, lessons, flows, vault, exportDir, autoMapMs, onState() {},
    session:{fromPartition:() => ({setPermissionRequestHandler() {}, setPermissionCheckHandler() {}})}});
  return {tabs, views};
}
const navigate = (wc, url) => { let stopped = false; wc.emit('will-navigate', {preventDefault() { stopped = true; }, url}, url); return stopped; };

test('a carrier tab follows its flow, asks once about a new website, and opens new windows in the tab', () => {
  const dir = temp();
  try {
    const flows = createFlowStore({file:path.join(dir, 'flows.json')});
    const {tabs, views} = fakeTabs({flows});
    tabs.select('bristol-west', 'agency/member');
    const wc = views[0].webContents;
    assert.ok(views[0].options.webPreferences.nodeIntegrationInSubFrames);
    assert.equal(views[0].options.webPreferences.sandbox, true);
    // Bristol West → Alta is followed.
    assert.equal(navigate(wc, 'https://alta.farmers.com/quote/new'), false);
    views[0].url = 'https://alta.farmers.com/quote/new';
    assert.deepEqual([tabs.state().host, tabs.state().hop], ['alta.farmers.com', 'Alta']);
    // A popup to another website of the flow (a single sign-on form post) opens in the tab, form data and all.
    views[0].url = 'https://www.bwproducers.com/home';
    const body = {data:[{type:'rawData', bytes:Buffer.from('SAMLResponse=x')}], contentType:'application/x-www-form-urlencoded'};
    assert.deepEqual(wc.openHandler({url:'https://alta.farmers.com/sso', postBody:body, referrer:{url:'https://www.bwproducers.com/', policy:'default'}}), {action:'deny'});
    assert.equal(wc.loads.at(-1)[0], 'https://alta.farmers.com/sso');
    assert.equal(wc.loads.at(-1)[1].postData, body.data);
    assert.match(wc.loads.at(-1)[1].extraHeaders, /x-www-form-urlencoded/);
    // A website nobody listed yet: stop and ask.
    assert.equal(navigate(wc, 'https://quote.newrater.com/start?id=1'), true);
    assert.deepEqual(tabs.state().ask, {host:'quote.newrater.com', site:'newrater.com', name:'Quote'});
    tabs.action('bristol-west', 'allow-site');
    assert.equal(wc.loads.at(-1)[0], 'https://quote.newrater.com/start?id=1');
    assert.equal(tabs.state().ask, null);
    assert.deepEqual(flows.sites('bristol-west'), ['newrater.com']);
    assert.equal(navigate(wc, 'https://other.newrater.com/'), false);
    // Not now keeps the tab where it is.
    assert.equal(navigate(wc, 'https://elsewhere.example.org/'), true);
    tabs.action('bristol-west', 'deny-site');
    assert.equal(tabs.state().ask, null);
    assert.match(tabs.state().error, /Open in browser/);
    // On a page off the flow, a blank window is refused.
    views[0].url = 'https://elsewhere.example.org/';
    assert.deepEqual(wc.openHandler({url:'about:blank'}), {action:'deny'});
  } finally { rmSync(dir, {recursive:true, force:true}); }
});

test('saved sign-ins are filled only on the carrier’s own websites, never on Alta or another hop', () => {
  const filled = [];
  const vault = {available:() => true, get:() => ({username:'agent7', password:'pw'}), set() {}, remove() {}};
  const {tabs, views} = fakeTabs({vault});
  tabs.select('bristol-west', 'agency/member');
  const wc = views[0].webContents;
  wc.send = (...args) => filled.push(args);
  views[0].url = 'https://alta.farmers.com/login';
  tabs.login({sender:wc, senderFrame:{parent:null, url:views[0].url}}, {type:'form', user:true, password:true});
  assert.equal(filled.length, 0);
  views[0].url = 'https://www.bwproducers.com/login';
  tabs.login({sender:wc, senderFrame:{parent:null, url:views[0].url}}, {type:'form', user:true, password:true});
  assert.equal(filled[0][0], 'pacifica:carrier-fill');
});

test('Teach Cove keeps recording on every page and frame of the quote, across Apex and Alta', () => {
  const dir = temp();
  try {
    const store = createLessonStore({file:path.join(dir, 'lessons.json'), crypto:fakeCrypto()});
    const {tabs, views} = fakeTabs({lessons:store});
    tabs.select('farmers', 'agency/member');
    const view = views[0], wc = view.webContents;
    view.url = 'https://apex.farmersinsurance.com/customer/12345678';
    tabs.quote('farmers', 'teach', {client:ana});
    const top = {parent:null, url:view.url};
    tabs.observe({sender:wc, senderFrame:top}, {type:'step', step:{kind:'text', selector:'#first', label:'First name', value:'Ana'}});
    tabs.observe({sender:wc, senderFrame:top}, {type:'step', step:{kind:'click', selector:'#start', label:'Start Quote'}});
    // Alta loads: the new page gets "teach on" again (a fresh page starts with the recorder off).
    view.url = 'https://alta.farmers.com/quote/987654321/drivers';
    wc.sent.length = 0;
    wc.emit('did-stop-loading');
    assert.deepEqual(wc.sent, [['pacifica:carrier-teach', {on:true}]]);
    // An iframe inside Alta with its own boxes.
    const frame = {parent:wc.mainFrame, url:'https://alta.farmers.com/vehicles/frame', processId:1, routingId:7, detached:false, sent:[], send(...args) { this.sent.push(args); }};
    wc.mainFrame.framesInSubtree = [wc.mainFrame, frame];
    wc.emit('did-frame-finish-load', {}, false, 1, 7);
    assert.deepEqual(frame.sent, [['pacifica:carrier-teach', {on:true}]]);
    tabs.observe({sender:wc, senderFrame:frame}, {type:'step', step:{kind:'pick', selector:'#bi', label:'Bodily Injury', value:'100/300'}});
    tabs.observe({sender:wc, senderFrame:{parent:null, url:view.url}}, {type:'step', step:{kind:'text', selector:'#zip', label:'Garaging ZIP', value:'90012'}});
    const state = tabs.quote('farmers', 'stop');
    assert.match(state.notice, /Cove learned 3 of 4 steps from this quote across Apex → Alta/);
    assert.match(state.notice, /Map a quote/);
    const [lesson] = store.list('farmers');
    assert.deepEqual(lesson.flow.map(p => p.hop), ['Apex', 'Alta', 'Alta']);
    assert.deepEqual(lesson.steps.map(s => [s.page, s.selector]), [
      ['apex.farmersinsurance.com/customer/:id', '#first'], ['apex.farmersinsurance.com/customer/:id', '#start'],
      ['alta.farmers.com/vehicles/frame', '#bi'], ['alta.farmers.com/quote/:id/drivers', '#zip']]);
    assert.equal(lesson.steps.find(s => s.selector === '#bi').key, 'bodilyInjury');
    assert.equal(JSON.stringify(lesson).includes('Ana'), false);
  } finally { rmSync(dir, {recursive:true, force:true}); }
});

function page(html, url = 'https://alta.farmers.com/quote/1/drivers') {
  const dom = new JSDOM(`<!doctype html><head><title>Drivers – Ana Ruiz</title></head><body>${html}</body>`, {runScripts:'outside-only', url});
  const {window} = dom;
  window.CSS = {escape:value => String(value).replace(/["\\#.:\[\]]/g, '\\$&')};
  window.Element.prototype.getBoundingClientRect = function () { return this.hasAttribute('data-hidden') ? {width:0, height:0} : {width:100, height:20}; };
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', {get() { return this.textContent; }});
  return window;
}
const QUOTE_PAGE = `<nav class="quote-steps"><a href="/quote/1/drivers" aria-current="page">Drivers</a><a href="/quote/1/vehicles" id="toVehicles">Vehicles</a><a href="/home">Home</a></nav>
  <h1>Drivers for Ana Ruiz</h1>
  <form><fieldset><legend>Primary driver</legend>
    <label for="fn">First name</label><input id="fn" value="Ana" required><label for="ln">Last name</label><input id="ln" value="Ruiz">
    <label for="dob">Date of birth</label><input id="dob" type="date" value="1990-04-02">
    <label for="ssn">SSN</label><input id="ssn" value="123-45-6789">
    <label for="dl">Driver license number</label><input id="dl" value="D1234567">
    <select id="marital" aria-label="Marital status"><option>Choose</option><option selected>Married</option></select>
    <select id="bi" aria-label="Bodily injury"><option value="">Choose</option><option>25/50</option><option selected>100/300</option></select>
    <input type="radio" name="garage" value="y" id="gy" checked><label for="gy">Garaged at home</label>
    <input type="radio" name="garage" value="n" id="gn"><label for="gn">Garaged elsewhere</label>
    <div role="combobox" id="term" aria-label="Policy term" aria-controls="termList">6 months</div><ul role="listbox" id="termList"><li role="option">6 months</li><li role="option">12 months</li></ul>
    <input id="later" data-hidden aria-label="Prior carrier">
  </fieldset>
  <p>Call 213-555-0147 or ana@example.test · Policy 4458812</p>
  <button type="button" id="next">Next</button><button type="button" id="bind">Bind policy</button><button type="button" id="email">Email quote</button>
  <button type="button" id="add">Add driver</button></form>`;

test('a page snapshot keeps every box, option and button, and none of the typed values', () => {
  const window = page(QUOTE_PAGE);
  const snap = JSON.parse(JSON.stringify(window.eval(SNAPSHOT_CODE)));
  const saved = JSON.stringify(snap);
  for (const secret of ['Ana', 'Ruiz', '1990', '123-45-6789', 'D1234567', 'Married', '555-0147', 'example.test', '4458812']) assert.equal(saved.includes(secret), false, secret);
  const by = Object.fromEntries(snap.fields.map(f => [f.selector, f]));
  assert.deepEqual(Object.keys(by), ['#fn', '#ln', '#dob', '#ssn', '#dl', '#marital', '#bi', '#gy', '#term', '#later']);
  assert.deepEqual([by['#fn'].filled, by['#fn'].required, by['#fn'].section], [true, true, 'Primary driver']);
  assert.deepEqual([by['#ssn'].sensitive, by['#dl'].sensitive, by['#ssn'].options], [true, true, []]);
  assert.deepEqual(by['#marital'].options, [], 'personal dropdowns keep no options');
  assert.deepEqual(by['#bi'].options, ['Choose', '25/50', '100/300']);
  assert.deepEqual(by['#gy'].options, ['Garaged at home', 'Garaged elsewhere']);
  assert.deepEqual([by['#term'].kind, by['#term'].options], ['pick', ['6 months', '12 months']]);
  assert.equal(by['#later'].visible, false);
  const actions = Object.fromEntries(snap.actions.map(a => [a.label, a.kind]));
  assert.deepEqual(actions, {Drivers:'nav', Vehicles:'nav', Home:'other', Next:'advance', 'Bind policy':'commit', 'Email quote':'commit', 'Add driver':'other'});
  assert.ok(!snap.headings.some(h => h.startsWith('Drivers for')), 'headings about the client are dropped');
  assert.ok(snap.headings.includes('Primary driver'));
  assert.equal(snap.title, '');
  assert.ok(snap.outline.some(line => line.includes('fieldset')));
  assert.ok(!snap.outline.join('\n').includes('Ana'));
  const clean = cleanSnapshot(snap, {page:'alta.farmers.com/quote/:id/drivers', hop:'Alta', host:'alta.farmers.com'});
  assert.equal(clean.fields.length, 10);
});

test('pressing during a walk refuses bind/email buttons and buttons whose text changed', () => {
  const window = page(QUOTE_PAGE);
  let next = 0, bind = 0;
  window.document.getElementById('next').addEventListener('click', () => next++);
  window.document.getElementById('bind').addEventListener('click', () => bind++);
  assert.equal(window.eval(pressCode('#bind', 'Bind policy')), false);
  assert.equal(window.eval(pressCode('#next', 'Continue')), false);
  assert.equal(window.eval(pressCode('#next', 'Next')), true);
  assert.deepEqual([next, bind], [1, 0]);
});

test('the page script and the desktop app share the privacy and button rules', () => {
  const source = pageSnapshot.toString();
  for (const pattern of [SENSITIVE_LABEL, PERSONAL_LABEL, SAFE_ADVANCE, COMMIT]) assert.ok(source.includes(pattern.source), pattern.toString());
  assert.ok(pagePress.toString().includes(COMMIT.source));
  for (const pattern of [SENSITIVE_LABEL, SAFE_ADVANCE, COMMIT]) assert.ok(preloadSource.includes(pattern.toString()), pattern.toString());
});

// A fake portal of three pages across two websites. Pressing Next or a step link moves between them.
function fakePortal() {
  const pages = {
    'apex.farmersinsurance.com/customer/:id': {fields:[{kind:'text', selector:'#first', label:'First name', filled:true}], actions:[{selector:'#start', label:'Start Quote', kind:'advance'}, {selector:'#delete', label:'Delete customer', kind:'other'}], to:{'#start':'alta.farmers.com/quote/:id/drivers'}},
    'alta.farmers.com/quote/:id/drivers': {fields:[{kind:'text', selector:'#zip', label:'Garaging ZIP', filled:true}, {kind:'select', selector:'#bi', label:'Bodily injury', options:['25/50', '100/300'], filled:true}],
      actions:[{selector:'#tabVeh', label:'Vehicles', kind:'nav'}, {selector:'#bind', label:'Bind', kind:'advance'}], to:{'#tabVeh':'alta.farmers.com/quote/:id/vehicles'}},
    'alta.farmers.com/quote/:id/vehicles': {fields:[{kind:'text', selector:'#vin', label:'VIN', filled:true}, {kind:'radio', selector:'#use', label:'Use', options:['Commute', 'Pleasure'], filled:true}],
      actions:[{selector:'#tabDrv', label:'Drivers', kind:'nav'}, {selector:'#next', label:'Next', kind:'advance'}], to:{'#tabDrv':'alta.farmers.com/quote/:id/drivers', '#next':'alta.farmers.com/quote/:id/premium'}},
    'alta.farmers.com/quote/:id/premium': {fields:[], actions:[{selector:'#buy', label:'Buy now', kind:'other'}], to:{}, quoteShown:true},
  };
  let at = 'apex.farmersinsurance.com/customer/:id';
  const pressed = [];
  const target = {};
  return {
    pressed, at:() => at,
    frames:() => [{target, page:at, hop:at.startsWith('apex') ? 'Apex' : 'Alta', host:at.split('/')[0]}],
    run:async (_target, code) => {
      if (code === SNAPSHOT_CODE) { const p = pages[at]; return {title:'', headings:[], fields:p.fields.map(f => ({options:[], ...f})), actions:p.actions, outline:['form'], quoteShown:Boolean(p.quoteShown)}; }
      const [, selector] = /\)\("((?:[^"\\]|\\.)*)"/.exec(code);
      const action = pages[at].actions.find(a => a.selector === JSON.parse('"' + selector + '"'));
      pressed.push(action.label);
      if (pages[at].to[action.selector]) at = pages[at].to[action.selector];
      return true;
    },
  };
}

test('Map a quote walks every page and website of an existing quote and never presses bind, buy or delete', async () => {
  const dir = temp();
  try {
    const store = createLessonStore({file:path.join(dir, 'lessons.json'), crypto:fakeCrypto()});
    const portal = fakePortal();
    const messages = [];
    let done;
    const finished = new Promise(resolve => { done = resolve; });
    const mapper = createMapper({store, frames:portal.frames, run:portal.run, wait:(fn) => setTimeout(fn, 0), onChange:(_id, text) => { if (text) { messages.push(text); done(); } }});
    mapper.start('farmers', 'farmers', 'Farmers', true);
    assert.equal(mapper.status('farmers', 'farmers').mapping, true);
    await finished;
    assert.deepEqual(portal.pressed, ['Start Quote', 'Vehicles', 'Drivers', 'Vehicles', 'Next']);
    assert.equal(portal.at(), 'alta.farmers.com/quote/:id/premium');
    const map = store.map('farmers');
    assert.deepEqual(mapSummary(map), {pages:4, fields:5, sites:['Apex', 'Alta'], runs:1, updated:map.updated, tasks:{quotes:4}});
    assert.deepEqual(map.pages['alta.farmers.com/quote/:id/vehicles'].fields['#use'].options, ['Commute', 'Pleasure']);
    assert.equal(map.pages['alta.farmers.com/quote/:id/drivers'].actions['#bind\u0000Bind'].kind, 'commit');
    assert.match(messages.at(-1), /Cove mapped 4 pages \(5 new boxes\)\. Farmers map: 4 pages, 5 boxes across Apex → Alta\./);
    assert.equal(mapper.status('farmers', 'farmers').mapping, false);
    // What a recorded quote missed, and a fill run now knows the mapped pages and their safe Next.
    assert.equal(missedBoxes(map, recipeFor([], 'farmers')).length, 5);
    const plan = fillPlan(recipeFor([], 'farmers', map), 'alta.farmers.com/quote/:id/vehicles', ana);
    assert.deepEqual([plan.known, plan.advance], [true, {selector:'#next', label:'Next'}]);
    assert.equal(fillPlan(recipeFor([], 'farmers', map), 'alta.farmers.com/quote/:id/drivers', ana).advance, null, 'Bind is never an advance');
    // Forgetting the carrier's lessons forgets its map too.
    store.forget('farmers');
    assert.equal(store.map('farmers'), null);
  } finally { rmSync(dir, {recursive:true, force:true}); }
});

test('maps merge across runs and the carrier tab saves a map file without typed values', async () => {
  const map = emptyMap('farmers');
  const snap = cleanSnapshot({fields:[{kind:'select', selector:'#bi', label:'BI', options:['25/50'], filled:true}], actions:[]}, {page:'p', hop:'Alta'});
  mergeMap(map, snap);
  mergeMap(map, cleanSnapshot({fields:[{kind:'select', selector:'#bi', label:'BI', options:['100/300'], filled:false}, {kind:'text', selector:'#pw', label:'Password', options:['x']}], actions:[{selector:'#b', label:'Bind', kind:'advance'}]}, {page:'p'}));
  assert.deepEqual(map.pages.p.fields['#bi'].options, ['25/50', '100/300']);
  assert.equal(map.pages.p.fields['#bi'].filledSeen, 1);
  assert.deepEqual([map.pages.p.fields['#pw'].sensitive, map.pages.p.fields['#pw'].options], [true, []]);
  assert.equal(Object.values(map.pages.p.actions)[0].kind, 'commit');

  const dir = temp();
  try {
    const store = createLessonStore({file:path.join(dir, 'lessons.json'), crypto:fakeCrypto()});
    store.saveMap('farmers', map);
    const {tabs, views} = fakeTabs({lessons:store, exportDir:path.join(dir, 'Downloads')});
    tabs.select('farmers', 'agency/member');
    views[0].url = 'https://alta.farmers.com/quote/1';
    assert.deepEqual(tabs.state().quote.mapped.pages, 1);
    const state = tabs.quote('farmers', 'export-map');
    const file = /to (.+\.json)\.$/.exec(state.notice)[1];
    assert.ok(existsSync(file));
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).map.pages.p.fields['#bi'].label, 'BI');
    assert.throws(() => tabs.quote('farmers', 'map-stop') && tabs.quote('farmers', 'teach', {client:ana}) && tabs.quote('farmers', 'map', {walk:true}), /Stop teaching/);
  } finally { rmSync(dir, {recursive:true, force:true}); }
});

test('Mercury dec pages open in their own document window, downloads land in Downloads, and dark mode stays sharp', async () => {
  const dir = temp();
  try {
    const opened = [];
    const views = [];
    let downloadHandler = null;
    class View {
      constructor(options) {
        this.options = options; views.push(this);
        const wc = new EventEmitter();
        wc.navigationHistory = {canGoBack:() => false};
        wc.commands = [];
        wc.debugger = {attached:false, isAttached() { return this.attached; }, attach() { this.attached = true; }, sendCommand:async (name, params) => { wc.commands.push([name, params]); }};
        Object.assign(wc, {getURL:() => this.url, isLoading:() => false, isDestroyed:() => false, close() {}, send() {}, insertCSS:async () => { throw Error('no CSS expected'); },
          setWindowOpenHandler:fn => { wc.openHandler = fn; }, loadURL:async url => { this.url = url; }});
        this.webContents = wc;
      }
      setVisible() {} setBounds() {} setBackgroundColor() {}
    }
    const win = {isDestroyed:() => false, getContentSize:() => [800, 600], contentView:{addChildView() {}, removeChildView() {}}};
    const tabs = createCarrierTabs({getWindow:() => win, WebContentsView:View, exportDir:dir, openPath:file => opened.push(file), onState() {},
      session:{fromPartition:() => ({setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, on:(name, fn) => { if (name === 'will-download') downloadHandler = fn; }})}});
    tabs.select('mercury', 'agency/member');
    const view = views[0], wc = view.webContents;
    assert.equal(view.options.webPreferences.plugins, true, 'PDF viewer on');
    view.url = 'https://transcendac.mercuryinsurance.com/pc/PolicyFile.do';
    // Guidewire-style: a blank window the portal fills, or a document address on the same website.
    for (const url of ['about:blank', 'https://transcendac.mercuryinsurance.com/pc/document/download?id=9', 'blob:https://transcendac.mercuryinsurance.com/abc']) {
      const answer = wc.openHandler({url, disposition:'new-window'});
      assert.equal(answer.action, 'allow', url);
      assert.equal(answer.overrideBrowserWindowOptions.webPreferences.sandbox, true);
      assert.equal(answer.overrideBrowserWindowOptions.webPreferences.nodeIntegration, false);
    }
    // The document window can't wander off the carrier's websites.
    const child = {webContents:new EventEmitter()};
    child.webContents.setWindowOpenHandler = fn => { child.open = fn; };
    wc.emit('did-create-window', child);
    let stopped = false;
    child.webContents.emit('will-navigate', {preventDefault() { stopped = true; }}, 'https://evil.example.com/');
    assert.equal(stopped, true);
    stopped = false;
    child.webContents.emit('will-navigate', {preventDefault() { stopped = true; }}, 'https://docs.mercuryinsurance.com/dec.pdf');
    assert.equal(stopped, false);
    assert.deepEqual(child.open({url:'https://evil.example.com/'}), {action:'deny'});
    // A dec page sent as a download is saved to Downloads and opened.
    const item = new EventEmitter();
    Object.assign(item, {getFilename:() => 'DECLARATIONS 11072026.pdf', setSavePath(file) { this.file = file; }});
    downloadHandler({}, item);
    assert.equal(item.file, path.join(dir, 'DECLARATIONS 11072026.pdf'));
    item.emit('done', {}, 'completed');
    assert.deepEqual(opened, [item.file]);
    assert.match(tabs.state().notice, /Saved DECLARATIONS 11072026\.pdf to Downloads/);
    // Dark mode uses Chromium's own dark rendering (sharp text), not a CSS invert.
    tabs.bounds('mercury', {visible:true, bounds:{x:0, y:100, width:700, height:400}, dark:true});
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(wc.commands, [['Emulation.setAutoDarkModeOverride', {enabled:true}]]);
    tabs.bounds('mercury', {visible:true, bounds:{x:0, y:100, width:700, height:400}, dark:false});
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(wc.commands.at(-1), ['Emulation.setAutoDarkModeOverride', {}]);
  } finally { rmSync(dir, {recursive:true, force:true}); }
});

// Mercury-like portal: the same top menu on every page, a Documents page with an upload box, and buttons that act.
function fakeSite() {
  const top = [{selector:'#home', label:'Homepage', kind:'nav'}, {selector:'#queues', label:'Queues', kind:'nav'}, {selector:'#newq', label:'New Quote', kind:'nav'},
    {selector:'#policy', label:'Policy', kind:'nav'}, {selector:'#out', label:'Log out', kind:'nav'}, {selector:'#ext', label:'External Quote', kind:'nav', blank:true}];
  const nav = {'#home':'home', '#queues':'queues', '#newq':'newquote', '#policy':'policy'};
  const pages = {
    home:{fields:[{kind:'radio', selector:'#act', label:'Action', options:['Policy Summary', 'Proof of Insurance']}], actions:[{selector:'#start', label:'Start New Quote', kind:'advance'}, {selector:'#go', label:'Go', kind:'other'},
      {selector:'#pay', label:'Make a Payment', kind:'other', link:true}, {selector:'#tasks', label:'Tasks & Activities', kind:'other', link:true, href:'agentcenter.mercuryinsurance.com/tasks'}]},
    queues:{fields:[], actions:[{selector:'#uw', label:'Underwriting Requirements', kind:'other', link:true, href:'agentcenter.mercuryinsurance.com/uw'}, {selector:'#save', label:'Save', kind:'other'}]},
    newquote:{fields:[{kind:'text', selector:'#zip', label:'Garaging ZIP'}], actions:[]},
    policy:{fields:[], actions:[{selector:'#docs', label:'Documents', kind:'nav'}, {selector:'#outside', label:'Partner site', kind:'other', link:true, href:'partner.example.com/x'}]},
    docs:{fields:[{kind:'file', selector:'#file', label:'Attach proof of insurance'}], actions:[{selector:'#upload', label:'Upload', kind:'other'}, {selector:'#del', label:'Delete document', kind:'other'}]},
    tasks:{fields:[], actions:[]}, uw:{fields:[{kind:'select', selector:'#req', label:'Pending item', options:['Proof of prior', 'Photos']}], actions:[]},
  };
  const links = {'#docs':'docs', '#tasks':'tasks', '#uw':'uw', '#outside':'OFF'};
  let at = 'home';
  const history = [], pressed = [];
  return {pressed, history,
    frames:() => at === 'OFF' ? [] : [{target:{}, page:'agentcenter.mercuryinsurance.com/' + at, hop:'', host:'agentcenter.mercuryinsurance.com'}],
    back:() => { at = history.pop(); return true; },
    run:async (_target, code) => {
      if (code === SNAPSHOT_CODE) { const p = pages[at]; return {title:at, headings:[], fields:p.fields.map(f => ({options:[], ...f})), actions:[...top, ...p.actions], outline:[]}; }
      const selector = JSON.parse(/\)\(("(?:[^"\\]|\\.)*")/.exec(code)[1]);
      pressed.push(selector);
      const to = nav[selector] || links[selector];
      if (to) { history.push(at); at = to; }
      return true;
    }};
}

test('Map the whole site opens every menu, tab and link, never a button that acts, and indexes service pages', async () => {
  const dir = temp();
  try {
    const store = createLessonStore({file:path.join(dir, 'lessons.json'), crypto:fakeCrypto()});
    const site = fakeSite();
    let done;
    const finished = new Promise(resolve => { done = resolve; });
    const mapper = createMapper({store, frames:site.frames, run:site.run, back:site.back, wait:fn => setTimeout(fn, 0), onChange:(_id, text) => { if (text) done(text); }});
    mapper.start('mercury', 'mercury', 'Mercury', 'site');
    assert.equal(mapper.status('mercury', 'mercury').mode, 'site');
    await finished;
    for (const never of ['#start', '#go', '#pay', '#save', '#upload', '#del', '#out', '#ext']) assert.equal(site.pressed.includes(never), false, never);
    for (const opened of ['#queues', '#newq', '#policy', '#docs', '#tasks', '#uw', '#outside']) assert.ok(site.pressed.includes(opened), opened);
    const map = store.map('mercury');
    const pages = Object.keys(map.pages).map(p => p.split('/').at(-1)).sort();
    assert.deepEqual(pages, ['docs', 'home', 'newquote', 'policy', 'queues', 'tasks', 'uw']);
    // The page off the carrier's website was left with Back and never mapped.
    assert.equal(Object.keys(map.pages).some(p => p.includes('partner')), false);
    // Routes: how to reach the upload page from where the walk started.
    assert.deepEqual(map.pages['agentcenter.mercuryinsurance.com/docs'].route.map(r => r.label), ['Policy', 'Documents']);
    const tasks = mapTasks(map);
    assert.deepEqual(tasks.upload.map(t => t.page.split('/').at(-1)), ['docs']);
    assert.ok(tasks.upload[0].upload);
    assert.ok(tasks.proof.some(t => t.page.endsWith('/docs')) && tasks.proof.some(t => t.page.endsWith('/home')));
    assert.ok(tasks.underwriting.some(t => t.page.endsWith('/uw')));
    assert.equal(map.pages['agentcenter.mercuryinsurance.com/docs'].fields['#file'].kind, 'file');
    assert.ok(mapSummary(map).tasks.upload >= 1);
  } finally { rmSync(dir, {recursive:true, force:true}); }
});

test('the page snapshot sees Guidewire-style top tab bars as menus and keeps upload boxes', () => {
  const window = page(`<div class="gw-TabBarWidget"><a href="#" id="TabBar-Homepage">Homepage</a><a href="#" id="TabBar-Queues">Queues</a></div>
    <label for="up">Attach proof of insurance</label><input type="file" id="up" accept=".pdf,image/*"><button id="u">Upload</button>
    <a href="https://alta.farmers.com/quote/1/docs" id="docs">All documents</a>`);
  const snap = JSON.parse(JSON.stringify(window.eval(SNAPSHOT_CODE)));
  const by = Object.fromEntries(snap.actions.map(a => [a.label, a]));
  assert.deepEqual([by.Homepage.kind, by.Queues.kind, by.Upload.kind, by['All documents'].link], ['nav', 'nav', 'other', true]);
  assert.deepEqual(snap.fields.map(f => [f.kind, f.label, f.accept]), [['file', 'Attach proof of insurance', '.pdf,image/*']]);
  assert.ok(SITE_SKIP.test('Upload') && SITE_SKIP.test('Save') && !SITE_SKIP.test('Documents'));
});

// 2026-12-13: no Cove buttons. The Quoter tells the tab which client is open; Cove learns, fills and maps by itself.
test('Cove learns and fills a carrier quote on its own while a client is open, and never presses a button', () => {
  const dir = temp();
  try {
    const store = createLessonStore({file:path.join(dir, 'lessons.json'), crypto:fakeCrypto()});
    const {tabs, views} = fakeTabs({lessons:store});
    tabs.select('mercury', 'agency/member');
    const view = views[0], wc = view.webContents;
    // The Quoter says which client's quote is open; the tab starts watching. Nothing is learned yet, so nothing is filled.
    tabs.quote('mercury', 'auto', {client:ana});
    view.url = 'https://agents.mercuryinsurance.com/quote/driver';
    wc.sent.length = 0;
    wc.emit('did-stop-loading');
    assert.deepEqual(wc.sent, [['pacifica:carrier-teach', {on:true}]]);
    assert.equal(tabs.state().quote.mode, 'auto');
    const top = {parent:null, url:view.url};
    tabs.observe({sender:wc, senderFrame:top}, {type:'step', step:{kind:'text', selector:'#first', label:'First name', value:'Ana'}});
    tabs.observe({sender:wc, senderFrame:top}, {type:'step', step:{kind:'text', selector:'#zip', label:'Garaging ZIP', value:'90012'}});
    tabs.observe({sender:wc, senderFrame:top}, {type:'step', step:{kind:'text', selector:'#ssn', label:'SSN', value:'123-45-6789'}});
    tabs.observe({sender:wc, senderFrame:top}, {type:'step', step:{kind:'click', selector:'#next', label:'Next'}});
    // Moving on saves the lesson so far; moving on again updates the same lesson.
    view.url = 'https://agents.mercuryinsurance.com/quote/vehicle';
    wc.emit('did-stop-loading');
    assert.equal(store.list('mercury').length, 1);
    view.url = 'https://agents.mercuryinsurance.com/quote/coverage';
    wc.emit('did-stop-loading');
    assert.equal(store.list('mercury').length, 1);
    const lesson = store.list('mercury')[0];
    assert.equal(lesson.source, 'auto');
    assert.equal(JSON.stringify(lesson).includes('Ana') || JSON.stringify(lesson).includes('123-45'), false);
    // The next client: Cove fills the driver page it learned, empty boxes only, and never presses Next.
    tabs.quote('mercury', 'auto', {client:{...ana, name:'Ben Ortiz', zip:'90401'}});
    view.url = 'https://agents.mercuryinsurance.com/quote/driver';
    wc.sent.length = 0;
    wc.emit('did-stop-loading');
    wc.emit('did-navigate-in-page', {}, view.url, true);
    const fills = wc.sent.filter(([c]) => c === 'pacifica:carrier-quote-fill');
    assert.equal(fills.length, 1, 'the same page is filled once');
    const plan = fills[0][1];
    assert.deepEqual(plan.fields.map(f => [f.selector, f.value]), [['#first', 'Ben'], ['#zip', '90401']]);
    assert.equal(plan.advance, null);
    assert.equal(plan.background, true);
    // New boxes on a quote page go to OpenAI (labels only); boxes on pages Cove never learned from don't.
    tabs.observe({sender:wc, senderFrame:{parent:null, url:view.url}}, {type:'filled', filled:2, unknown:[{selector:'#year', label:'Vehicle Year', kind:'text', options:[]}]});
    assert.deepEqual(tabs.state().quote.unknown.map(u => u.selector), ['#year']);
    assert.match(tabs.state().quote.message, /filled 2 boxes/);
    view.url = 'https://agents.mercuryinsurance.com/policy/documents';
    wc.emit('did-stop-loading');
    tabs.observe({sender:wc, senderFrame:{parent:null, url:view.url}}, {type:'filled', filled:0, unknown:[{selector:'#doc', label:'Document Name', kind:'text', options:[]}]});
    assert.deepEqual(tabs.state().quote.unknown, []);
    // No client open: Cove stops watching.
    tabs.quote('mercury', 'auto', {client:null});
    assert.equal(tabs.state().quote.mode, '');
    assert.deepEqual(wc.sent.at(-1), ['pacifica:carrier-teach', {on:false}]);
  } finally { rmSync(dir, {recursive:true, force:true}); }
});

test('Cove maps each page the owner opens by itself, quietly, and only reads it', async () => {
  const dir = temp();
  try {
    const store = createLessonStore({file:path.join(dir, 'lessons.json'), crypto:fakeCrypto()});
    const {tabs, views} = fakeTabs({lessons:store, autoMapMs:5});
    tabs.select('mercury', 'agency/member');
    const view = views[0], wc = view.webContents;
    const ran = [];
    wc.mainFrame.executeJavaScript = async code => { ran.push(code); return {fields:[{kind:'text', selector:'#docName', label:'Document Name', options:[], filled:false}], actions:[{selector:'#search', label:'Search', kind:'button'}]}; };
    view.url = 'https://transcendac.mercuryinsurance.com/policy/documents';
    wc.emit('did-stop-loading');
    wc.emit('did-stop-loading');
    await new Promise(resolve => setTimeout(resolve, 60));
    assert.equal(ran.length, 1, 'one look per page, and nothing pressed');
    const map = store.map('mercury');
    assert.equal(Object.keys(map.pages).length, 1);
    assert.equal(tabs.state().notice, '', 'no message in the tab');
    assert.equal(tabs.state().quote.mapping, false);
    // The same page again within a minute isn't looked at again.
    wc.emit('did-stop-loading');
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(ran.length, 1);
  } finally { rmSync(dir, {recursive:true, force:true}); }
});

test('stop cancels a queued portal run and switching tabs drops the prior driver',()=>{
  const dir=temp();
  try{
    const store=createLessonStore({file:path.join(dir,'lessons.json'),crypto:fakeCrypto()});
    const {tabs,views}=fakeTabs({lessons:store});
    tabs.select('mercury','agency/member');
    const view=views[0], wc=view.webContents;
    view.url='https://agents.mercuryinsurance.com/quote/driver';
    const throttling=[];
    wc.getBackgroundThrottling=()=>true;
    wc.setBackgroundThrottling=value=>throttling.push(value);
    tabs.quote('mercury','fill',{client:ana,auto:true,fresh:true});
    assert.deepEqual(throttling,[false]);
    tabs.quote('mercury','stop');
    assert.deepEqual(throttling,[false,true]);
    wc.sent.length=0;
    wc.emit('did-stop-loading');
    assert.equal(tabs.state().quote.mode,'');
    assert.ok(!wc.sent.some(([channel])=>channel==='pacifica:carrier-quote-fill'));
    tabs.quote('mercury','fill',{client:ana,auto:true});
    tabs.select('farmers','agency/member');
    assert.throws(()=>tabs.quote('mercury','fill',{client:ana,auto:true}),/Select this carrier/);
    wc.sent.length=0;
    wc.emit('did-stop-loading');
    assert.equal(wc.sent.length,0);
    tabs.select('mercury','agency/member');
    assert.equal(tabs.state().quote.mode,'');
  }finally{rmSync(dir,{recursive:true,force:true});}
});
