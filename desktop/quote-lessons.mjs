import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

// "Teach Cove" for carrier portals (2026-12-05).
// While the owner turns on Teach Cove in a carrier tab, the portal's preload reports the
// fields he fills, the buttons he presses to move on and the premiums the portal shows.
// Nothing here keeps the client's typed values: each value is matched to a field of the
// Quoter worksheet the owner opened ("this box got the ZIP"), and only that mapping is
// saved. Dropdown choices that aren't personal (coverage limits, policy term) are kept as
// learned defaults. Passwords, SSNs, bank/card numbers, driver's license numbers and any
// long digit string are dropped in the portal page and again here.

// Same pattern as carrier-preload.cjs (a sandboxed preload can't import this file); a test keeps them equal.
export const SENSITIVE_LABEL = /pass(?:word|code|phrase)?|pwd|\bpin\b|ssn|social\s*sec|tax\s*id|\btin\b|\bein\b|bank|routing|\baba\b|account\s*(?:number|no|#)|acct|iban|card|\bcc\b|cvv|cvc|\bcsc\b|security\s*code|expir|\bexp\b|driver'?s?\s*lic|licen[cs]e\s*(?:number|no|#)|\bdln?\b|one[\s-]*time|\botp\b|verification\s*code|secret|answer/i;
// Personal details a dropdown might hold. These are filled only from the client's own data, never as a learned default.
export const PERSONAL_LABEL = /birth|\bdob\b|\bage\b|gender|\bsex\b|marital|married|occupation|education|employ|credit|income|military|veteran|relationship|name|address|street|city|phone|email|e-mail/i;
export const SAFE_ADVANCE = /^\s*(?:next|continue|save\s*(?:and|&)\s*continue|save\s*(?:and|&)\s*next|get\s*(?:a\s*|my\s*)?(?:quote|rates?|price)|rate|re-?rate|calculate|view\s*(?:quote|rates?)|proceed|(?:start|begin)\s*(?:a\s*)?(?:new\s*)?quote|new\s*quote|quote\s*now)\b/i;
export const COMMIT = /bind|purchase|buy|\bpay|issue|submit\s*(?:the\s*)?app|application|e-?sign|\bsign\b|signature|finali[sz]e|accept|agree|checkout|order|delete|cancel|remove|log\s*out|sign\s*out|email|send|print/i;
export const MAX_RUN_PAGES = 25;
const LIMIT = 400;

const text = (value, max = 120) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const digits = value => String(value || '').replace(/\D/g, '');

export function safeAdvance(label) {
  const value = text(label, 80);
  return Boolean(value) && SAFE_ADVANCE.test(value) && !COMMIT.test(value);
}

// A driver's license box (2026-12-18): Mercury and others need the number to quote. Cove fills it only from the
// quote's own licenseNumber, only into a box whose label is about the license and nothing else private, and it is
// never recorded while watching (the preload blanks its value). Passwords, SSNs, card and bank boxes stay off-limits.
const LICENSE_LABEL = /driver'?s?\s*lic(?:en[cs]e)?(?:\s*(?:number|no\.?|#))?|licen[cs]e\s*(?:number|no\.?|#)|\bdln?\b/i;
export function licenseField(field) {
  if (!field || typeof field !== 'object') return false;
  if (/password/i.test(field.type || '') || /^cc-|one-time-code|new-password|current-password/i.test(field.autocomplete || '')) return false;
  const words = [field.label, field.name, field.autocomplete].filter(Boolean).join(' ');
  return LICENSE_LABEL.test(words) && !SENSITIVE_LABEL.test(words.replace(new RegExp(LICENSE_LABEL.source, 'gi'), ' '));
}

export function sensitiveField(field) {
  if (!field || typeof field !== 'object') return true;
  if (/password/i.test(field.type || '') || /^cc-|one-time-code|new-password|current-password/i.test(field.autocomplete || '')) return true;
  return SENSITIVE_LABEL.test([field.label, field.name, field.autocomplete].filter(Boolean).join(' '));
}

export function sensitiveValue(value, fields = {}) {
  const raw = String(value ?? '').trim();
  if (!raw) return false;
  if (/^\d{3}[\s-]?\d{2}[\s-]?\d{4}$/.test(raw)) return true; // SSN shape
  if (/^[A-Z]\d{7}$/i.test(raw)) return true; // California driver's license shape
  const compact = raw.replace(/[\s().-]/g, '');
  // Card, bank account, routing, policy and license numbers: any long run of digits that isn't the client's phone.
  if (/^\+?\d{7,}$/.test(compact)) {
    const phone = digits(fields.phone).slice(-10);
    return !(phone.length === 10 && compact.replace(/^\+?1?/, '').endsWith(phone) && digits(compact).length <= 11);
  }
  return false;
}

// Every worksheet value in the shapes portals usually ask for. The order matters: the first match wins.
export function clientValues(fields = {}) {
  const out = {};
  const add = (key, ...values) => { const list = values.map(v => text(v, 180)).filter(Boolean); if (list.length) out[key] = list; };
  const name = text(fields.name, 180);
  const parts = name.split(' ').filter(Boolean);
  add('firstName', parts[0] || '');
  add('lastName', parts.length > 1 ? parts.at(-1) : '');
  add('name', name);
  const phone = digits(fields.phone).slice(-10);
  if (phone.length === 10) add('phone', `(${phone.slice(0,3)}) ${phone.slice(3,6)}-${phone.slice(6)}`, `${phone.slice(0,3)}-${phone.slice(3,6)}-${phone.slice(6)}`, phone);
  add('email', fields.email);
  add('zip', fields.zip, text(fields.zip).slice(0, 5));
  if (/^\d{4}-\d{2}-\d{2}$/.test(fields.effectiveDate || '')) {
    const [y, m, d] = fields.effectiveDate.split('-');
    add('effectiveDate', fields.effectiveDate, `${m}/${d}/${y}`);
  }
  const vehicle = text(fields.vehicle, 180).split(' ').filter(Boolean);
  if (/^(?:19|20)\d{2}$/.test(vehicle[0] || '')) {
    add('vehicleYear', vehicle[0]);
    add('vehicleMake', vehicle[1] || '');
    add('vehicleModel', vehicle.slice(2).join(' '));
  }
  add('vehicle', fields.vehicle);
  add('vin', fields.vin);
  add('annualMiles', fields.annualMiles);
  // Driver and current insurance (2026-12-18). Dates: 0 = YYYY-MM-DD, 1 = MM/DD/YYYY.
  for (const key of ['dateOfBirth', 'priorExpiration']) if (/^\d{4}-\d{2}-\d{2}$/.test(fields[key] || '')) {
    const [y, m, d] = fields[key].split('-');
    add(key, fields[key], `${m}/${d}/${y}`);
  }
  add('street', fields.street);
  add('city', fields.city);
  add('state', fields.state);
  add('licenseNumber', fields.licenseNumber);
  add('licenseState', fields.licenseState);
  for (const key of ['maritalStatus', 'gender', 'ownership', 'vehicleUse', 'priorCarrier', 'yearsLicensed', 'yearsInsured']) add(key, fields[key]);
  if (fields.priorBodilyInjury) add('priorBodilyInjury', fields.priorBodilyInjury);
  for (const key of COVERAGES) if (fields[key] && fields[key] !== 'Not requested') add(key, fields[key]);
  return out;
}
export const COVERAGES = ['bodilyInjury', 'propertyDamage', 'comprehensive', 'collision', 'uninsuredInjury', 'medicalPayments', 'towing'];
export const DRIVER_KEYS = ['dateOfBirth','street','city','state','licenseNumber','licenseState','maritalStatus','gender','ownership','vehicleUse',
  'priorCarrier','priorBodilyInjury','priorExpiration','yearsLicensed','yearsInsured'];
export const CLIENT_KEYS = ['firstName','lastName','name','phone','email','zip','effectiveDate','vehicleYear','vehicleMake','vehicleModel','vehicle','vin','annualMiles',...COVERAGES,...DRIVER_KEYS];

// "$100,000 / $300,000", "100/300" and "100K/300K" are the same limits.
export function choiceNumbers(value) {
  return [...String(value || '').matchAll(/(\d[\d,]*)(?:\.\d+)?\s*(k)?/gi)].map(([, n, k]) => {
    const number = Number(n.replace(/,/g, ''));
    return k ? number * 1000 : number;
  }).filter(Number.isFinite);
}
export function sameChoice(a, b) {
  const x = choiceNumbers(a), y = choiceNumbers(b);
  if (!x.length || x.length !== y.length) return false;
  const scale = v => v > 0 && v < 1000 ? v * 1000 : v;
  return x.every((v, i) => v === y[i] || scale(v) === scale(y[i]));
}

const normal = value => text(value, 180).toLowerCase();
export function matchClientValue(value, fields = {}, kind = 'text') {
  const typed = normal(value);
  if (!typed) return null;
  const values = clientValues(fields);
  for (const key of CLIENT_KEYS) {
    const list = values[key];
    if (!list) continue;
    if (COVERAGES.includes(key) || key === 'priorBodilyInjury') {
      if (kind !== 'text' && sameChoice(list[0], typed)) return {key, format:0};
      continue;
    }
    let format = list.findIndex(item => normal(item) === typed);
    if (format < 0 && key === 'phone' && digits(typed).length === 10 && digits(list[0]) === digits(typed)) format = 0;
    if (format >= 0) return {key, format};
  }
  return null;
}
// Other ways portals word the same answer in a dropdown or radio ("CA" / "California", "Financed" / "Loan").
const STATES = 'AL Alabama,AK Alaska,AZ Arizona,AR Arkansas,CA California,CO Colorado,CT Connecticut,DE Delaware,FL Florida,GA Georgia,HI Hawaii,ID Idaho,IL Illinois,IN Indiana,IA Iowa,KS Kansas,KY Kentucky,LA Louisiana,ME Maine,MD Maryland,MA Massachusetts,MI Michigan,MN Minnesota,MS Mississippi,MO Missouri,MT Montana,NE Nebraska,NV Nevada,NH New Hampshire,NJ New Jersey,NM New Mexico,NY New York,NC North Carolina,ND North Dakota,OH Ohio,OK Oklahoma,OR Oregon,PA Pennsylvania,RI Rhode Island,SC South Carolina,SD South Dakota,TN Tennessee,TX Texas,UT Utah,VT Vermont,VA Virginia,WA Washington,WV West Virginia,WI Wisconsin,WY Wyoming,DC District of Columbia';
const STATE_NAMES = Object.fromEntries(STATES.split(',').map(item => [item.slice(0, 2), item.slice(3)]));
const WORDINGS = {
  maritalStatus:{single:['S', 'Never Married'], married:['M']},
  gender:{male:['M'], female:['F']},
  ownership:{owned:['Own', 'Owned Outright', 'Paid Off'], financed:['Finance', 'Loan', 'Lien'], leased:['Lease']},
  vehicleUse:{'pleasure / commute':['Commute', 'Commuting', 'Work/School', 'To/From Work', 'Pleasure'], business:['Business Use'], artisan:['Artisan Use']},
};
export function otherWordings(key, value) {
  if (key === 'state' || key === 'licenseState') return STATE_NAMES[text(value).toUpperCase()] ? [STATE_NAMES[text(value).toUpperCase()]] : [];
  return WORDINGS[key]?.[text(value).toLowerCase()] || [];
}
export function clientValue(key, format, fields) {
  const list = clientValues(fields)[key];
  return list ? (list[format] ?? list[0]) : '';
}

const KINDS = new Set(['text', 'select', 'radio', 'checkbox', 'date', 'pick']);
function cleanStep(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const page = text(raw.page, 200), selector = text(raw.selector, 200), label = text(raw.label, 120);
  if (!page || !selector) return null;
  if (raw.kind === 'click') return {kind:'click', page, selector, label};
  if (!KINDS.has(raw.kind)) return null;
  return {kind:raw.kind, page, selector, label, name:text(raw.name, 80), type:text(raw.type, 20), autocomplete:text(raw.autocomplete, 40),
    value:typeof raw.value === 'string' ? raw.value.slice(0, 180) : '', checked:Boolean(raw.checked), sensitive:Boolean(raw.sensitive)};
}

// Turns what the preload saw into what Cove keeps. Raw typed values never leave this function.
export function lessonFromSteps({carrier, steps, client, premiums = [], pages = [], at = new Date().toISOString(), source = 'watched'}) {
  const fields = client || {};
  const learned = [];
  const lastFor = new Map();
  for (const raw of Array.isArray(steps) ? steps.slice(-LIMIT) : []) {
    const step = cleanStep(raw);
    if (!step) continue;
    if (step.kind === 'click') {
      if (safeAdvance(step.label)) learned.push({kind:'click', page:step.page, selector:step.selector, label:step.label});
      continue;
    }
    let item;
    if (step.sensitive || sensitiveField(step) || sensitiveValue(step.value, fields)) item = {source:'skip'};
    else if (step.kind === 'checkbox') item = PERSONAL_LABEL.test(step.label) ? {source:'ask'} : {source:'choice', value:step.checked ? 'checked' : 'unchecked'};
    else {
      const match = matchClientValue(step.value, fields, step.kind);
      if (match) item = {source:'client', ...match};
      else if ((step.kind === 'select' || step.kind === 'radio' || step.kind === 'pick') && step.value && !PERSONAL_LABEL.test(step.label)) item = {source:'choice', value:text(step.value, 80)};
      else item = {source:'ask'};
    }
    // The last change to a box is the answer; radios in a group share one entry.
    const id = step.page + '\u0000' + (step.kind === 'radio' && step.name ? 'radio:' + step.name : step.selector);
    const entry = {kind:step.kind, page:step.page, selector:step.selector, label:step.label, ...item};
    if (lastFor.has(id)) learned[lastFor.get(id)] = entry;
    else { lastFor.set(id, learned.length); learned.push(entry); }
  }
  const coverages = {};
  for (const key of COVERAGES) if (typeof fields[key] === 'string' && fields[key]) coverages[key] = fields[key].slice(0, 40);
  // The order of pages (and websites: eAgent → Apex → Alta) this quote went through. Page keys have no ids or queries.
  const flow = [];
  for (const item of Array.isArray(pages) ? pages : []) {
    const page = text(item?.page, 200);
    if (page && flow.at(-1)?.page !== page) flow.push({page, hop:text(item?.hop, 40)});
    if (flow.length >= 60) break;
  }
  return {id:randomUUID(), carrier:text(carrier, 40), at, source, steps:learned, coverages, premiums:cleanPremiums(premiums), flow};
}

const PREMIUM_LABEL = /^(?:total|full term|policy|6[- ]?month|six[- ]?month|12[- ]?month|annual|monthly|down payment|pay in full|estimated|term)?\s*(?:premium|total|payment|price|down payment|installment)?/i;
export function cleanPremiums(items) {
  const out = [];
  for (const item of Array.isArray(items) ? items : []) {
    const amount = Number(item?.amount);
    const label = text(item?.label, 40).toLowerCase();
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100000 || !label || !PREMIUM_LABEL.test(label)) continue;
    if (/[^a-z0-9 \-]/.test(label)) continue; // only plain words reach the store
    if (!out.some(p => p.label === label && p.amount === amount)) out.push({label, amount:Math.round(amount * 100) / 100});
    if (out.length >= 12) break;
  }
  return out;
}

