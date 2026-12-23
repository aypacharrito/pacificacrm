import assert from 'node:assert/strict';
import test from 'node:test';
import {EventEmitter} from 'node:events';
import {JSDOM} from 'jsdom';
import {checkNationalGeneral, labelled, sameProducer} from '../desktop/carrier-watch.mjs';
import {createCarrierTabs} from '../desktop/carrier-tabs.mjs';
import {cleanCarrierPolicy, clientFromPolicy, planCarrierSync} from '../app/lib/carrier-sync.ts';

// Everything here is made up: people, numbers and addresses.
const ME = 'Dana Maria Rivers', OTHER = 'Someone Else';
const row = values => '<tr>' + values.map(value => `<td>${value}</td>`).join('') + '</tr>';
const table = (heads, rows) => `<table>${row(heads)}${rows.map(row).join('')}</table>`;
const POLICIES = {
  7000000011: {name:'SAM SAMPLE', phone:'(555) 010-0001 | Cell', due:'$0.00', on:'', premium:'$900.10', left:'$0.00', extra:'<p>Please return to MVR Mis-Match error to review Driver History.</p>'},
  7000000022: {name:'PAT DE LA CRUZ', phone:'(555) 010-0002', due:'$120.50', on:'12/30/2026', premium:'$735.88', left:'$611.70', extra:''},
};
/** A stand-in portal: a shared agency code whose lists hold other agencies' customers and need "View All". */
function portal({signedOut = false, layout = {}} = {}) {
  const dom = new JSDOM('<body></body>', {url:'https://natgenagency.com/', runScripts:'outside-only'});
  const {document} = dom.window, searches = [], looked = [];
  const finder = '<div><h3>Find Customer</h3><input type="text"><select><option>View Quote</option><option>View Policy</option></select><a class="find">Search</a></div>';
  const show = html => { document.body.innerHTML = html + finder; document.querySelector('.find').onclick = () => {
    const number = document.querySelector('input[type=text]').value; looked.push(number);
    const p = POLICIES[number];
    if (!p) return;
    show(`<h1>File Room - Policy Summary ${number} - 00</h1>\n${p.extra}\n<pre>Name: ${p.name}\nAddress: 1 EXAMPLE ST\nVAN NUYS, CA 91401\nPreferred Phone: ${p.phone}\nEmail: person@example.com\nPaperless: Yes\nStatus: Active\nStatus Detail: None\n</pre>\n
      <select><option>11/16/2026 - 05/16/2027 00</option></select>` +
      table(['NEXT AMOUNT DUE', 'AMOUNT DUE ON', 'TOTAL PREMIUM', 'REMAINING BALANCE'], [[p.due, p.on, p.premium, p.left]]) +
      table(['DRIVER', 'FIRST NAME', 'LAST NAME', 'DOB', 'RELATIONSHIP'], [['1', 'A', 'B', '1/2/1980', 'Named Insured']]) +
      table(['UNIT', 'VEHICLE', 'VIN'], [['1', '2011 Example Car', 'TESTVIN0000000001']]));
  }; };
  const home = () => {
    if (signedOut) { document.body.innerHTML = '<input type="password">'; document.querySelector('input').getClientRects = () => [1]; return; }
    show('<a class="report">Policy Transaction Report</a><a class="quotes">Recent Quotes (Last 30 Days)</a><div class="list"></div>');
    document.querySelector('.quotes').onclick = () => { document.querySelector('.list').innerHTML = table(['QUOTE', 'QUOTE DATE', 'NAMED INSURED', 'PRODUCT', 'EFF. DATE', 'STATUS', 'PRODUCER'],
      [['8000000001', '12/20/2026', 'OTHER CUSTOMER', 'PPA', '12/21/2026', 'Open', OTHER], ['8000000002', '12/21/2026', 'QUINN QUOTE', 'PPA', '12/22/2026', 'Open', ME]]); };
    document.querySelector('.report').onclick = () => {
      show('<select class="kind"><option>Choose</option><option>New Business</option></select>');
      document.querySelector('.kind').onchange = () => {
        show('<select><option>New Business</option></select><form><input class="a" value="12/01/2026"><input class="b" value="12/23/2026"><a class="go">Search</a><div class="list"></div></form>');
        document.querySelector('.go').onclick = () => {
          const from = document.querySelector('.a').value, to = document.querySelector('.b').value;
          searches.push([from, to]);
          const list = document.querySelector('.list'), first = searches.length === 1;
          const heads = layout.heads || ['POLICY', 'NAMED INSURED', 'PRODUCT', 'EFFECTIVE', 'PREMIUM + FEES', 'PRODUCER'];
          if (!first) { list.innerHTML = 'No records found.'; return; }
          const rows = [['7999999999 - 00', 'OTHER CUSTOMER', 'PPA', '11/01/2026', '$1.00', OTHER], ['7000000011 - 00', 'SAM SAMPLE', 'PPA', '11/16/2026', '$900.10', ME]];
          list.innerHTML = table(heads, rows) + '<span>Page 1 of 2</span><a class="all">View All</a>';
          list.querySelector('.all').onclick = () => { list.innerHTML = table(heads, [...rows, ['7000000022 - 00', 'PAT DE LA CRUZ', 'PPA', '11/30/2026', '$735.88', ME]]) + '<a>View Pages</a>'; };
        };
      };
    };
  };
  const answers = [];
  const run = async code => { const value = JSON.parse(JSON.stringify(dom.window.eval(code) ?? null)); answers.push(value); return value; };
  return {run, home:async () => home(), searches, looked, answers};
}
const check = (page, more) => checkNationalGeneral({run:page.run, home:page.home, agent:'Dana Rivers', months:3, today:Date.parse('2026-12-23T12:00:00Z'), wait:async () => {}, tries:12, ...more});

