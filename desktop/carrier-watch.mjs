// Carrier check (2026-12-23). Reads the policies and quotes an agent wrote at a carrier, so the Clients page can stay
// current without retyping. It uses the carrier sign-in already saved in Pacifica, in its own hidden page, so a quote
// open in the carrier's tab is never disturbed.
//
// National General agencies often share one agency code (First Connect does), and that code's reports list every
// agency's customers. Rows are matched to the agent by the report's Producer column INSIDE the page: another agency's
// customer never reaches Pacifica, a log or a file. It only presses the few buttons named in PRESS below, and it never
// pays, endorses, cancels, quotes or uploads anything.

export const WATCHED = ['national-general'];
const DAY = 86_400_000;
/** The report refuses more than 60 days at once. */
export const WINDOW_DAYS = 58;
const MAX_POLICIES = 40;

export const words = value => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().match(/[a-z]+/g) || [];
/** "Dana Rivers" is the producer "Dana Maria Rivers": every word of the shorter name, first and last alike. */
export function sameProducer(producer, agent) {
  const a = words(producer), b = words(agent);
  if (a.length < 2 || b.length < 2 || a[0] !== b[0] || a.at(-1) !== b.at(-1)) return false;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.every(word => long.includes(word));
}

// ---- Runs in the carrier's page ----
// Found by what the page says, not by element ids: labels and column names outlive a redesign better.
function pageTools(agent) {
  const clean = value => String(value || '').replace(/[ \s]+/g, ' ').trim();
  const text = el => clean(el.innerText ?? el.textContent);
  const label = el => clean(el.textContent || el.value || el.getAttribute('aria-label'));
  const PRESS = /^(?:search|view all|recent quotes.*|policy transaction report)$/i;
  const pressable = root => [...root.querySelectorAll('a,button,input[type=submit],input[type=button],[role=tab],li,span')]
    .filter(el => PRESS.test(label(el)) && !el.querySelector('a,button,input'));
  const press = (root, wanted) => {
    const el = pressable(root).find(item => wanted.test(label(item)));
    if (!el) return false;
    el.click();
    return true;
  };
  const marked = el => el.hasAttribute('data-pacifica-read');
  const mark = () => document.querySelectorAll('table,tr').forEach(el => el.setAttribute('data-pacifica-read', ''));
  const cells = row => [...row.cells].map(text);
  // The data table that has these column names itself (not a layout table around it).
  const table = (columns, fresh) => {
    for (const el of document.querySelectorAll('table')) {
      if (fresh && marked(el) && [...el.rows].every(marked)) continue;
      for (const row of el.rows) {
        const heads = cells(row).map(head => head.toLowerCase());
        if (!columns.every(column => heads.includes(column))) continue;
        const rows = [];
        for (let next = row.rowIndex + 1; next < el.rows.length; next++) {
          const values = cells(el.rows[next]);
          if (values.length === heads.length) rows.push(Object.fromEntries(heads.map((head, i) => [head, values[i]])));
        }
        return {el, rows};
      }
    }
    return null;
  };
  // This table's own page buttons: other lists on the same page have theirs.
  const pager = el => { for (let box = el, up = 0; box && up < 5; box = box.parentElement, up++) if (/page\s+\d+\s+of\s+\d+|view (?:all|pages)/i.test(box.textContent || '')) return box; return null; };
  const setValue = (el, value) => {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', {bubbles:true}));
    el.dispatchEvent(new Event('change', {bubbles:true}));
  };
  const choose = (el, wanted) => {
    const option = [...el.options].find(item => clean(item.textContent).toLowerCase() === wanted);
    if (!option) return false;
    if (el.value !== option.value) setValue(el, option.value);
    return true;
  };
  const names = value => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().match(/[a-z]+/g) || [];
  const mine = producer => {
    const a = names(producer), b = names(agent);
    if (a.length < 2 || b.length < 2 || a[0] !== b[0] || a[a.length - 1] !== b[b.length - 1]) return false;
    const short = a.length <= b.length ? a : b, long = short === a ? b : a;
    return short.every(word => long.includes(word));
  };
  const dates = () => [...document.querySelectorAll('input')].filter(el => /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(el.value));
  // The smallest box that holds the "Find Customer" heading, its text field and its list.
  const finder = () => {
    let best = null;
    for (const field of document.querySelectorAll('input')) {
      if (!/^(?:text|search|)$/i.test(field.getAttribute('type') || '')) continue;
      for (let box = field.parentElement, up = 0; box && up < 8; box = box.parentElement, up++) {
        const list = [...box.querySelectorAll('select')].find(el => [...el.options].some(o => /^view policy$/i.test(clean(o.textContent))));
        if (!list || !/find customer/i.test(box.textContent) || pressable(box).every(el => !/^search$/i.test(label(el)))) continue;
        if (!best || best.box.contains(box)) best = {box, field, list};
        break;
      }
    }
    return best;
  };
  return {
    ready() { return document.readyState !== 'loading' && Boolean(document.body); },
    hasFinder() { return Boolean(finder()); },
    signIn() { return [...document.querySelectorAll('input[type=password]')].some(el => el.getClientRects().length > 0); },
    openReport() { mark(); return press(document, /^policy transaction report$/i); },
    pickReport() {
      const list = [...document.querySelectorAll('select')].find(el => [...el.options].some(o => /^new business$/i.test(clean(o.textContent))));
      if (!list) return false;
      mark();
      return choose(list, 'new business');
    },
    reportDates() { return dates().length === 2; },
    runReport(from, to) {
      const [first, second] = dates();
      if (!second) return false;
      mark();
      setValue(first, from); setValue(second, to);
      let box = second.parentElement;
      while (box && !pressable(box).some(el => /^search$/i.test(label(el)))) box = box.parentElement;
      return box ? press(box, /^search$/i) : false;
    },
    // A finished report: its table, or the page saying there is nothing (or refusing the dates).
    report(columns, fresh) {
      const found = table(columns, fresh);
      if (!found) {
        const said = document.body.innerText || document.body.textContent;
        if (/no (?:records|results|data|policies|quotes)/i.test(said)) return {rows:0, all:true, none:true};
        const refused = /time span must not be[^.\n]*/i.exec(said);
        return refused ? {error:clean(refused[0])} : null;
      }
      const pages = /page\s+(\d+)\s+of\s+(\d+)/i.exec(pager(found.el)?.textContent || '');
      return {rows:found.rows.length, all:!pages || Number(pages[2]) <= 1};
    },
    showAll(columns) { const box = pager(table(columns, false)?.el); mark(); return box ? press(box, /^view all$/i) : false; },
    // Only this agent's rows leave the page.
    ownRows(columns) { return table(columns, false)?.rows.filter(row => mine(row.producer)) || null; },
    openQuotes() { mark(); return press(document, /^recent quotes/i); },
    find(policy) {
      const place = finder();
      if (!place || !choose(place.list, 'view policy')) return false;
      setValue(place.field, policy);
      return press(place.box, /^search$/i);
    },
    policy(number) {
      const said = document.body.innerText || document.body.textContent;
      if (!/policy summary/i.test(said) || !said.replace(/\D+/g, ' ').includes(number)) return null;
      const term = [...document.querySelectorAll('select')].map(el => clean(el.selectedOptions[0]?.textContent)).find(value => /\d{4}\s*-\s*\d{1,2}\/\d{1,2}\/\d{4}/.test(value)) || '';
      const billing = table(['total premium', 'remaining balance'], false)?.rows[0] || null;
      if (!billing) return null;
      return {text:said.slice(0, 20000), term, billing,
        drivers:(table(['first name', 'last name', 'dob'], false)?.rows || []).slice(0, 12).map(row => ({first:row['first name'], last:row['last name'], dob:row.dob, relationship:row.relationship || ''})),
        vehicles:(table(['vehicle', 'vin'], false)?.rows || []).slice(0, 12).map(row => ({vehicle:row.vehicle, vin:row.vin}))};
    },
  };
}
export const pageCall = (agent, name, ...args) => `(${pageTools})(${JSON.stringify(agent)}).${name}(${args.map(arg => JSON.stringify(arg)).join(',')})`;

