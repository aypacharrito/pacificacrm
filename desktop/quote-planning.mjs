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
export const SAFE_ADVANCE = /^\s*(?:next|continue|save\s*(?:and|&)\s*continue|save\s*(?:and|&)\s*next|get\s*(?:a\s*|my\s*)?(?:quote|rates?|price)|rate|re-?rate|calculate|view\s*(?:quote|rates?)|proceed|(?:start|begin)\s*(?:a\s*)?(?:new\s*)?quote|new\s*quote|quote\s*now)\s*$/i;
export const COMMIT = /bind|purchase|buy|\bpay|issue|submit\s*(?:the\s*)?app|application|e-?sign|\bsign\b|signature|finali[sz]e|accept|agree|checkout|order|delete|cancel|remove|log\s*out|sign\s*out|email|send|print/i;
export const MAX_RUN_PAGES = 25;
export const LIMIT = 400;

export const text = (value, max = 120) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const digits = value => String(value || '').replace(/\D/g, '');

export function safeAdvance(label) {
  const value = text(label, 80);
  return typeof label === 'string' && label.length <= 80 && SAFE_ADVANCE.test(value) && !COMMIT.test(value);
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
  if (/^\d{1,4}$/.test(fields.commuteMiles || '')) add('commuteMiles', fields.commuteMiles);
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
export const CLIENT_KEYS = ['firstName','lastName','name','phone','email','zip','effectiveDate','vehicleYear','vehicleMake','vehicleModel','vehicle','vin','annualMiles','commuteMiles',...COVERAGES,...DRIVER_KEYS];

// "$100,000 / $300,000", "100/300" and "100K/300K" are the same limits.
export function choiceNumbers(value) {
  return [...String(value || '').matchAll(/(\d[\d,]*)(?:\.\d+)?\s*(k)?/gi)].map(([, n, k]) => {
    const number = Number(n.replace(/,/g, ''));
    return k ? number * 1000 : number;
  }).filter(Number.isFinite);
}
export function sameChoice(a, b, key = '') {
  const x = choiceNumbers(a), y = choiceNumbers(b);
  if (!x.length || x.length !== y.length) return false;
  // 100/300 is liability shorthand. A $500 deductible never means $500,000.
  const compact = (v, label) => v > 0 && v < 1000 && !String(label).includes('$') &&
    (x.length === 2 || key === 'propertyDamage') ? v * 1000 : v;
  return x.every((v, i) => v === y[i] || compact(v,a) === compact(y[i],b));
}

// Match the label before the value. Limits and deductibles often start out equal.
const coverageLabels = [
  ['comprehensive', /\b(?:comprehensive|comp|other than collision)\b/i],
  ['collision', /\b(?:collision|coll)\b/i],
  ['propertyDamage', /\b(?:property damage|pd)\b/i],
  ['medicalPayments', /\b(?:med(?:ical)?\s*pay(?:ment)?s?)\b/i],
  ['towing', /\b(?:towing|roadside)\b/i],
];
export function coverageKey(label) {
  const name = String(label ?? '').replace(/[_-]/g, ' ').replace(/\bother than collision\b/gi, 'comprehensive');
  const matches = coverageLabels.filter(([, pattern]) => pattern.test(name)).map(([key]) => key);
  const injury = /\b(?:bodily injury|bi|liability limits?)\b/i.test(name);
  if (/\b(?:uninsured|underinsured|um|uim|umbi|uimbi)\b/i.test(name)) matches.push('uninsuredInjury');
  else if (injury) matches.push(/\b(?:prior|previous|current)\b/i.test(name) ? 'priorBodilyInjury' : 'bodilyInjury');
  return matches.length > 1 ? 'ambiguous' : matches[0];
}
const normal = value => text(value, 180).toLowerCase();
export function matchClientValue(value, fields = {}, kind = 'text', label = '') {
  const typed = normal(value);
  if (!typed) return null;
  const values = clientValues(fields);
  const expected = coverageKey(label);
  const matches = [];
  for (const key of expected ? [expected] : CLIENT_KEYS) {
    const list = values[key];
    if (!list) continue;
    if (COVERAGES.includes(key) || key === 'priorBodilyInjury') {
      if (kind !== 'text' && (sameChoice(list[0], typed, key) || normal(list[0]) === typed)) matches.push({key, format:0});
      continue;
    }
    let format = list.findIndex(item => normal(item) === typed);
    if (format < 0 && key === 'phone' && digits(typed).length === 10 && digits(list[0]) === digits(typed)) format = 0;
    if (format >= 0) matches.push({key, format});
  }
  return matches.length === 1 ? matches[0] : null;
}
// Other ways portals word the same answer in a dropdown or radio ("CA" / "California", "Financed" / "Loan").
const STATES = 'AL Alabama,AK Alaska,AZ Arizona,AR Arkansas,CA California,CO Colorado,CT Connecticut,DE Delaware,FL Florida,GA Georgia,HI Hawaii,ID Idaho,IL Illinois,IN Indiana,IA Iowa,KS Kansas,KY Kentucky,LA Louisiana,ME Maine,MD Maryland,MA Massachusetts,MI Michigan,MN Minnesota,MS Mississippi,MO Missouri,MT Montana,NE Nebraska,NV Nevada,NH New Hampshire,NJ New Jersey,NM New Mexico,NY New York,NC North Carolina,ND North Dakota,OH Ohio,OK Oklahoma,OR Oregon,PA Pennsylvania,RI Rhode Island,SC South Carolina,SD South Dakota,TN Tennessee,TX Texas,UT Utah,VT Vermont,VA Virginia,WA Washington,WV West Virginia,WI Wisconsin,WY Wyoming,DC District of Columbia';
const STATE_NAMES = Object.fromEntries(STATES.split(',').map(item => [item.slice(0, 2), item.slice(3)]));
const WORDINGS = {
  maritalStatus:{single:['S', 'Never Married'], married:['M']},
  gender:{male:['M'], female:['F']},
  ownership:{owned:['Own', 'Owned Outright', 'Paid Off'], financed:['Finance', 'Loan', 'Lien'], leased:['Lease']},
  vehicleUse:{business:['Business Use'], artisan:['Artisan Use']},
};
export function otherWordings(key, value) {
  if (key === 'state' || key === 'licenseState') return STATE_NAMES[text(value).toUpperCase()] ? [STATE_NAMES[text(value).toUpperCase()]] : [];
  return WORDINGS[key]?.[text(value).toLowerCase()] || [];
}
export function clientValue(key, format, fields) {
  const list = clientValues(fields)[key];
  return list ? (list[format] ?? list[0]) : '';
}

export const KINDS = new Set(['text', 'select', 'radio', 'checkbox', 'date', 'pick']);
export function cleanStep(raw) {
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
      const match = matchClientValue(step.value, fields, step.kind, step.label);
      if (match) item = {source:'client', ...match};
      else if (['select','radio','pick'].includes(step.kind) && !coverageKey(step.label) &&
        /\b(?:policy )?term\b/i.test(step.label) && /^(?:6|12)\s*months?$/i.test(step.value)) item = {source:'choice', value:text(step.value, 80)};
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
  return {id:globalThis.crypto.randomUUID(), carrier:text(carrier, 40), at, source, steps:learned, coverages, premiums:cleanPremiums(premiums), flow};
}

const PREMIUM_LABEL = /^(?:(?:total|full term|policy|(?:6|six|12)[- ]?month|annual|monthly|estimated|term)\s+)?premium$/i;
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
  const pages = Object.create(null);
  const own = (Array.isArray(lessons) ? lessons : []).filter(l => l?.carrier === carrier).sort((a, b) => String(a.at).localeCompare(String(b.at)));
  for (const lesson of own) for (const step of lesson.steps || []) {
    const page = pages[step.page] ||= {fields:Object.create(null), advance:null};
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
    const expected = coverageKey(step.label);
    if (expected && expected !== step.key) continue;
    let value = '';
    if (step.source === 'client' || step.source === 'ai') value = clientValue(step.key, step.format, fields);
    else if (step.source === 'choice' && /\bterm\b/i.test(step.label) && /^(?:6|12)\s*months?$/i.test(step.value)) value = fields.term || step.value;
    if (!value) continue;
    if (step.key === 'licenseNumber' ? !licenseField(step) : sensitiveValue(value, fields)) continue;
    out.push({selector:step.selector, label:step.label, kind:step.kind, value, guess:step.source === 'choice', ...(step.key ? {key:step.key} : {}),
      ...(step.kind !== 'text' && step.key && otherWordings(step.key, value).length ? {also:otherWordings(step.key, value)} : {})});
  }
  const advance = learned.advance && safeAdvance(learned.advance.label) ? learned.advance : null;
  return {fields:out, advance, known:true};
}

// Local mappings for boxes Cove hasn't seen. Only worksheet keys and listed options are accepted.
export function cleanMappings(items, unknown) {
  const allowed = new Map((Array.isArray(unknown) ? unknown : []).map(u => [u.selector, u]));
  const out = [];
  for (const item of Array.isArray(items) ? items : []) {
    const field = allowed.get(item?.selector);
    if (!field) continue;
    // The license box takes only the license number; every other private box takes nothing.
    if (licenseField(field) ? item.key !== 'licenseNumber' : sensitiveField(field) || item.key === 'licenseNumber') continue;
    const expected = coverageKey(field.label);
    if (expected && expected !== item.key) continue;
    if (CLIENT_KEYS.includes(item.key)) out.push({kind:field.kind, page:field.page, selector:field.selector, label:field.label, source:'ai', key:item.key, format:Number.isInteger(item.format) ? item.format : 0});
    else if (typeof item.choice === 'string' && field.kind !== 'text' && !PERSONAL_LABEL.test(field.label) &&
      (field.options || []).includes(item.choice)) out.push({kind:field.kind, page:field.page, selector:field.selector, label:field.label, source:'choice', value:item.choice});
  }
  return out;
}