test('the producer is the same person with or without a middle name, and nobody else', () => {
  assert.equal(sameProducer('Dana Maria Rivers', 'Dana Rivers'), true);
  assert.equal(sameProducer('Dana Rivers', 'Dana Riverside'), false);
  assert.equal(sameProducer('Dana', 'Dana'), false);
  assert.equal(sameProducer('Dana Rivers', ''), false);
});

test('reads every page of the report, keeps only the agent’s own policies, and never lets another agency’s customer out', async () => {
  const page = portal(), result = await check(page);
  assert.deepEqual(result.policies.map(item => item.policyNumber), ['7000000011', '7000000022']);
  assert.deepEqual(result.quotes.map(item => item.quoteNumber), ['8000000002']);
  assert.equal(result.quotesRead, true);
  assert.deepEqual(result.missed, []);
  assert.deepEqual(page.looked, ['7000000011', '7000000022']);
  assert.doesNotMatch(JSON.stringify(page.answers), /OTHER CUSTOMER|7999999999|8000000001/);
  const [sam, pat] = result.policies;
  assert.deepEqual([sam.name, sam.phone, sam.email, sam.street, sam.city, sam.state, sam.zip], ['Sam Sample', '(555) 010-0001', 'person@example.com', '1 Example St', 'Van Nuys', 'CA', '91401']);
  assert.deepEqual([sam.effective, sam.expires, sam.termMonths, sam.premium, sam.nextDue, sam.dateOfBirth], ['2026-11-16', '2027-05-16', 6, 900.1, 0, '1980-01-02']);
  assert.equal(sam.notice, 'Driver History (MVR Mis-Match error)');
  assert.deepEqual([pat.nextDue, pat.nextDueDate, pat.balance, pat.notice], [120.5, '2026-12-30', 611.7, '']);
});

test('no search is longer than the carrier’s 60 days and the searches leave no gap', async () => {
  const page = portal(); await check(page, {months:6});
  const spans = page.searches.map(pair => pair.map(value => Date.parse(value)));
  assert.ok(spans.length >= 3);
  spans.forEach(([from, to], i) => { assert.ok((to - from) / 864e5 < 60); if (i) assert.ok(Math.round((spans[i - 1][0] - to) / 864e5) <= 1); });
});

test('a signed-out or redesigned portal stops with a plain reason instead of an empty book', async () => {
  await assert.rejects(check(portal({signedOut:true})), error => error.code === 'sign-in');
  await assert.rejects(check(portal({layout:{heads:['A', 'B', 'C', 'D', 'E', 'F']}})), error => error.code === 'changed');
  await assert.rejects(check(portal(), {agent:'Dana'}), error => error.code === 'agent');
});