// ---- Reading what came back ----
export function isoDate(value) {
  const match = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(value || ''));
  return match ? `${match[3]}-${match[1].padStart(2, '0')}-${match[2].padStart(2, '0')}` : '';
}
export function money(value) {
  const match = /-?\$?\s*([\d,]+(?:\.\d{1,2})?)/.exec(String(value || ''));
  return match ? Number(match[1].replace(/,/g, '')) : null;
}
const LABELS = ['Name', 'Address', 'Preferred Phone', 'Email', 'Paperless', 'RV Vehicles', 'Affinity', 'Agent', 'Renewal of Policy', 'Migrated Renewal',
  'Equity Date', 'Lapse in Coverage', 'Term', 'Customer Since', 'Status Detail', 'Status'];
/** The value beside a label, wherever the next label starts (the page mixes columns and line breaks). */
export function labelled(text, label) {
  const next = LABELS.map(item => item.replace(/ /g, '\\s+')).join('|');
  const match = new RegExp(`(?:^|[\\n\\t ])${label.replace(/ /g, '\\s+')}:\\s*([\\s\\S]*?)(?=[\\s]+(?:${next}):|\\n\\s*\\n\\s*\\n|Find Customer|$)`).exec(text);
  return match ? match[1].trim() : '';
}
const oneLine = value => String(value || '').replace(/\s+/g, ' ').trim();
const capital = value => /[a-z]/.test(value) ? value : value.toLowerCase().replace(/(^|[\s'-])([a-z])/g, (_, a, b) => a + b.toUpperCase());

export function readPolicy(raw, {number, product = ''} = {}) {
  const text = String(raw?.text || '');
  const status = oneLine(labelled(text, 'Status')).slice(0, 40);
  const term = /(\d{1,2}\/\d{1,2}\/\d{4})\s*-\s*(\d{1,2}\/\d{1,2}\/\d{4})/.exec(raw?.term || labelled(text, 'Term'));
  const name = oneLine(labelled(text, 'Name'));
  if (!name || !status || !term) return null;
  const address = labelled(text, 'Address').split(/[\n\t]+/).map(oneLine).filter(Boolean).join(' ');
  const place = /^(.*?)(?:,\s*|\s+)([A-Z]{2})\s+(\d{5})(?:-\d{4})?$/.exec(address);
  const lines = labelled(text, 'Address').split(/\n+/).map(oneLine).filter(Boolean);
  const city = lines.length > 1 ? /^(.*?),\s*[A-Z]{2}\s+\d{5}/.exec(lines.at(-1))?.[1] || '' : '';
  const street = city ? lines.slice(0, -1).join(' ') : place?.[1] || address;
  const phone = labelled(text, 'Preferred Phone').split('|')[0].replace(/\D/g, '').slice(-10);
  const email = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i.exec(labelled(text, 'Email'))?.[0] || '';
  const insured = (raw.drivers || []).find(driver => /named insured/i.test(driver.relationship)) || null;
  const due = money(raw.billing?.['next amount due']);
  const effective = isoDate(term[1]), expires = isoDate(term[2]);
  const notice = /please return to ([^.\n]*?) to review ([^.\n]*)/i.exec(text);
  return {carrier:'National General', policyNumber:number, product:product || 'Auto insurance', name:capital(name), status,
    street:capital(street), city:capital(city), state:place?.[2] || '', zip:place?.[3] || '',
    phone:phone.length === 10 ? `(${phone.slice(0, 3)}) ${phone.slice(3, 6)}-${phone.slice(6)}` : '', email,
    effective, expires, termMonths:Math.round((Date.parse(expires) - Date.parse(effective)) / DAY / 30.44) || 0,
    premium:money(raw.billing?.['total premium']) ?? 0, balance:money(raw.billing?.['remaining balance']) ?? 0,
    nextDue:due ?? 0, nextDueDate:due ? isoDate(raw.billing?.['amount due on']) : '', dateOfBirth:insured ? isoDate(insured.dob) : '',
    vehicle:(raw.vehicles || []).map(item => oneLine(item.vehicle)).filter(Boolean).join(', '), vin:raw.vehicles?.[0]?.vin || '',
    notice:notice ? oneLine(notice[2]) + ' (' + oneLine(notice[1]) + ')' : ''};
}
const PRODUCTS = {PPA:'Auto insurance', CV:'Commercial auto', MC:'Motorcycle'};
const number = value => /\d{7,}/.exec(String(value || ''))?.[0] || '';
const usDate = ms => { const d = new Date(ms); return [String(d.getUTCMonth() + 1).padStart(2, '0'), String(d.getUTCDate()).padStart(2, '0'), d.getUTCFullYear()].join('/'); };

export class CarrierWatchError extends Error { constructor(code, message) { super(message); this.code = code; } }

/**
 * One check. `run(code)` evaluates in the carrier's page (every allowed frame) and returns the first real answer;
 * `home()` opens the carrier's first page.
 */
export async function checkNationalGeneral({run, home, agent, known = [], months = 6, today = Date.now(), stopped = () => false, onStep = () => {}, wait = ms => new Promise(done => setTimeout(done, ms)), tries = 60, every = 500, pause = 1200}) {
  if (words(agent).length < 2) throw new CarrierWatchError('agent', 'Add your first and last name in Settings, the way National General shows it.');
  const call = (name, ...args) => run(pageCall(agent, name, ...args));
  const until = async (name, args, good, problem) => {
    for (let i = 0; i < tries; i++) {
      if (stopped()) throw new CarrierWatchError('stopped', 'Stopped.');
      const value = await call(name, ...args).catch(() => null);
      if (good(value)) return value;
      if (i % 6 === 5 && await call('signIn').catch(() => false)) throw new CarrierWatchError('sign-in', 'Open National General in the Quoter and sign in, then check again.');
      await wait(every);
    }
    throw new CarrierWatchError('changed', problem);
  };
  const changed = 'National General’s page looks different from what Pacifica knows. Nothing was changed.';
  // Reads one list completely, so a short first page is never mistaken for the whole book.
  const list = async columns => {
    // "No results" only counts once it has stayed there: the words can be on the page before the table is.
    let empty = 0;
    let found = await until('report', [columns, true], value => value?.none ? ++empty > 5 : Boolean(value), changed);
    if (found.error) throw new CarrierWatchError('changed', 'National General said: ' + found.error + '.');
    if (found.none) return [];
    if (!found.all) {
      if (!await call('showAll', columns)) throw new CarrierWatchError('changed', changed);
      found = await until('report', [columns, true], value => Boolean(value?.all), changed);
    }
    return await call('ownRows', columns) || [];
  };
  await home();
  await until('hasFinder', [], Boolean, 'National General didn’t open. Try again in a moment.');

  onStep('quotes');
  let quotes = [], quotesRead = false;
  // The quote list is extra: a problem there never hides the policies.
  try {
    if (await call('openQuotes')) {
      quotes = (await list(['quote', 'named insured', 'status', 'producer'])).map(row => ({carrier:'National General', quoteNumber:number(row.quote), name:capital(oneLine(row['named insured'])),
        product:PRODUCTS[row.product] || row.product || '', quoted:isoDate(row['quote date']), effective:isoDate(row['eff. date'] || row['eff date']), status:oneLine(row.status).slice(0, 40)})).filter(row => row.quoteNumber);
      quotesRead = true;
    }
  } catch (error) { if (error.code !== 'changed') throw error; }

  onStep('policies');
  await until('ready', [], Boolean, changed);
  if (!await call('openReport')) throw new CarrierWatchError('changed', changed);
  await until('pickReport', [], Boolean, changed);
  await wait(every);
  await until('reportDates', [], Boolean, changed);
  const columns = ['policy', 'named insured', 'effective', 'producer'];
  const found = new Map(known.map(value => [number(value), {}]).filter(([key]) => key));
  const windows = Math.max(1, Math.ceil(months * 30.44 / (WINDOW_DAYS + 1)));
  for (let i = 0; i < windows; i++) {
    const end = today + (28 - i * (WINDOW_DAYS + 1)) * DAY; // policies sold now can start next month
    await until('reportDates', [], Boolean, changed);
    if (!await call('runReport', usDate(end - WINDOW_DAYS * DAY), usDate(end))) throw new CarrierWatchError('changed', changed);
    for (const row of await list(columns)) if (number(row.policy)) found.set(number(row.policy), {product:PRODUCTS[row.product] || ''});
    await wait(pause);
  }

  const policies = [], missed = [];
  for (const [policy, row] of [...found].slice(0, MAX_POLICIES)) {
    onStep('policy', policies.length + missed.length + 1, Math.min(found.size, MAX_POLICIES));
    try {
      await until('hasFinder', [], Boolean, changed);
      if (!await call('find', policy)) throw new CarrierWatchError('changed', changed);
      const raw = await until('policy', [policy], Boolean, changed);
      const read = readPolicy(raw, {number:policy, product:row.product});
      if (read) policies.push(read); else missed.push(policy);
    } catch (error) {
      if (error.code !== 'changed') throw error;
      missed.push(policy);
      await home();
    }
    await wait(pause);
  }
  return {carrier:'national-general', checkedAt:new Date().toISOString(), policies, quotes, quotesRead, missed};
}
