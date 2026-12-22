import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {JSDOM} from 'jsdom';
import {CLIENT_KEYS, COMMIT, SAFE_ADVANCE, SENSITIVE_LABEL, cleanMappings, createLessonStore, fillPlan, lessonFromSteps,
  matchClientValue, pageKey, recipeFor, safeAdvance, sameChoice, sensitiveValue} from '../desktop/quote-lessons.mjs';
import {createCarrierTabs} from '../desktop/carrier-tabs.mjs';
import {QUOTE_FIELD_KEYS, cleanQuoteFieldAnswers, cleanQuoteFieldRequest} from '../app/lib/quote-field-map.ts';

const preloadSource = readFileSync(new URL('../desktop/carrier-preload.cjs', import.meta.url), 'utf8');
const ana = {name:'Ana Ruiz', phone:'(213) 555-0147', email:'ana@example.test', zip:'90012', effectiveDate:'2026-12-15', vehicle:'2019 Toyota Camry LE',
  vin:'4T1B11HK5KU123456', annualMiles:'12000', bodilyInjury:'$100,000 / $300,000', propertyDamage:'$50,000', comprehensive:'$500', collision:'$500',
  uninsuredInjury:'', medicalPayments:'', towing:''};
const ben = {...ana, name:'Ben Ortiz', phone:'3105550199', zip:'90401', effectiveDate:'2027-01-02', vehicle:'2021 Honda Civic', vin:'', bodilyInjury:'$30,000 / $60,000'};
const page = 'agents.mercuryinsurance.com/quote/driver';
const fakeCrypto = () => ({available:() => true, encrypt:text => Buffer.from('sealed:' + Buffer.from(text).toString('hex')), decrypt:buffer => Buffer.from(buffer.toString().slice(7), 'hex').toString()});

// What the preload would report while David quotes Ana in Mercury.
const watched = [
  {kind:'text', page, selector:'#firstName', label:'First Name', value:'Ana'},
  {kind:'text', page, selector:'#lastName', label:'Last Name', value:'Ruiz'},
  {kind:'text', page, selector:'#phone', label:'Phone', value:'213-555-0147'},
  {kind:'date', page, selector:'#effDate', label:'Effective Date', value:'12/15/2026'},
  {kind:'text', page, selector:'#zip', label:'Garaging ZIP', value:'90012'},
  {kind:'text', page, selector:'#ssn', label:'Social Security Number', value:'123-45-6789'},
  {kind:'text', page, selector:'#dl', label:'Driver License Number', value:'D1234567'},
  {kind:'text', page, selector:'#other', label:'Reference', value:'4111111111111111'},
  {kind:'text', page, selector:'#occupation', label:'Occupation', value:'Nurse'},
  {kind:'select', page, selector:'#marital', label:'Marital Status', value:'Married'},
  {kind:'select', page, selector:'#term', label:'Policy Term', value:'6 Months'},
  {kind:'select', page, selector:'#bi', label:'Bodily Injury', value:'100/300'},
  {kind:'click', page, selector:'#next', label:'Next'},
  {kind:'click', page, selector:'#bind', label:'Bind Policy'},
];