// All lessons for one carrier become one recipe: for each page and box, the newest answer wins,
// except that a client field beats a guess and a dropdown default is the one picked most often.
export function recipeFor(lessons, carrier, map = null) {
  const pages = {};
  const own = (Array.isArray(lessons) ? lessons : []).filter(l => l?.carrier === carrier).sort((a, b) => String(a.at).localeCompare(String(b.at)));
  for (const lesson of own) for (const step of lesson.steps || []) {
    const page = pages[step.page] ||= {fields:{}, advance:null};
    if (step.kind === 'click') { page.advance = {selector:step.selector, label:step.label}; continue; }
    const previous = page.fields[step.selector];
    const votes = {...(previous?.votes || {})};
    if (step.source === 'choice') votes[step.value] = (votes[step.value] || 0) + 1;
    let next = {...step, votes, seen:(previous?.seen || 0) + 1};
    if (previous?.source === 'client' && step.source !== 'client' && step.source !== 'skip') next = {...previous, votes, seen:next.seen};
    if (next.source === 'choice') next.value = Object.entries(votes).sort((a, b) => b[1] - a[1])[0][0];
    page.fields[step.selector] = next;
  }
  // Pages Cove mapped but was never taught on: known, so a fill run asks about their boxes (labels only) and moves on
  // through the same safe Next button the map saw, instead of stopping with "Cove hasn't seen this page".
  for (const mapped of Object.values(map?.carrier === carrier ? map.pages || {} : {})) {
    const page = pages[mapped.page] ||= {fields:{}, advance:null, mapped:true};
    if (!page.advance) {
      const advance = Object.values(mapped.actions || {}).find(a => a.kind === 'advance' && safeAdvance(a.label));
      if (advance) page.advance = {selector:advance.selector, label:advance.label};
    }
  }
  return {carrier, lessons:own.length, pages};
}