test('labels end where the next one starts', () => {
  assert.equal(labelled('Name: A B Status: Active Status Detail: None', 'Status'), 'Active');
});

const policy = {carrier:'National General', policyNumber:'7000000011', product:'Auto insurance', name:'Sam Sample', status:'Active', street:'1 Example St', city:'Van Nuys', state:'CA', zip:'91401', phone:'(555) 010-0001', email:'person@example.com',
  effective:'2026-11-16', expires:'2027-05-16', termMonths:6, premium:900.1, balance:0, nextDue:0, nextDueDate:'', dateOfBirth:'1980-01-02', vehicle:'2011 Example Car', vin:'TESTVIN0000000001', notice:''};
const at = '2026-12-23T12:00:00.000Z';

test('linked clients update; new, matched and deleted ones are handled without surprises', () => {
  const linked = {id:1, name:'Sam', phone:'555-999-0000', policyNumber:'7000000011', clientStatus:'inactive'};
  const [{patch}] = planCarrierSync([linked], [policy], at).updates;
  assert.equal(patch.renewalDate, '2027-05-16'); assert.equal(patch.policyPremium, 900.1); assert.equal(patch.carrierPolicy.status, 'Active');
  assert.equal('phone' in patch, false, 'a typed phone number stays'); assert.equal('clientStatus' in patch, false, 'the owner’s status stays');
  assert.deepEqual(planCarrierSync([{...linked, deletedAt:at}], [policy], at), {updates:[], additions:[]});
  const contact = {id:2, name:'Sam S', phone:'+1 555 010 0001'};
  assert.equal(planCarrierSync([contact], [policy], at).additions[0].contact, contact);
  assert.equal(planCarrierSync([{...contact, policyNumber:'OTHER-1'}], [policy], at).additions[0].contact, undefined, 'a second policy never replaces the first');
  const {record} = clientFromPolicy({policy}, at, 9);
  assert.deepEqual([record.id, record.clientStatus, record.smsConsent, record.emailConsent, record.automationEnabled], [9, 'active', false, false, false]);
  assert.equal(cleanCarrierPolicy({status:'Active'}), undefined);
});

test('the check runs in its own hidden page with the carrier’s session and closes it', async () => {
  const views = [], page = portal(), partitions = [];
  class View { constructor(options) { this.options = options; views.push(this); const wc = new EventEmitter(), view = this;
    this.webContents = Object.assign(wc, {closed:false, isDestroyed:() => wc.closed, close() { wc.closed = true; }, setWindowOpenHandler(fn) { wc.open = fn; }, loadURL:async url => { view.url = url; await page.home(); },
      mainFrame:{url:'https://natgenagency.com/', framesInSubtree:[], executeJavaScript:page.run}}); } setBounds() {} }
  const tabs = createCarrierTabs({getWindow:() => null, WebContentsView:View, onState() {}, session:{fromPartition:name => { partitions.push(name); return {}; }}});
  const place = {url:'https://natgenagency.com/', name:'National General'};
  await assert.rejects(tabs.watch('mercury', 'a/b', undefined, {}), /can’t check this carrier/);
  await assert.rejects(tabs.watch('national-general', 'a/b', {url:'https://evil.example.test/', name:'x', configured:true}, {}), /can’t check this carrier/);
  const answer = tabs.watch('national-general', 'a/b', place, {agent:'Dana'});
  await assert.rejects(tabs.watch('national-general', 'a/b', place, {agent:'Dana'}), /already running/);
  assert.deepEqual((({ok, code}) => ({ok, code}))(await answer), {ok:false, code:'agent'});
  assert.equal(views.length, 1); assert.equal(views[0].webContents.closed, true); assert.equal(views[0].webContents.open().action, 'deny');
  assert.equal(views[0].options.webPreferences.preload, undefined); assert.match(partitions[0], /^persist:pacifica-carrier-/);
  let blocked = false; views[0].webContents.emit('will-navigate', {preventDefault() { blocked = true; }}, 'https://evil.example.test/'); assert.equal(blocked, true);
});