test('a lesson keeps where each client detail goes, never the typed values or anything private', () => {
  const lesson = lessonFromSteps({carrier:'mercury', steps:watched, client:ana, premiums:[{label:'6 month premium', amount:1234.5}, {label:'Ana Ruiz <b>', amount:9}]});
  const saved = JSON.stringify(lesson);
  for (const secret of ['Ana', 'Ruiz', '555-0147', '90012', '123-45-6789', 'D1234567', '4111111111111111', 'Nurse', 'Married']) assert.equal(saved.includes(secret), false, secret);
  const by = Object.fromEntries(lesson.steps.filter(s => s.kind !== 'click').map(s => [s.selector, s]));
  assert.deepEqual([by['#firstName'].key, by['#lastName'].key, by['#phone'].key, by['#effDate'].key, by['#zip'].key], ['firstName', 'lastName', 'phone', 'effectiveDate', 'zip']);
  assert.equal(by['#phone'].format, 1);
  assert.equal(by['#effDate'].format, 1);
  assert.deepEqual([by['#ssn'].source, by['#dl'].source, by['#other'].source], ['skip', 'skip', 'skip']);
  assert.deepEqual([by['#occupation'].source, by['#marital'].source], ['ask', 'ask']);
  assert.deepEqual(by['#term'], {kind:'select', page, selector:'#term', label:'Policy Term', source:'choice', value:'6 Months'});
  assert.equal(by['#bi'].key, 'bodilyInjury');
  assert.deepEqual(lesson.steps.filter(s => s.kind === 'click').map(s => s.label), ['Next']);
  assert.deepEqual(lesson.premiums, [{label:'6 month premium', amount:1234.5}]);
  assert.equal(lesson.coverages.bodilyInjury, '$100,000 / $300,000');
});

test('the recipe fills the next client with their own details', () => {
  const lesson = lessonFromSteps({carrier:'mercury', steps:watched, client:ana});
  const plan = fillPlan(recipeFor([lesson], 'mercury'), page, ben);
  const value = Object.fromEntries(plan.fields.map(f => [f.selector, f.value]));
  assert.deepEqual(value, {'#firstName':'Ben', '#lastName':'Ortiz', '#phone':'310-555-0199', '#effDate':'01/02/2027', '#zip':'90401', '#term':'6 Months', '#bi':'$30,000 / $60,000'});
  assert.deepEqual(plan.advance, {selector:'#next', label:'Next'});
  assert.equal(fillPlan(recipeFor([lesson], 'mercury'), 'other/page', ben).known, false);
  assert.equal(recipeFor([lesson], 'farmers').lessons, 0);
});

test('choices, money shapes and buttons', () => {
  assert.ok(sameChoice('$100,000 / $300,000', '100/300'));
  assert.ok(sameChoice('$500', '500 deductible'));
  assert.ok(sameChoice('100K/300K', '$100,000/$300,000'));
  assert.equal(sameChoice('$50,000', '100/300'), false);
  for (const ok of ['Next', 'Continue', 'Save & Continue', 'Get Quote', 'Rate', 'Calculate']) assert.ok(safeAdvance(ok), ok);
  for (const no of ['Bind Policy', 'Purchase', 'Continue to Payment', 'Submit Application', 'E-Sign', 'Accept and Issue', 'Email quote', 'Delete']) assert.equal(safeAdvance(no), false, no);
  assert.ok(sensitiveValue('123456789'));
  assert.equal(sensitiveValue('2135550147', ana), false);
  assert.equal(sensitiveValue('90012', ana), false);
  assert.equal(matchClientValue('Toyota', ana)?.key, 'vehicleMake');
  assert.equal(pageKey('https://agents.mercuryinsurance.com/Quote/12345678/Driver?token=secret#/step/2'), 'agents.mercuryinsurance.com/quote/:id/driver#/step/2');
});

test('the preload and the desktop app use the same privacy and button rules', () => {
  for (const pattern of [SENSITIVE_LABEL, SAFE_ADVANCE, COMMIT]) assert.ok(preloadSource.includes(pattern.toString()), pattern.toString());
  assert.deepEqual([...QUOTE_FIELD_KEYS], CLIENT_KEYS);
});

test('lessons are stored encrypted and can be forgotten per carrier', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cove-lessons-'));
  try {
    const file = path.join(dir, 'lessons.json');
    const store = createLessonStore({file, crypto:fakeCrypto()});
    store.add(lessonFromSteps({carrier:'mercury', steps:watched, client:ana}));
    store.add(lessonFromSteps({carrier:'farmers', steps:watched, client:ana}));
    assert.equal(readFileSync(file, 'utf8').includes('firstName'), false);
    const again = createLessonStore({file, crypto:fakeCrypto()});
    assert.equal(again.list('mercury').length, 1);
    again.forget('mercury');
    assert.deepEqual([again.list('mercury').length, again.list('farmers').length], [0, 1]);
    const locked = createLessonStore({file:path.join(dir, 'x.json'), crypto:{available:() => false}});
    assert.throws(() => locked.add({}), /encrypt/);
  } finally { rmSync(dir, {recursive:true, force:true}); }
});

