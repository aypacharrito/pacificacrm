// A quote run in a portal Cove has never seen (2026-12-22): it works out the boxes, fills them and moves on by itself,
// and stops for anything the owner must decide.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {createQuoteCoach, fillPlan, otherWordings, recipeFor} from '../desktop/quote-lessons.mjs';
import {carrierQuoteInstructions} from '../app/lib/cove-carrier-quote.ts';
import {carrierNamed, carrierPortals} from '../app/lib/carrier-portals.ts';

const source = readFileSync(new URL('../desktop/carrier-preload.cjs', import.meta.url), 'utf8');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitForProgress(check) {
  const deadline=Date.now()+10000;
  while (!check() && Date.now()<deadline) await wait(50);
}
const ana = {name:'Ana Ruiz', state:'CA', zip:'90012', maritalStatus:'Single', ownership:'Financed', vehicle:'2019 Toyota Camry'};
const page = 'portal.example.com/quote';

/** A portal page with the real preload and the real coach, joined the way carrier-tabs.mjs joins them. */
function portal(html, {answers = () => [], lessons = []} = {}) {
  const {window} = new JSDOM(`<!doctype html><body>${html}</body>`, {runScripts:'outside-only', url:'https://portal.example.com/quote'});
  window.CSS = {escape:value => String(value).replace(/["\\#.:[\]]/g, '\\$&')};
  window.Element.prototype.getBoundingClientRect = () => ({width:100, height:20});
  const handlers = {}, sent = [], store = {available:() => true, list:() => lessons, add:lesson => lessons.push(lesson), map:() => null};
  const wc = {};
  const coach = createQuoteCoach({store, send:(_target, channel, value) => { const copy = JSON.parse(JSON.stringify(value)); setTimeout(() => handlers[channel]?.({}, copy), 0); }});
  let asked = 0;
  window.require = () => ({ipcRenderer:{on:(channel, fn) => { handlers[channel] = fn; }, send:(channel, value) => {
    if (channel !== 'pacifica:carrier-quote') return;
    const payload = JSON.parse(JSON.stringify(value)); sent.push(payload);
    setTimeout(() => {
      if (payload.type === 'pressed') return coach.pressed('t', payload, page, wc);
      coach.observe('t', {...payload, unknown:(payload.unknown || []).map(u => ({...u, page}))});
      const unknown = coach.status('t', 'c').unknown;
      if (payload.type === 'filled' && unknown.length) { asked++; coach.learn('t', answers(unknown), wc, page); }
    }, 0);
  }}});
  window.eval(source);
  const presses = [];
  for (const button of window.document.querySelectorAll('button')) button.addEventListener('click', () => presses.push(button.id));
  return {doc:window.document, sent, presses, coach, lessons, asked:() => asked, run:() => coach.fill('t', 'c', ana, true, wc, page), message:() => coach.status('t', 'c').message};
}

test('a page Cove has never seen is worked out, filled and moved on from', async () => {
  const p = portal(`<label for="z">ZIP</label><input id="z" required><select id="st" aria-label="State"><option value="">Choose</option><option value="05">California</option><option value="29">Nevada</option></select>
    <select id="ms" aria-label="Marital Status"><option value="">Choose</option><option value="1">M - Married</option><option value="2">S - Single</option><option value="3">Not Single</option></select>
    <label for="mid">Middle Name</label><input id="mid"><button id="next">Next</button><button id="bind">Bind Policy</button>`,
  {answers:() => [{selector:'#z', key:'zip', format:0}, {selector:'#st', key:'state', format:0}, {selector:'#ms', key:'maritalStatus', format:0}]});
  p.run();
  await waitForProgress(()=>p.presses.length);
  assert.deepEqual([p.doc.getElementById('z').value, p.doc.getElementById('st').value, p.doc.getElementById('ms').value], ['90012', '05', '2']);
  assert.deepEqual(p.presses, ['next']); // the optional middle name doesn't hold it up, and Next is pressed once
  assert.equal(p.asked(), 1);
  assert.equal(JSON.stringify(p.lessons).includes('90012'), false);
});

test('an empty required box stops the run and is named', async () => {
  const p = portal('<label for="o">Occupation *</label><input id="o"><button id="next">Next</button>');
  p.run();
  await wait(1700);
  assert.deepEqual(p.presses, []);
  assert.match(p.message(), /still needs: Occupation/);
});

test('Cove never presses a button that agrees to something, and never bind', async () => {
  const p = portal('<div><p>By clicking Continue you certify that the applicant authorized this report.</p><button id="go">Continue</button></div>');
  p.run();
  await wait(1200);
  assert.deepEqual(p.presses, []);
  assert.match(p.message(), /agree to something/);
  const bind = portal('<button id="bind">Bind Policy</button><button id="pay">Continue to Payment</button>');
  bind.run();
  await wait(1200);
  assert.deepEqual(bind.presses, []);
  // A site-wide footer isn't an agreement on this page.
  const footer = portal(`<main><form><button id="next">Next</button></form><p>${'Rates and rules. '.repeat(120)}</p></main><footer>By continuing to use this site you agree to its terms.</footer>`);
  footer.run();
  await wait(1200);
  assert.deepEqual(footer.presses, ['next']);
});

test('New quote is pressed from a home page only, and once', async () => {
  const p = portal('<label for="s">Search policies</label><input id="s"><a id="help">Help</a><button id="new">New Quote</button>');
  p.run();
  await waitForProgress(()=>p.presses.length);
  assert.deepEqual(p.presses, ['new']);
  p.coach.pressed('t', {outcome:'moved'}, page, {});
  await wait(1700);
  assert.deepEqual(p.presses, ['new']);
  // Next beats a "New Quote" in the top menu.
  const quote = portal('<button id="new">New Quote</button><button id="next">Next</button>');
  quote.run();
  await wait(1200);
  assert.deepEqual(quote.presses, ['next']);
});

test('one-page portals: Cove goes on when the next step is drawn in place, and names what was refused', async () => {
  const p = portal('<h2>Driver</h2><button id="next">Next</button>');
  p.doc.getElementById('next').addEventListener('click', () => {
    if (p.presses.length > 1) return;
    p.doc.querySelector('h2').textContent = 'Vehicle';
  });
  p.run();
  await waitForProgress(()=>p.presses.length===2);
  assert.deepEqual(p.presses, ['next', 'next']);
  const refused = portal('<label for="y">Year licensed</label><input id="y" value="x"><button id="next">Next</button>');
  refused.doc.getElementById('next').addEventListener('click', () => refused.doc.getElementById('y').setAttribute('aria-invalid', 'true'));
  refused.run();
  await waitForProgress(()=>refused.message().includes('Check:'));
  assert.deepEqual(refused.presses, ['next']);
  assert.match(refused.message(), /didn’t accept this page\. Check: Year licensed/);
});

test('answers carry the portal’s other wordings; text boxes keep the exact value', () => {
  assert.deepEqual(otherWordings('state', 'ca'), ['California']);
  const recipe = recipeFor([{carrier:'c', at:'1', steps:[{kind:'select', page, selector:'#a', label:'State', source:'ai', key:'state', format:0}, {kind:'text', page, selector:'#b', label:'State', source:'ai', key:'state', format:0}]}], 'c');
  const [select, text] = fillPlan(recipe, page, ana).fields;
  assert.deepEqual([select.also, text.also], [['California'], undefined]);
});

test('Cove knows Alta quotes Farmers and Bristol West together', () => {
  const text = carrierQuoteInstructions(carrierPortals);
  assert.match(text, /Farmers and Bristol West are both quoted in Alta/);
  assert.match(text, /National General opens directly/);
  assert.doesNotMatch(text,/First Connect|Hagerty|bristol-west/i);
  assert.equal(carrierNamed('run it in Alta')?.id, 'farmers');
  assert.doesNotMatch(carrierQuoteInstructions([{id:'mercury', name:'Mercury'}]), /Alta/);
});

test('a run never signs in or presses a button on a sign-in page', async () => {
  const p = portal('<input id="u" name="username"><input id="p" type="password"><button id="go">Continue</button>');
  p.run();
  await wait(1200);
  assert.deepEqual([p.presses, p.asked()], [[], 0]);
  assert.match(p.message(), /Sign in to the portal first/);
  assert.equal(p.coach.status('t', 'c').stopped, true);
});

test('duplicate Next buttons, unnamed required fields and a stopped run never click', async () => {
  const a = portal('<button id="a">Next</button><button id="b">Next</button>');
  const b = portal('<input required><button id="go">Continue</button>');
  const c = portal('<button id="go">Continue</button>');
  const d = portal('<button id="go">Continue</button>');
  for (const p of [a,b,c,d]) p.run();
  await wait(300);
  c.coach.stop('t',{});
  d.doc.getElementById('go').textContent='Bind';
  await wait(700);
  for(const p of [a,b,c,d]) assert.deepEqual(p.presses,[]);
});