// What to put in each box of one page for one client. "ask" and "skip" boxes stay empty for the owner.
export function fillPlan(recipe, page, fields) {
  const learned = recipe?.pages?.[page];
  if (!learned) return {fields:[], advance:null, known:false};
  const out = [];
  for (const step of Object.values(learned.fields)) {
    let value = '';
    if (step.source === 'client' || step.source === 'ai') value = clientValue(step.key, step.format, fields);
    else if (step.source === 'choice') value = step.value;
    if (!value) continue;
    if (step.key === 'licenseNumber' ? !licenseField(step) : sensitiveValue(value, fields)) continue;
    out.push({selector:step.selector, label:step.label, kind:step.kind, value, guess:step.source === 'choice', ...(step.key ? {key:step.key} : {}),
      ...(step.kind !== 'text' && step.key && otherWordings(step.key, value).length ? {also:otherWordings(step.key, value)} : {})});
  }
  const advance = learned.advance && safeAdvance(learned.advance.label) ? learned.advance : null;
  return {fields:out, advance, known:true};
}

// OpenAI's answer for boxes Cove hadn't seen. Only worksheet keys and listed options are accepted.
export function cleanMappings(items, unknown) {
  const allowed = new Map((Array.isArray(unknown) ? unknown : []).map(u => [u.selector, u]));
  const out = [];
  for (const item of Array.isArray(items) ? items : []) {
    const field = allowed.get(item?.selector);
    if (!field) continue;
    // The license box takes only the license number; every other private box takes nothing.
    if (licenseField(field) ? item.key !== 'licenseNumber' : sensitiveField(field) || item.key === 'licenseNumber') continue;
    if (CLIENT_KEYS.includes(item.key)) out.push({kind:field.kind, page:field.page, selector:field.selector, label:field.label, source:'ai', key:item.key, format:Number.isInteger(item.format) ? item.format : 0});
    else if (typeof item.choice === 'string' && field.kind !== 'text' && !PERSONAL_LABEL.test(field.label) &&
      (field.options || []).includes(item.choice)) out.push({kind:field.kind, page:field.page, selector:field.selector, label:field.label, source:'choice', value:item.choice});
  }
  return out;
}