test('OpenAI only sees box labels and can only answer with worksheet fields or listed options', () => {
  const request = cleanQuoteFieldRequest({carrier:'mercury', fields:[
    {selector:'#a', label:'Vehicle Year', kind:'text', options:[]},
    {selector:'#b', label:'Card Number', kind:'text', options:[]},
    {selector:'#c', label:'Payment Plan', kind:'select', options:['Monthly', 'Pay in full']}]});
  assert.deepEqual(request.boxes.map(b => b.selector), ['#a', '#c']);
  assert.equal(cleanQuoteFieldRequest({carrier:'Evil Site!', fields:[{selector:'#a', label:'x', kind:'text'}]}), null);
  const answers = cleanQuoteFieldAnswers({answers:[{selector:'#a', key:'vehicleYear', format:0, choice:''}, {selector:'#c', key:'', format:0, choice:'Monthly'},
    {selector:'#c', key:'', format:0, choice:'Wire me money'}, {selector:'#zz', key:'zip', format:0, choice:''}]}, request.boxes);
  assert.deepEqual(answers, [{selector:'#a', key:'vehicleYear', format:0}, {selector:'#c', choice:'Monthly'}]);
  const unknown = [{selector:'#a', page, label:'Vehicle Year', kind:'text', options:[]}, {selector:'#g', page, label:'Gender', kind:'select', options:['F', 'M']}];
  assert.deepEqual(cleanMappings([{selector:'#a', key:'vehicleYear'}, {selector:'#g', choice:'F'}], unknown).map(s => s.key), ['vehicleYear']);
});

function fakeTabs(store) {
  const views = [];
  class View {
    constructor(options) {
      this.options = options; views.push(this);
      const wc = new EventEmitter();
      wc.navigationHistory = {canGoBack:() => false};
      wc.sent = [];
      Object.assign(wc, {getURL:() => this.url, isLoading:() => false, isDestroyed:() => false, close() {}, send:(...args) => wc.sent.push(args),
        setWindowOpenHandler() {}, loadURL:async url => { this.url = url; }});
      this.webContents = wc;
    }
    setVisible() {} setBounds() {}
  }
  const win = {isDestroyed:() => false, getContentSize:() => [800, 600], contentView:{addChildView() {}, removeChildView() {}}};
  const states = [];
  const tabs = createCarrierTabs({getWindow:() => win, WebContentsView:View, lessons:store, onState:s => states.push(s),
    session:{fromPartition:() => ({setPermissionRequestHandler() {}, setPermissionCheckHandler() {}})}});
  return {tabs, views, states};
}

