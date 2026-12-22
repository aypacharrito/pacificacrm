import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

import {MAX_RUN_PAGES, LIMIT, text, licenseField, sensitiveField, sensitiveValue, KINDS, cleanStep, lessonFromSteps, cleanPremiums, recipeFor, fillPlan, cleanMappings} from './quote-planning.mjs';
export * from './quote-planning.mjs';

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
      // Cove checks new boxes only on pages Cove learned from a quote, never on search, billing or document pages.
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
      if (payload.pending) { s.message = 'Stopped. Check fields that changed or did not match the worksheet.'; s.auto = false; s.stopped = true; s.unknown = []; s.premiums = []; }
      else if (payload.advanced) { s.started ||= Boolean(payload.started); s.message = 'Filled this page and moved on…'; }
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
    // Optional fields deliberately left blank can reappear on every variant.
    // Reuse their mapping without evicting useful lessons from the bounded store.
    const pages = steps.length ? recipeFor(store.list(s.carrier), s.carrier).pages : {};
    const changed = steps.filter(step => {
      const old = pages[step.page]?.fields[step.selector];
      return !old || ['source','label','key','format','value','kind'].some(k => old[k] !== step[k]);
    });
    if (changed.length) store.add({id:randomUUID(), carrier:s.carrier, at:new Date().toISOString(), source:'ai', steps:changed, coverages:{}, premiums:[]});
    s.unknown = s.unknown.filter(u => !steps.some(x => x.selector === u.selector));
    // Fill this page again with the new answers. In a run the page is settled now: boxes nobody could answer stay
    // empty, and Cove moves on unless the portal marks one of them required. Otherwise it never moves on here.
    s.pages--;
    fillPage(id, page, wc, running);
    return changed.length;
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