// Lessons are encrypted as one blob with the operating system's key store, like saved sign-ins.
export function createLessonStore({file, crypto, max = 300}) {
  let data = null;
  const available = () => { try { return Boolean(crypto.available()); } catch { return false; } };
  function load() {
    if (data) return data;
    data = {lessons:[], maps:{}};
    try {
      const sealed = JSON.parse(fs.readFileSync(file, 'utf8'))?.sealed;
      if (typeof sealed === 'string' && available()) {
        const value = JSON.parse(crypto.decrypt(Buffer.from(sealed, 'base64')));
        if (Array.isArray(value?.lessons)) data = {lessons:value.lessons, maps:value.maps && typeof value.maps === 'object' ? value.maps : {}};
      }
    } catch { /* first run or unreadable: start empty */ }
    return data;
  }
  function write() {
    if (!available()) throw Error('This computer can’t encrypt Cove’s quote lessons.');
    fs.mkdirSync(path.dirname(file), {recursive:true});
    const sealed = Buffer.from(crypto.encrypt(JSON.stringify(data))).toString('base64');
    fs.writeFileSync(file + '.tmp', JSON.stringify({sealed}), {mode:0o600});
    fs.renameSync(file + '.tmp', file);
  }
  return {
    available,
    list:carrier => load().lessons.filter(l => !carrier || l.carrier === carrier),
    add(lesson) { load().lessons.push(lesson); data.lessons = data.lessons.slice(-max); write(); },
    // Cove's own lesson for the quote it is watching: saved again (same id) as the quote goes on.
    put(lesson) { load(); const at = data.lessons.findIndex(l => l.id === lesson.id); if (at >= 0) data.lessons[at] = lesson; else data.lessons.push(lesson); data.lessons = data.lessons.slice(-max); write(); },
    forget(carrier) { load(); data.lessons = data.lessons.filter(l => l.carrier !== carrier); delete data.maps[carrier]; write(); },
    // Cove's map of a carrier's quote (quote-map.mjs): pages, boxes, buttons and page outlines, no typed values.
    map:carrier => load().maps[carrier] || null,
    saveMap(carrier, map) { load().maps[carrier] = map; write(); },
  };
}