test('teach in a Mercury tab, then fill and continue for the next client', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cove-tabs-'));
  try {
    const store = createLessonStore({file:path.join(dir, 'lessons.json'), crypto:fakeCrypto()});
    const {tabs, views} = fakeTabs(store);
    tabs.select('mercury', 'agency/member');
    const view = views[0], wc = view.webContents;
    view.url = 'https://agents.mercuryinsurance.com/quote/driver';
    const top = {parent:null, url:view.url};
    assert.throws(() => tabs.quote('mercury', 'teach', {client:{name:''}}), /client/);
    let state = tabs.quote('mercury', 'teach', {client:ana});
    assert.equal(state.quote.mode, 'teach');
    assert.deepEqual(wc.sent.at(-1), ['pacifica:carrier-teach', {on:true}]);
    for (const step of watched) tabs.observe({sender:wc, senderFrame:top}, {type:'step', step});
    // A frame of the quote on the carrier's own site counts (portals draw boxes in iframes); another site can't add steps.
    tabs.observe({sender:wc, senderFrame:{parent:top, url:view.url}}, {type:'step', step:watched[0]});
    tabs.observe({sender:wc, senderFrame:{parent:null, url:'https://evil.test/'}}, {type:'step', step:watched[0]});
    tabs.observe({sender:wc, senderFrame:{parent:top, url:'https://evil.example.com/'}}, {type:'step', step:watched[0]});
    assert.equal(tabs.state().quote.steps, watched.length + 1);
    state = tabs.quote('mercury', 'stop');
    assert.match(state.notice, /Cove learned 7 of 13 steps/);
    assert.equal(state.quote.lessons, 1);

    state = tabs.quote('mercury', 'fill', {client:ben, auto:true});
    const [channel, plan] = wc.sent.at(-1);
    assert.equal(channel, 'pacifica:carrier-quote-fill');
    assert.equal(plan.fields.find(f => f.selector === '#firstName').value, 'Ben');
    assert.deepEqual(plan.advance, {selector:'#next', label:'Next'});
    tabs.observe({sender:wc, senderFrame:top}, {type:'filled', filled:7, advanced:false, unknown:[{selector:'#year', label:'Vehicle Year', kind:'text', options:[]}, {selector:'#pw', label:'Password', kind:'text'}]});
    assert.deepEqual(tabs.state().quote.unknown.map(u => u.selector), ['#year']);
    // OpenAI's answer is remembered, the page is filled again and, in a run the owner asked for, Cove moves on (2026-12-22).
    tabs.quote('mercury', 'learn', {mappings:[{selector:'#year', key:'vehicleYear', format:0}]});
    const refill = wc.sent.at(-1)[1];
    assert.equal(refill.fields.find(f => f.selector === '#year').value, '2021');
    assert.deepEqual([refill.run, refill.settled, refill.advance], [true, true, {selector:'#next', label:'Next'}]);
    // The next page loads: Cove keeps going on its own.
    view.url = 'https://agents.mercuryinsurance.com/quote/vehicle';
    const before = wc.sent.length;
    wc.emit('did-stop-loading');
    assert.equal(wc.sent.length, before + 1);
    // Premiums stop the run.
    tabs.observe({sender:wc, senderFrame:{parent:null, url:view.url}}, {type:'premiums', items:[{label:'total premium', amount:987}]});
    assert.match(tabs.state().quote.message, /\$987/);
    wc.emit('did-stop-loading');
    assert.equal(wc.sent.length, before + 1);
    // Cove's next set of limits starts over from the carrier's first page, not on the premium still showing.
    tabs.quote('mercury', 'fill', {client:ana, auto:true, fresh:true});
    assert.equal(view.url, 'https://www.mercuryfirst.com/');
    assert.deepEqual([tabs.state().quote.mode, tabs.state().quote.premiums.length], ['', 0]);
    tabs.quote('mercury', 'auto', {client:ana});
    assert.equal(tabs.state().quote.mode, '');
    wc.emit('did-stop-loading');
    assert.equal(tabs.state().quote.mode, 'fill');
    state = tabs.quote('mercury', 'forget-lessons');
    assert.equal(state.quote.lessons, 0);
  } finally { rmSync(dir, {recursive:true, force:true}); }
});