// Teaching and filling for the carrier tabs. carrier-tabs.mjs owns the windows; this owns the lessons.
// frames(id) lists the tab's other frames on the carrier's flow (iframes), so teaching and filling reach them too.
export function createQuoteCoach({store, send, onChange = () => {}, frames = () => []}) {
  const sessions = new Map(); // tab id -> {mode:'teach'|'fill', client, steps, premiums, pages, filled, unknown, message}
  const get = id => sessions.get(id) || null;
  function status(id, carrier) {
    const s = get(id);
    let lessons = 0;
    try { lessons = store.list(carrier).length; } catch { /* locked store */ }
    return {mode:s?.mode || '', auto:s?.mode === 'auto', steps:s?.steps?.length || 0, lessons, filled:s?.filled || 0,
      unknown:(s?.unknown || []).map(({selector, label, kind, options}) => ({selector, label, kind, options})),
      premiums:s?.premiums || [], stopped:Boolean(s?.stopped), message:s?.message || '', canTeach:store.available()};
  }
  function teach(id, carrier, client, wc) {
    if (!store.available()) throw Error('This computer can’t encrypt Cove’s quote lessons, so teaching is off.');
    if (!client?.name) throw Error('Open the client’s quote in the Quote tab first, then start teaching.');
    sessions.set(id, {mode:'teach', carrier, client:{...client}, steps:[], premiums:[], visited:[], message:'Cove is watching this quote. Passwords, SSNs, bank and card numbers are never recorded.'});
    send(wc, 'pacifica:carrier-teach', {on:true});
    for (const frame of frames(id)) send(frame, 'pacifica:carrier-teach', {on:true});
    onChange(id);
  }
  function stop(id, wc) {
    const s = get(id);
    if (!s) return '';
    send(wc, 'pacifica:carrier-teach', {on:false});
    for (const frame of frames(id)) send(frame, 'pacifica:carrier-teach', {on:false});
    sessions.delete(id);
    if (s.mode !== 'teach') { onChange(id); return 'Stopped.'; }
    const lesson = lessonFromSteps({carrier:s.carrier, steps:s.steps, client:s.client, premiums:s.premiums, pages:s.visited});
    s.client = null; s.steps = [];
    if (!lesson.steps.length) { onChange(id); return 'Nothing to learn yet: no boxes were filled.'; }
    store.add(lesson);
    const known = lesson.steps.filter(x => x.source === 'client' || x.source === 'choice').length;
    const sites = [...new Set(lesson.flow.map(p => p.hop).filter(Boolean))];
    onChange(id);
    return `Cove learned ${known} of ${lesson.steps.length} steps from this quote` + (sites.length > 1 ? ` across ${sites.join(' → ')}` : '') +
      (lesson.premiums.length ? ` and the premium ($${lesson.premiums[0].amount}).` : '.') + missedNote(s.carrier);
  }
  function observe(id, payload) {
    const s = get(id);
    if (!s || !payload || typeof payload !== 'object') return;
    if (payload.type === 'premiums') { const p = cleanPremiums(payload.items); if (p.length) { s.premiums = p; if (s.mode === 'fill') s.message = `${s.carrier} shows $${p[0].amount} (${p[0].label}). Review it in the portal.`; if (s.mode === 'auto') save(id); onChange(id); } return; }
    if ((s.mode === 'teach' || s.mode === 'auto') && payload.type === 'step') {
      // A second check here: a step that looks private loses its value before it is stored, even in memory.
      const step = cleanStep(payload.step);
      if (!step) return;
      if (step.kind !== 'click' && (step.sensitive || sensitiveField(step) || sensitiveValue(step.value, s.client))) { step.value = ''; step.sensitive = true; }
      if (s.steps.length < LIMIT) s.steps.push(step);
      onChange(id);
      return;
    }
    if (s.mode === 'auto' && payload.type === 'filled') {
      const filled = Math.max(0, Math.min(200, Number(payload.filled) || 0));
      s.filled += filled;
      // OpenAI is asked about new boxes only on pages Cove learned from a quote, never on search, billing or document pages.
      s.unknown = (Array.isArray(payload.unknown) ? payload.unknown : []).filter(u => s.lessonPages.has(text(u?.page, 200))).slice(0, 25).map(u => ({
        selector:text(u?.selector, 200), page:text(u?.page, 200), label:text(u?.label, 120), kind:KINDS.has(u?.kind) ? u.kind : 'text',
        options:Array.isArray(u?.options) ? u.options.slice(0, 30).map(o => text(o, 80)).filter(Boolean) : []})).filter(u => u.selector && u.label && (licenseField(u) || !sensitiveField(u)));
      if (filled) s.message = `Cove filled ${filled} box${filled === 1 ? '' : 'es'} here. Check them before you continue.`;
      onChange(id);
      return;
    }
    if (s.mode === 'fill' && payload.type === 'filled') {
      s.filled += Math.max(0, Math.min(200, Number(payload.filled) || 0));
      s.unknown = (Array.isArray(payload.unknown) ? payload.unknown : []).slice(0, 25).map(u => ({
        selector:text(u?.selector, 200), page:text(u?.page, 200), label:text(u?.label, 120), kind:KINDS.has(u?.kind) ? u.kind : 'text',
        options:Array.isArray(u?.options) ? u.options.slice(0, 30).map(o => text(o, 80)).filter(Boolean) : []})).filter(u => u.selector && u.label && (licenseField(u) || !sensitiveField(u)));
      const needed = (Array.isArray(payload.needed) ? payload.needed : []).slice(0, 8).map(label => text(label, 60)).filter(Boolean);
      // A settled page of a run: its open boxes were already asked about, so they aren't asked again.
      if (s.auto && payload.waiting === false) s.unknown = [];
      if (s.auto) s.stopped = !payload.advanced && payload.waiting === false;
      if (payload.advanced) { s.started ||= Boolean(payload.started); s.message = 'Filled this page and moved on…'; }
      else if (payload.signIn) s.message = 'Sign in to the portal first; Cove goes on from the next page.';
      else if (payload.agreement) s.message = 'This page asks you to agree to something before it continues. Read it and press the button yourself; Cove goes on from the next page.';
      else if (needed.length) s.message = `This page still needs: ${needed.join(', ')}. Fill ${needed.length === 1 ? 'it' : 'them'} and press Next; Cove goes on from the next page.`;
      else if (s.unknown.length) s.message = `Filled ${s.filled} boxes. ${s.unknown.length} box${s.unknown.length === 1 ? '' : 'es'} Cove hasn't learned yet.`;
      else s.message = `Filled ${s.filled} boxes. Check them, then continue in the portal.`;
      onChange(id);
    }
  }
  // After a run pressed Next without a new page loading: the portal either drew its next step in place ("moved",
  // common in one-page portals) or refused the page ("refused", with the labels of the boxes it wants).
  function pressed(id, payload, page, wc) {
    const s = get(id);
    if (s?.mode !== 'fill' || !s.auto || s.premiums.length) return;
    if (payload.outcome === 'moved') { fillPage(id, page, wc); return; }
    const needed = (Array.isArray(payload.needed) ? payload.needed : []).slice(0, 8).map(label => text(label, 60)).filter(Boolean);
    s.message = needed.length ? `The portal didn’t accept this page. Check: ${needed.join(', ')}. Then press Next; Cove goes on from the next page.`
      : 'The portal stayed on this page. Check it, then press Next; Cove goes on from the next page.';
    s.stopped = true;
    onChange(id);
  }
  // Boxes Cove's map has seen that no lesson fills yet: what "Teach Cove" missed.
  function missedNote(carrier) {
    let map = null;
    try { map = store.map?.(carrier) || null; } catch { map = null; }
    if (!map) return ' Run “Map a quote” once so Cove knows every page.';
    const recipe = recipeFor(store.list(carrier), carrier);
    let boxes = 0; const pages = new Set();
    for (const page of Object.values(map.pages || {})) for (const f of Object.values(page.fields || {})) {
      if (f.sensitive || !f.label || recipe.pages[page.page]?.fields?.[f.selector]) continue;
      boxes++; pages.add(page.page);
    }
    return boxes ? ` Cove’s map has ${boxes} more box${boxes === 1 ? '' : 'es'} on ${pages.size} page${pages.size === 1 ? '' : 's'}; it will ask about them when it fills.` : ' Every box on Cove’s map is covered.';
  }
  function fillPage(id, page, wc, settled = false) {
    const s = get(id);
    if (s?.mode === 'auto') {
      let map = null;
      try { map = store.map?.(s.carrier) || null; } catch { map = null; }
      let recipe;
      try { recipe = recipeFor(store.list(s.carrier), s.carrier, map); } catch { return; }
      const learned = recipe.pages[page];
      if (learned && !learned.mapped && Object.keys(learned.fields).length) s.lessonPages.add(page);
      const plan = fillPlan(recipe, page, s.client);
      // Background filling: empty boxes only, and never a button. The owner presses Next himself.
      if (plan.fields.length) send(wc, 'pacifica:carrier-quote-fill', {fields:plan.fields, advance:null, background:true});
      return;
    }
    if (!s || s.mode !== 'fill') return;
    if (++s.pages > MAX_RUN_PAGES) { s.message = 'Stopped after ' + MAX_RUN_PAGES + ' pages. Continue in the portal.'; s.auto = false; s.stopped = true; onChange(id); return; }
    s.stopped = false;
    let map = null;
    try { map = store.map?.(s.carrier) || null; } catch { map = null; }
    const plan = fillPlan(recipeFor(store.list(s.carrier), s.carrier, map), page, s.client);
    if (!plan.known) s.message = s.auto ? 'This page is new to Cove. Working out its boxes…' : s.filled ? 'Cove hasn’t seen this page yet. Fill it, or teach Cove on it.' : 'Cove hasn’t learned this page yet. Teach Cove on a quote first.';
    // run: a quote the owner asked for. The page may use its own Next button even where none was learned; "New quote"
    // may be pressed once, to get from the portal's home page into the quote.
    send(wc, 'pacifica:carrier-quote-fill', {fields:plan.fields, advance:s.auto ? plan.advance : null, ...(s.auto ? {run:true, start:!s.started, settled} : {})});
    onChange(id);
  }
  function fill(id, carrier, client, auto, wc, page) {
    if (!client?.name) throw Error('Open the client’s quote in the Quote tab first.');
    if (get(id)?.mode === 'teach') throw Error('Stop teaching before Cove fills a quote.');
    sessions.set(id, {mode:'fill', carrier, client:{...client}, auto:Boolean(auto), pages:0, filled:0, unknown:[], premiums:[], message:'Filling from what Cove learned…'});
    fillPage(id, page, wc);
  }
  // A new page (or frame) loaded. Teaching: every new page gets "teach on" again, because a page that loads
  // starts with Cove's recorder off (before 2026-12-10 that is why a taught quote stopped after its first page).
  // Filling: keep going only while the owner asked for "fill and continue".
  function navigated(id, page, wc, hop = '') {
    const s = get(id);
    if (s?.mode === 'auto') {
      send(wc, 'pacifica:carrier-teach', {on:true});
      if (s.visited.at(-1)?.page !== page) {
        if (s.visited.length < 120) s.visited.push({page, hop});
        s.message = '';
        save(id);
      }
      // did-stop-loading and in-page navigation can both report the same page: fill it once.
      const now = Date.now();
      if (now - (s.recent.get(page) || 0) < 3000) return;
      s.recent.set(page, now);
      fillPage(id, page, wc);
      onChange(id);
      return;
    }
    if (s?.mode === 'teach') {
      send(wc, 'pacifica:carrier-teach', {on:true});
      if (s.visited.at(-1)?.page !== page && s.visited.length < 120) s.visited.push({page, hop});
      return;
    }
    if (s?.mode === 'fill' && s.auto && !s.premiums.length) fillPage(id, page, wc);
  }
  function learn(id, mappings, wc, page) {
    const s = get(id);
    if (!s || (s.mode !== 'fill' && s.mode !== 'auto')) throw Error('Start a fill first.');
    const steps = cleanMappings(mappings, s.unknown);
    const running = s.mode === 'fill' && s.auto;
    if (!steps.length && !running) return 0;
    if (steps.length) store.add({id:randomUUID(), carrier:s.carrier, at:new Date().toISOString(), source:'ai', steps, coverages:{}, premiums:[]});
    s.unknown = s.unknown.filter(u => !steps.some(x => x.selector === u.selector));
    // Fill this page again with the new answers. In a run the page is settled now: boxes nobody could answer stay
    // empty, and Cove moves on unless the portal marks one of them required. Otherwise it never moves on here.
    s.pages--;
    fillPage(id, page, wc, running);
    return steps.length;
  }
  function forget(id, carrier) { sessions.delete(id); store.forget(carrier); onChange(id); }
  // Cove on its own (2026-12-13, no buttons): while a client's quote is open in the Quoter, Cove watches the carrier
  // tab and learns which box gets which detail, fills the boxes it already knows on each page (empty ones only,
  // never Next, bind, pay or submit) and keeps its lesson for this quote saved as the quote goes on.
  // Same privacy rules as Teach Cove: typed values never reach the store, private boxes are never recorded.
  function save(id) {
    const s = get(id);
    if (!s || s.mode !== 'auto' || !s.steps.length) return 0;
    const lesson = {...lessonFromSteps({carrier:s.carrier, steps:s.steps, client:s.client, premiums:s.premiums, pages:s.visited, source:'auto'}), id:s.lessonId};
    // Boxes it couldn't match to the client teach nothing; a lesson of only those isn't kept.
    if (!lesson.steps.some(x => x.source === 'client' || x.source === 'choice')) return 0;
    try { store.put(lesson); } catch { return 0; }
    return lesson.steps.length;
  }
  function end(id) { save(id); sessions.delete(id); }
  // client: the Quoter's open quote (null when none). target/page: the tab's page when it has loaded one.
  function auto(id, carrier, client, target = null, page = '', hop = '') {
    const s = get(id);
    if (s && s.mode !== 'auto') return; // a Teach Cove or Fill run from an older Pacifica page keeps going
    const name = text(client?.name, 180);
    if (s && s.carrier === carrier && name && text(s.client?.name, 180) === name) { s.client = {...client}; return; }
    if (s) { end(id); send(target, 'pacifica:carrier-teach', {on:false}); for (const frame of frames(id)) send(frame, 'pacifica:carrier-teach', {on:false}); }
    if (!name || !store.available()) { onChange(id); return; }
    sessions.set(id, {mode:'auto', carrier, client:{...client}, lessonId:randomUUID(), steps:[], premiums:[], visited:[], filled:0, unknown:[],
      lessonPages:new Set(), recent:new Map(), message:''});
    for (const frame of frames(id)) send(frame, 'pacifica:carrier-teach', {on:true});
    if (target && page) navigated(id, page, target, hop);
    onChange(id);
  }
  return {teach, stop, observe, pressed, fill, navigated, learn, forget, status, auto, save, end, mode:id => get(id)?.mode || '', clientFor:id => get(id)?.client || null};
}

// Mercury and the others get the same pages in the same order, so a path with ids in it is the same page.
export function pageKey(url) {
  try {
    const u = new URL(url);
    const clean = segment => /\d{4,}|^[a-f0-9-]{16,}$/i.test(segment) ? ':id' : segment.toLowerCase();
    const route = u.pathname.split('/').map(clean).join('/') || '/';
    const hash = u.hash.replace(/^#!?/, '').split('?')[0];
    return (u.hostname + route + (hash ? '#' + hash.split('/').map(clean).join('/') : '')).slice(0, 200);
  } catch { return ''; }
}