function portal(html) {
  const dom = new JSDOM(`<!doctype html><body>${html}</body>`, {runScripts:'outside-only', url:'https://agents.mercuryinsurance.com/quote'});
  const {window} = dom;
  const sent = [], handlers = {};
  window.CSS = {escape:value => String(value).replace(/["\\#.:\[\]]/g, '\\$&')};
  window.Element.prototype.getBoundingClientRect = () => ({width:100, height:20});
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', {get() { return this.textContent; }});
  window.require = () => ({ipcRenderer:{send:(channel, value) => sent.push([channel, value]), on:(channel, fn) => { handlers[channel] = fn; }}});
  window.eval(preloadSource);
  return {window, sent, emit:(channel, value) => handlers[channel]({}, value)};
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

test('in the portal page: only consented steps are sent and private boxes send no value', async () => {
  const {window, sent, emit} = portal(`<label for="fn">First Name</label><input id="fn">
    <label for="ssn">SSN</label><input id="ssn"><label for="cc">Card</label><input id="cc" autocomplete="cc-number">
    <select id="term" aria-label="Policy Term"><option value="">Choose</option><option value="6">6 Months</option></select>
    <button id="next">Next</button><button id="bind">Bind Policy</button>
    <p>Total premium: $1,234.00</p>`);
  const change = (id, value) => { const el = window.document.getElementById(id); el.value = value; el.dispatchEvent(new window.Event('change', {bubbles:true})); };
  change('fn', 'Ana');
  assert.equal(sent.filter(([c]) => c === 'pacifica:carrier-quote').length, 0, 'nothing before Teach Cove');
  emit('pacifica:carrier-teach', {on:true});
  change('fn', 'Ana'); change('ssn', '123-45-6789'); change('cc', '4111111111111111'); change('term', '6');
  window.document.getElementById('next').click(); window.document.getElementById('bind').click();
  const steps = JSON.parse(JSON.stringify(sent)).filter(([c, v]) => c === 'pacifica:carrier-quote' && v.type === 'step').map(([, v]) => v.step);
  assert.deepEqual(steps.map(s => [s.selector, s.value, s.sensitive]), [['#fn', 'Ana', false], ['#ssn', '', true], ['#cc', '', true], ['#term', '6 Months', false], ['#next', undefined, undefined]]);
  assert.equal(JSON.stringify(sent).includes('123-45-6789') || JSON.stringify(sent).includes('4111'), false);
  assert.deepEqual(JSON.parse(JSON.stringify(sent.find(([, v]) => v.type === 'premiums')[1].items)), [{label:'total premium', amount:1234}]);
});

test('in the portal page: Cove fills empty boxes only, picks options and never presses bind', async () => {
  const {window, sent, emit} = portal(`<label for="fn">First Name</label><input id="fn"><label for="ln">Last Name</label><input id="ln" value="Kept">
    <select id="bi" aria-label="Bodily Injury"><option value="">Choose</option><option value="a">25/50</option><option value="b">100/300</option></select>
    <label for="ssn">SSN</label><input id="ssn"><label for="yr">Vehicle Year</label><input id="yr">
    <button id="next">Next</button><button id="bind">Bind Policy</button>`);
  let nextClicks = 0, bindClicks = 0;
  window.document.getElementById('next').addEventListener('click', () => nextClicks++);
  window.document.getElementById('bind').addEventListener('click', () => bindClicks++);
  emit('pacifica:carrier-quote-fill', {fields:[{selector:'#fn', kind:'text', value:'Ben'}, {selector:'#ln', kind:'text', value:'Ortiz'},
    {selector:'#bi', kind:'select', value:'$100,000 / $300,000'}, {selector:'#ssn', kind:'text', value:'123-45-6789'}], advance:{selector:'#bind', label:'Bind Policy'}});
  await wait(1200);
  const doc = window.document;
  assert.deepEqual([doc.getElementById('fn').value, doc.getElementById('ln').value, doc.getElementById('bi').value, doc.getElementById('ssn').value], ['Ben', 'Kept', 'b', '']);
  const filled = JSON.parse(JSON.stringify(sent.find(([, v]) => v.type === 'filled')[1]));
  assert.equal(filled.filled, 2);
  assert.deepEqual(filled.unknown.map(u => u.label), ['Vehicle Year']);
  assert.equal(bindClicks, 0);
  // With every box known, a safe "Next" is pressed.
  doc.getElementById('yr').value = '2021';
  emit('pacifica:carrier-quote-fill', {fields:[], advance:{selector:'#next', label:'Next'}});
  await wait(1200);
  assert.deepEqual([nextClicks, bindClicks], [1, 0]);
});

test('in the portal page: Cove filling by itself tops up a started page and leaves its checkboxes alone', async () => {
  const html = `<label for="fn">First Name</label><input id="fn" value="Ana"><label for="zip">ZIP</label><input id="zip">
    <input type="checkbox" id="tow" aria-label="Towing"><button id="next">Next</button>`;
  const plan = {fields:[{selector:'#fn', kind:'text', value:'Ben'}, {selector:'#zip', kind:'text', value:'90401'}, {selector:'#tow', kind:'checkbox', value:'checked'}], advance:null, background:true};
  const started = portal(html);
  let nextClicks = 0;
  started.window.document.getElementById('next').addEventListener('click', () => nextClicks++);
  started.emit('pacifica:carrier-quote-fill', plan);
  await wait(800);
  const doc = started.window.document;
  assert.deepEqual([doc.getElementById('fn').value, doc.getElementById('zip').value, doc.getElementById('tow').checked, nextClicks], ['Ana', '90401', false, 0]);
  // A fresh page gets every box, the checkbox too.
  const fresh = portal(html.replace(' value="Ana"', ''));
  fresh.emit('pacifica:carrier-quote-fill', plan);
  await wait(800);
  const page2 = fresh.window.document;
  assert.deepEqual([page2.getElementById('fn').value, page2.getElementById('tow').checked], ['Ben', true]);
});

// Cove runs a carrier quote from a conversation (2026-12-18): driver details and the license number reach the portal.
test('driver details map and fill, and the license number goes only into a license box', () => {
  const driver = {...ana, dateOfBirth:'2004-11-30', street:'100 Test St', city:'Van Nuys', state:'CA', licenseNumber:'A1234567', licenseState:'CA',
    maritalStatus:'Single', gender:'Male', priorCarrier:'Progressive', priorBodilyInjury:'$30,000 / $60,000', yearsInsured:'3'};
  assert.ok(CLIENT_KEYS.includes('dateOfBirth') && CLIENT_KEYS.includes('licenseNumber'));
  assert.ok(QUOTE_FIELD_KEYS.includes('licenseNumber'));
  const unknown = [
    {selector:'#dob', page, label:'Date of Birth', kind:'date', options:[]},
    {selector:'#dl', page, label:'Driver License Number', kind:'text', options:[]},
    {selector:'#ssn', page, label:'SSN', kind:'text', options:[]},
    {selector:'#dlexp', page, label:'Driver License Expiration', kind:'date', options:[]},
  ];
  const steps = cleanMappings([{selector:'#dob', key:'dateOfBirth', format:1}, {selector:'#dl', key:'licenseNumber'}, {selector:'#ssn', key:'licenseNumber'},
    {selector:'#dlexp', key:'dateOfBirth'}, {selector:'#dl', key:'name'}], unknown);
  assert.deepEqual(steps.map(s => [s.selector, s.key]), [['#dob', 'dateOfBirth'], ['#dl', 'licenseNumber']]);
  const recipe = recipeFor([{id:'x', carrier:'mercury', at:'2026-12-18', steps, coverages:{}, premiums:[]}], 'mercury');
  const plan = fillPlan(recipe, page, driver);
  assert.deepEqual(plan.fields.map(f => [f.selector, f.value, f.key]), [['#dob', '11/30/2004', 'dateOfBirth'], ['#dl', 'A1234567', 'licenseNumber']]);
  // A license-shaped value is still never put in any other box.
  const sneaky = recipeFor([{id:'y', carrier:'mercury', at:'2026-12-18', steps:[{kind:'text', page, selector:'#notes', label:'Notes', source:'ai', key:'licenseNumber', format:0}], coverages:{}, premiums:[]}], 'mercury');
  assert.deepEqual(fillPlan(sneaky, page, driver).fields, []);
  // OpenAI may see the license box's label (labels only), never an SSN's.
  const request = cleanQuoteFieldRequest({carrier:'mercury', fields:unknown});
  assert.deepEqual(request.boxes.map(b => b.selector), ['#dob', '#dl', '#dlexp']);
});

test('in the portal page: the license number fills a license box only, and is never read while watching', async () => {
  const {window, sent, emit} = portal(`<label for="dl">Driver License Number</label><input id="dl"><label for="ssn">SSN</label><input id="ssn">
    <label for="pw">Password</label><input id="pw" type="text"><label for="dob">Date of Birth</label><input id="dob">`);
  emit('pacifica:carrier-quote-fill', {fields:[{selector:'#dl', kind:'text', value:'A1234567', key:'licenseNumber'},
    {selector:'#ssn', kind:'text', value:'A1234567', key:'licenseNumber'}, {selector:'#pw', kind:'text', value:'A1234567', key:'licenseNumber'},
    {selector:'#dob', kind:'text', value:'11/30/2004', key:'dateOfBirth'}], advance:null});
  await wait(1200);
  const doc = window.document;
  assert.deepEqual([doc.getElementById('dl').value, doc.getElementById('ssn').value, doc.getElementById('pw').value, doc.getElementById('dob').value], ['A1234567', '', '', '11/30/2004']);
  const filled = sent.find(([, v]) => v.type === 'filled')[1];
  assert.equal(filled.filled, 2);
  // Unknown boxes may include a license box (label only), never the SSN or password.
  const empty = portal(`<label for="dl">Driver License Number</label><input id="dl"><label for="ssn">SSN</label><input id="ssn">`);
  empty.emit('pacifica:carrier-quote-fill', {fields:[], advance:null});
  await wait(1200);
  assert.deepEqual(JSON.parse(JSON.stringify(empty.sent.find(([, v]) => v.type === 'filled')[1].unknown.map(u => u.label))), ['Driver License Number']);
});

test('no progression after a stale field, a duplicate selector, a relabelled button or a different deductible',async()=>{
  const {window,sent,emit}=portal('<input aria-label="First name" id="driver"><input class="dupe"><input class="dupe"><select id="col" aria-label="Collision"><option value="">Choose</option><option value="b">$500,000</option></select><button id="n">Next</button>');
  const doc=window.document;
  let clicks=0;
  doc.querySelector('#n').onclick=()=>clicks++;
  emit('pacifica:carrier-quote-fill',{fields:[
    {kind:'text',selector:'#driver',label:'Last name',value:'Example'},
    {kind:'text',selector:'.dupe',value:'Example'},
    {kind:'select',selector:'#col',key:'collision',value:'$500'},
  ],advance:{selector:'#n',label:'Next'}});
  for (let i=0;i<100 && !sent.some(([,v])=>v.type==='filled');i++) await wait(50);
  assert.equal(sent.find(([,v])=>v.type==='filled')[1].pending,3);
  assert.ok([...doc.querySelectorAll('input,select')].every(field=>!field.value));
  doc.querySelectorAll('input,select').forEach(el=>el.remove());
  emit('pacifica:carrier-quote-fill',{fields:[],advance:{selector:'#n',label:'Next'}});
  doc.querySelector('#n').textContent='Continue and submit';
  await wait(650);
  assert.equal(clicks,0);
  window.close();
});

test('a password prompt next to matching worksheet labels blocks all filling', async () => {
  const {window, emit, sent} = portal('<input type="password"><input id="fn" aria-label="First name"><button>Next</button>');
  emit('pacifica:carrier-quote-fill',{run:true,fields:[{selector:'#fn',label:'First name',kind:'text',key:'firstName',value:'Example'}]});
  await wait(700);
  assert.equal(window.document.querySelector('#fn').value,'');
  assert.ok(sent.some(([,v]) => v.signIn && !v.advanced));
});
