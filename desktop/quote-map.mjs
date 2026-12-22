// Cove maps a carrier's quote (2026-12-10).
// Teach Cove only learns the boxes the owner happens to touch, so a recorded quote misses pages and boxes. Mapping
// walks a quote that already exists in the portal on its own: on every page, in every frame, on every website of
// the flow (Farmers → Apex → Alta), it records each box (label, kind, options, section, required), each button and
// link, the headings and an outline of the page's HTML. It moves through the quote with the portal's own step
// links and "Next / Continue" buttons only: never bind, buy, pay, sign, submit, delete, email or print.
// Typed values are never read out of the page: only whether a box is filled. Text that repeats a value on the
// page (a client's name in a heading), long numbers and e-mail addresses are blanked before they leave the page.

import {COMMIT, PERSONAL_LABEL, SAFE_ADVANCE, SENSITIVE_LABEL} from './quote-lessons.mjs';

export const MAP_LIMITS = {pages:60, clicks:80, fields:300, actions:150, outline:500, headings:40};
// "Map the whole site": every menu, tab and link of the portal, not just one quote.
export const SITE_LIMITS = {pages:150, clicks:400};

// Runs inside the portal page (each frame). Self-contained: it is sent to the page as source text.
export function pageSnapshot(limits) {
  const SENSITIVE = /pass(?:word|code|phrase)?|pwd|\bpin\b|ssn|social\s*sec|tax\s*id|\btin\b|\bein\b|bank|routing|\baba\b|account\s*(?:number|no|#)|acct|iban|card|\bcc\b|cvv|cvc|\bcsc\b|security\s*code|expir|\bexp\b|driver'?s?\s*lic|licen[cs]e\s*(?:number|no|#)|\bdln?\b|one[\s-]*time|\botp\b|verification\s*code|secret|answer/i;
  const PERSONAL = /birth|\bdob\b|\bage\b|gender|\bsex\b|marital|married|occupation|education|employ|credit|income|military|veteran|relationship|name|address|street|city|phone|email|e-mail/i;
  const SAFE = /^\s*(?:next|continue|save\s*(?:and|&)\s*continue|save\s*(?:and|&)\s*next|get\s*(?:a\s*|my\s*)?(?:quote|rates?|price)|rate|re-?rate|calculate|view\s*(?:quote|rates?)|proceed|(?:start|begin)\s*(?:a\s*)?(?:new\s*)?quote|new\s*quote|quote\s*now)\s*$/i;
  const COMMIT_WORDS = /bind|purchase|buy|\bpay|issue|submit\s*(?:the\s*)?app|application|e-?sign|\bsign\b|signature|finali[sz]e|accept|agree|checkout|order|delete|cancel|remove|log\s*out|sign\s*out|email|send|print/i;
  const AWAY = /^(?:home|dashboard|search|inbox|help|support|contact\s*us|my\s*profile|profile|settings|preferences|messages|reports?|training|news|resources|faq|log\s*in|sign\s*in)$/i;
  const NAV_BOX = /step|wizard|progress|breadcrumb|side-?nav|sidebar|left-?nav|tabs?\b|tab-?list|tab-?bar|stepper|navigation|menu|top-?nav|nav-?bar|header|toolbar/i;
  const lim = Object.assign({fields:300, actions:150, outline:500, headings:40}, limits || {});
  const clip = (value, max) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
  const doc = document;
  // Values on the page, so text that repeats them (a heading with the client's name) can be blanked.
  const values = [];
  for (const el of doc.querySelectorAll('input,select,textarea')) {
    if (/^(?:radio|checkbox|submit|button|image|reset|hidden)$/i.test(el.type || '')) continue;
    const value = el instanceof HTMLSelectElement ? (el.selectedIndex > 0 ? el.selectedOptions[0]?.textContent : '') : el.value;
    const clean = clip(value, 120).toLowerCase();
    if (clean.length >= 3 && !values.includes(clean)) values.push(clean);
  }
  values.sort((a, b) => b.length - a.length);
  function scrub(value, max = 120) {
    let out = clip(value, 400);
    const lower = () => out.toLowerCase();
    for (const v of values) { let at; while ((at = lower().indexOf(v)) >= 0) out = out.slice(0, at) + '…' + out.slice(at + v.length); }
    out = out.replace(/[^\s@]+@[^\s@]+\.[a-z]{2,}/gi, '…').replace(/\d[\d\s().-]{5,}\d/g, '#').replace(/\d{4,}/g, '#');
    return clip(out, max);
  }
  // Options of a carrier's own dropdowns are its wording, not the client's: only numbers and e-mails are blanked.
  const option = value => clip(String(value || '').replace(/[^\s@]+@[^\s@]+\.[a-z]{2,}/gi, '…').replace(/\d{5,}/g, '#'), 80);
  function shown(el) {
    if (!el || !el.getBoundingClientRect) return false;
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return box.width > 0 && box.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
  }
  // Same rules as carrier-preload.cjs, so a mapped box and a taught box have the same selector.
  function labelOf(el) {
    const by = el.getAttribute('aria-labelledby');
    const named = by ? by.split(/\s+/).map(id => doc.getElementById(id)?.textContent || '').join(' ') : '';
    const forLabel = el.id ? doc.querySelector('label[for="' + CSS.escape(el.id) + '"]')?.textContent : '';
    const wrap = el.closest('label')?.textContent;
    const legend = (el.type === 'radio' || el.type === 'checkbox') ? el.closest('fieldset')?.querySelector('legend')?.textContent : '';
    return clip(el.getAttribute('aria-label') || named || forLabel || wrap || legend || el.placeholder || el.name || el.title || '', 120);
  }
  function groupLabel(el) {
    if (el.type !== 'radio') return labelOf(el);
    const legend = el.closest('fieldset,[role=radiogroup]');
    const text = legend?.querySelector('legend')?.textContent || legend?.getAttribute('aria-label') || '';
    return clip(text || el.name || labelOf(el), 120);
  }
  function selectorOf(el) {
    const tag = el.tagName.toLowerCase();
    if (el.id && !/\d{4,}|^[a-f0-9-]{16,}$/i.test(el.id)) return '#' + CSS.escape(el.id);
    if (el.name) return tag + '[name="' + CSS.escape(el.name) + '"]' + (el.type === 'radio' ? '[value="' + CSS.escape(el.value) + '"]' : '');
    const aria = el.getAttribute('aria-label');
    if (aria) return tag + '[aria-label="' + CSS.escape(aria) + '"]';
    const same = [...doc.querySelectorAll(tag)];
    return tag + ':nth-of-type-all(' + same.indexOf(el) + ')';
  }
  function kindOf(el) {
    const role = el.getAttribute('role') || '';
    if (el instanceof HTMLSelectElement) return 'select';
    if (el instanceof HTMLTextAreaElement) return 'text';
    if (el instanceof HTMLInputElement) {
      if (el.type === 'radio') return 'radio';
      if (el.type === 'checkbox') return 'checkbox';
      if (el.type === 'date') return 'date';
      // An upload box (proof of insurance, signed forms, photos): kept, so Cove knows where documents go.
      if (el.type === 'file') return 'file';
      if (/^(?:hidden|submit|button|image|reset|password)$/i.test(el.type)) return el.type === 'password' ? 'secret' : '';
      return role === 'combobox' ? 'pick' : 'text';
    }
    if (role === 'combobox' || role === 'listbox') return 'pick';
    if (role === 'checkbox' || role === 'switch') return 'checkbox';
    if (role === 'textbox' || el.isContentEditable) return 'text';
    return '';
  }
  function sectionOf(el) {
    const box = el.closest('fieldset,section,[role=group],[role=region],[role=tabpanel],form');
    if (!box) return '';
    const head = box.querySelector('legend,h1,h2,h3,h4,[role=heading]');
    return scrub(box.getAttribute('aria-label') || head?.textContent || '', 80);
  }
  const fields = [], radios = new Set();
  for (const el of doc.querySelectorAll('input,select,textarea,[role=combobox],[role=listbox],[role=checkbox],[role=switch],[role=textbox],[contenteditable="true"]')) {
    if (fields.length >= lim.fields) break;
    if (el.closest('[role=combobox]') && el.closest('[role=combobox]') !== el && el.tagName === 'INPUT') continue;
    // A list a dropdown opens belongs to that dropdown.
    if (el.getAttribute('role') === 'listbox' && el.id && doc.querySelector('[aria-controls~="' + CSS.escape(el.id) + '"],[aria-owns~="' + CSS.escape(el.id) + '"]')) continue;
    const kind = kindOf(el);
    if (!kind) continue;
    if (kind === 'radio') { if (radios.has(el.name || el)) continue; radios.add(el.name || el); }
    const label = kind === 'radio' ? groupLabel(el) : labelOf(el);
    const secret = kind === 'secret' || /^cc-|one-time-code|password/i.test(el.autocomplete || '') || SENSITIVE.test([label, el.name, el.id, el.autocomplete].join(' '));
    const group = kind === 'radio' && el.name ? [...doc.querySelectorAll('input[type=radio][name="' + CSS.escape(el.name) + '"]')] : [];
    let options = [];
    if (!secret && !PERSONAL.test(label)) {
      if (el instanceof HTMLSelectElement) options = [...el.options].map(o => option(o.textContent)).filter(Boolean);
      else if (kind === 'radio') options = group.map(r => option(labelOf(r) || r.value)).filter(Boolean);
      else if (kind === 'pick') {
        const list = el.getAttribute('aria-controls') || el.getAttribute('aria-owns');
        const box = el.getAttribute('role') === 'listbox' ? el : (list ? doc.getElementById(list.split(/\s+/)[0]) : null);
        if (box) options = [...box.querySelectorAll('[role=option]')].map(o => option(o.textContent)).filter(Boolean);
      }
    }
    let filled;
    if (kind === 'radio') filled = group.some(r => r.checked);
    else if (kind === 'checkbox') filled = el instanceof HTMLInputElement ? el.checked : el.getAttribute('aria-checked') === 'true';
    else if (el instanceof HTMLSelectElement) filled = el.selectedIndex > 0 && Boolean(el.value);
    else if ('value' in el && typeof el.value === 'string') filled = Boolean(el.value.trim());
    else filled = Boolean(clip(el.textContent, 5));
    fields.push({kind:kind === 'secret' ? 'text' : kind, selector:selectorOf(el), label:scrub(label, 120), name:clip(el.getAttribute('name'), 80), type:clip(el.getAttribute('type'), 20),
      section:sectionOf(el), required:Boolean(el.required || el.getAttribute('aria-required') === 'true'), options:options.slice(0, 60),
      filled:Boolean(filled), visible:shown(el), sensitive:Boolean(secret), accept:kind === 'file' ? clip(el.getAttribute('accept'), 80) : ''});
  }
  const actions = [], seen = new Set();
  for (const el of doc.querySelectorAll('button,input[type=submit],input[type=button],input[type=image],a[href],[role=button],[role=tab],[role=link],[role=menuitem],[role=treeitem]')) {
    if (actions.length >= lim.actions) break;
    if (!shown(el) || el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
    const raw = clip(el.textContent || el.getAttribute('value') || el.getAttribute('aria-label') || el.getAttribute('title'), 80);
    if (!raw) continue;
    const selector = selectorOf(el);
    if (seen.has(selector + raw)) continue;
    seen.add(selector + raw);
    let href = '', link = false;
    if (el instanceof HTMLAnchorElement) {
      try { const u = new URL(el.href); link = (u.protocol === 'https:' || u.protocol === 'http:') && u.href.split('#')[0] !== location.href.split('#')[0]; href = u.protocol === 'https:' || u.protocol === 'http:' ? u.hostname + u.pathname : (u.protocol === 'javascript:' ? 'script' : ''); } catch { href = ''; }
    }
    const role = el.getAttribute('role') || '';
    const menu = el.hasAttribute('aria-haspopup') || el.hasAttribute('aria-expanded');
    const blank = Boolean(el.target && el.target !== '_self');
    const inNav = role === 'tab' || role === 'menuitem' || role === 'treeitem' || Boolean(el.closest('[role=menubar],[role=menu],[role=tree]')) || Boolean(el.closest('nav,[role=navigation],[role=tablist],ol,ul')?.matches('nav,[role=navigation],[role=tablist]') ||
      [...(function* up(node) { for (let n = node.parentElement, i = 0; n && i < 6; n = n.parentElement, i++) yield n; })(el)].some(n => NAV_BOX.test((typeof n.className === 'string' ? n.className : '') + ' ' + (n.id || '') + ' ' + (n.getAttribute('role') || ''))));
    let kind = 'other';
    if (COMMIT_WORDS.test(raw)) kind = 'commit';
    else if (SAFE.test(raw)) kind = 'advance';
    else if (inNav && !AWAY.test(raw) && !blank) kind = 'nav';
    actions.push({selector, label:scrub(raw, 80), kind, href:scrub(href, 160), link, menu, blank, current:el.getAttribute('aria-current') === 'page' || el.getAttribute('aria-current') === 'step' || el.getAttribute('aria-selected') === 'true'});
  }
  // A heading or title that repeated a value ("Drivers for Ana Ruiz") is about this client, not the page: dropped.
  const generic = value => { const out = scrub(value, 100); return out.includes('…') ? '' : out; };
  const headings = [];
  for (const el of doc.querySelectorAll('h1,h2,h3,legend,[role=heading]')) {
    if (headings.length >= lim.headings) break;
    const text = generic(el.textContent);
    if (text && shown(el) && !headings.includes(text)) headings.push(text);
  }
  // The page's HTML as a tag outline (no text, no values): what Cove needs to find boxes again after a redesign.
  const outline = [];
  const SKIP = /^(?:script|style|noscript|svg|path|template|link|meta|br|hr)$/i;
  const describe = el => {
    const tag = el.tagName.toLowerCase();
    const id = el.id && !/\d{4,}|^[a-f0-9-]{16,}$/i.test(el.id) ? '#' + el.id : '';
    const cls = typeof el.className === 'string' ? el.className.split(/\s+/).filter(c => c && !/\d{4,}/.test(c)).slice(0, 3).map(c => '.' + c).join('') : '';
    const attrs = ['role', 'name', 'type', 'aria-label'].map(a => el.getAttribute(a) ? '[' + a + '=' + scrub(el.getAttribute(a), 40) + ']' : '').join('');
    return tag + id + cls + attrs;
  };
  (function walk(el, depth) {
    if (outline.length >= lim.outline || depth > 14) return;
    let last = '', repeat = 0;
    for (const child of el.children) {
      if (outline.length >= lim.outline) return;
      if (SKIP.test(child.tagName)) continue;
      const line = '  '.repeat(depth) + describe(child);
      if (line === last) { repeat++; continue; }
      if (repeat) outline.push('  '.repeat(depth) + '  ×' + (repeat + 1));
      repeat = 0; last = line;
      outline.push(line);
      walk(child, depth + 1);
    }
    if (repeat) outline.push('  '.repeat(depth) + '  ×' + (repeat + 1));
  })(doc.body || doc.documentElement, 0);
  const text = doc.body ? (doc.body.innerText || doc.body.textContent || '') : '';
  return {title:generic(doc.title), headings, fields, actions, outline, frames:doc.querySelectorAll('iframe,frame').length,
    quoteShown:/\b(?:total premium|full term premium|policy premium|(?:6|six|12)[- ]?month premium|annual premium|monthly payment|pay in full|premium)\b[^$\n]{0,40}\$\s?[\d,]+/i.test(text.slice(0, 200000))};
}

// Runs inside the portal page: press one step link or Next button the map chose, after checking it is still there,
// still says the same thing and still isn't a bind/buy/pay/sign/submit button.
export function pagePress(selector, label) {
  const COMMIT_WORDS = /bind|purchase|buy|\bpay|issue|submit\s*(?:the\s*)?app|application|e-?sign|\bsign\b|signature|finali[sz]e|accept|agree|checkout|order|delete|cancel|remove|log\s*out|sign\s*out|email|send|print/i;
  const clip = value => String(value || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const all = /^([a-z]+):nth-of-type-all\((\d+)\)$/.exec(selector);
  let el = null;
  try { el = all ? document.querySelectorAll(all[1])[Number(all[2])] : document.querySelector(selector); } catch { el = null; }
  if (!el) return false;
  const text = clip(el.textContent || el.getAttribute('value') || el.getAttribute('aria-label') || el.getAttribute('title'));
  if (COMMIT_WORDS.test(text)) return false;
  // Labels were scrubbed of numbers before they left the page; compare the words only.
  const words = value => clip(value).replace(/[#…]|\d+/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  if (words(text) !== words(label)) return false;
  el.scrollIntoView?.({block:'center'});
  el.click();
  return true;
}

export const SNAPSHOT_CODE = `(${pageSnapshot.toString()})(${JSON.stringify({fields:MAP_LIMITS.fields, actions:MAP_LIMITS.actions, outline:MAP_LIMITS.outline, headings:MAP_LIMITS.headings})})`;
export const pressCode = (selector, label) => `(${pagePress.toString()})(${JSON.stringify(String(selector))}, ${JSON.stringify(String(label))})`;

const text = (value, max = 120) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const FIELD_KINDS = new Set(['text', 'select', 'radio', 'checkbox', 'date', 'pick', 'file']);
const ACTION_KINDS = new Set(['advance', 'nav', 'commit', 'other']);

/** What the main process keeps from one page's snapshot. A second check: private boxes lose their options. */
export function cleanSnapshot(raw, {page, hop = '', host = ''} = {}) {
  if (!raw || typeof raw !== 'object' || !page) return null;
  const fields = [];
  for (const f of Array.isArray(raw.fields) ? raw.fields.slice(0, MAP_LIMITS.fields) : []) {
    const selector = text(f?.selector, 200), label = text(f?.label, 120);
    if (!selector || !FIELD_KINDS.has(f?.kind)) continue;
    const sensitive = Boolean(f.sensitive) || SENSITIVE_LABEL.test([label, f.name].join(' '));
    const options = sensitive || PERSONAL_LABEL.test(label) ? [] : (Array.isArray(f.options) ? f.options : []).map(o => text(o, 80)).filter(Boolean).slice(0, 60);
    fields.push({kind:f.kind, selector, label, name:text(f.name, 80), type:text(f.type, 20), section:text(f.section, 80), required:Boolean(f.required),
      options, filled:Boolean(f.filled), visible:f.visible !== false, sensitive, ...(f.kind === 'file' ? {accept:text(f.accept, 80)} : {})});
  }
  const actions = [];
  for (const a of Array.isArray(raw.actions) ? raw.actions.slice(0, MAP_LIMITS.actions) : []) {
    const selector = text(a?.selector, 200), label = text(a?.label, 80);
    if (!selector || !label) continue;
    // The page's own classification is checked again here.
    let kind = ACTION_KINDS.has(a.kind) ? a.kind : 'other';
    if (COMMIT.test(label)) kind = 'commit';
    else if (kind === 'advance' && !SAFE_ADVANCE.test(label)) kind = 'other';
    actions.push({selector, label, kind, href:text(a.href, 160), current:Boolean(a.current), link:Boolean(a.link), menu:Boolean(a.menu), blank:Boolean(a.blank)});
  }
  return {page:text(page, 200), host:text(host, 120), hop:text(hop, 40), title:text(raw.title, 120),
    headings:(Array.isArray(raw.headings) ? raw.headings : []).map(h => text(h, 100)).filter(Boolean).slice(0, MAP_LIMITS.headings),
    fields, actions, outline:(Array.isArray(raw.outline) ? raw.outline : []).map(l => typeof l === 'string' ? l.slice(0, 200) : '').filter(Boolean).slice(0, MAP_LIMITS.outline),
    frames:Math.max(0, Math.min(50, Number(raw.frames) || 0)), quoteShown:Boolean(raw.quoteShown)};
}

export const emptyMap = carrier => ({carrier, updated:'', runs:0, pages:{}, order:[]});

/** Adds one page snapshot to a carrier's map. Boxes and buttons from every visit are kept (a box shown only for
 *  some clients still belongs to the page). Returns how many boxes were new. */
export function mergeMap(map, snap, at = new Date().toISOString()) {
  if (!snap) return 0;
  const page = map.pages[snap.page] ||= {page:snap.page, host:snap.host, hop:snap.hop, title:'', headings:[], fields:{}, actions:{}, outline:[], seen:0, quoteShown:false, first:at};
  page.seen++;
  page.last = at;
  page.host = snap.host || page.host;
  page.hop = snap.hop || page.hop;
  page.title = snap.title || page.title;
  page.quoteShown = page.quoteShown || snap.quoteShown;
  page.headings = [...new Set([...page.headings, ...snap.headings])].slice(0, MAP_LIMITS.headings);
  if (snap.outline.length) page.outline = snap.outline;
  let added = 0;
  for (const f of snap.fields) {
    const old = page.fields[f.selector];
    if (!old) added++;
    page.fields[f.selector] = {...f, options:[...new Set([...(old?.options || []), ...f.options])].slice(0, 60), filledSeen:(old?.filledSeen || 0) + (f.filled ? 1 : 0), filled:undefined};
  }
  for (const a of snap.actions) page.actions[a.selector + '\u0000' + a.label] = {...a, current:undefined};
  if (!map.order.includes(snap.page)) map.order.push(snap.page);
  if (map.order.length > MAP_LIMITS.pages * 2) map.order = map.order.slice(-MAP_LIMITS.pages * 2);
  map.updated = at;
  return added;
}

export function mapSummary(map) {
  const pages = Object.values(map?.pages || {});
  const hops = [...new Set(pages.map(p => p.hop || p.host).filter(Boolean))];
  const tasks = Object.fromEntries(Object.entries(mapTasks(map)).map(([task, list]) => [task, list.length]).filter(([, n]) => n));
  return {pages:pages.length, fields:pages.reduce((n, p) => n + Object.keys(p.fields).length, 0), sites:hops, runs:map?.runs || 0, updated:map?.updated || '', tasks};
}

// Service work the owner will hand Cove from his phone ("here's the proof, upload it", "clear the UW issue"):
// which mapped pages do what, and how to get there from the portal's home page.
export const SERVICE_TASKS = {
  upload:/upload|attach|add (?:a )?(?:document|file|photo)|browse/i,
  proof:/proof of (?:insurance|prior|residence|ownership)|\bid cards?\b|evidence of insurance|certificate|\bproof\b/i,
  underwriting:/underwrit|\buw\b|requirement|pending (?:item|doc)|action required|referral|inspection|diary|outstanding|missing (?:item|doc)/i,
  documents:/document|declaration|\bdec(?:s| page)?\b|correspondence|forms?\b|notices?/i,
  billing:/billing|payment|invoice|balance|\bdue\b/i,
  changes:/endorse|policy change|make a change|change policy|amend/i,
  claims:/\bclaims?\b|\bloss\b/i,
  search:/search|look ?up|find (?:a )?(?:policy|customer|quote)/i,
  quotes:/\bquotes?\b|new business/i,
};
export function mapTasks(map) {
  const out = {};
  for (const task of Object.keys(SERVICE_TASKS)) out[task] = [];
  for (const page of Object.values(map?.pages || {})) {
    const fields = Object.values(page.fields || {}), actions = Object.values(page.actions || {});
    const words = [page.title, page.page, ...(page.headings || []), ...fields.map(f => f.label + ' ' + f.section + ' ' + (f.options || []).join(' ')), ...actions.filter(a => a.kind !== 'nav').map(a => a.label)].join(' \n ');
    const upload = fields.some(f => f.kind === 'file');
    for (const [task, pattern] of Object.entries(SERVICE_TASKS)) {
      if (task === 'upload' ? upload || pattern.test(actions.map(a => a.label).join(' \n ')) : pattern.test(words)) {
        out[task].push({page:page.page, hop:page.hop || page.host, title:page.title || page.headings?.[0] || '', route:page.route || [], upload});
      }
    }
  }
  return out;
}

/** The boxes the map knows that a recipe (what Teach Cove learned) doesn't: what a recorded quote missed. */
export function missedBoxes(map, recipe) {
  const out = [];
  for (const page of Object.values(map?.pages || {})) {
    const learned = recipe?.pages?.[page.page]?.fields || {};
    for (const f of Object.values(page.fields)) if (!f.sensitive && !learned[f.selector] && f.label) out.push({page:page.page, hop:page.hop, selector:f.selector, label:f.label, kind:f.kind, options:f.options});
  }
  return out;
}

// Buttons a whole-site walk never presses even when they look harmless: they create, change, run or send something.
// Menus, tabs and plain links (which only open pages) are what it follows.
export const SITE_SKIP = /^(?:add|new|create|start|copy|duplicate|upload|attach|save|generate|request|run|rate|re-?rate|calculate|get|clear|reset|refresh|withdraw|void|reinstate|renew|transfer|assign|claim\s+(?:this|it)|release|lock|unlock|approve|decline|reject|close|archive|complete|finish|confirm|yes|no|ok|apply|update|change|edit|make|go|search|feedback|chat|call|text|log\s*off|sign\s*off|exit|quit|undo|discard|back|visit|download|export|share|delete|remove|cancel)\b/i;
const actionKey = (mode, page, a) => mode === 'site' ? (a.href && a.href !== 'script' ? 'href\u0000' + a.href : 'label\u0000' + a.label + '\u0000' + a.selector) : page + '\u0000' + a.selector + '\u0000' + a.label;
/** The next thing to press. A quote: an unvisited step link first, then a Next/Continue button. The whole site:
 *  menus, tabs and side links first, then other links that open pages. Never a commit button. */
export function nextPress(snaps, tried, mode = 'quote') {
  const kinds = mode === 'site' ? ['nav', 'link'] : ['nav', 'advance'];
  for (const kind of kinds) {
    for (const {snap, target} of snaps) {
      for (const a of snap.actions) {
        if (a.current || a.kind === 'commit' || COMMIT.test(a.label)) continue;
        if (kind === 'link' ? !(a.kind === 'other' && a.link && !a.blank && !SITE_SKIP.test(a.label)) : a.kind !== kind) continue;
        if (mode === 'site' && kind === 'nav' && (a.blank || (SITE_SKIP.test(a.label) && !/^new\s+(?:quote|business)/i.test(a.label)))) continue;
        const key = actionKey(mode, snap.page, a);
        if (tried.has(key)) continue;
        return {target, page:snap.page, selector:a.selector, label:a.label, key, kind};
      }
    }
  }
  return null;
}

// A state of the page: its address, its boxes and what can be pressed (an opened menu is a new state).
const signature = snaps => snaps.map(({snap}) => snap.page + ':' + snap.fields.map(f => f.selector).join(',') + '#' + snap.actions.map(a => a.label).slice(0, 80).join(',')).sort().join('|');

/** When this page has nothing left to open: the first press on the shortest known way back to a page that has. */
// keyTo: where a press led wherever it was pressed (a top menu item leads to the same page from every page).
export function pathBack(from, nodes, edges, tried, mode = 'quote', keyTo = new Map()) {
  const queue = [[from, null]], seen = new Set([from]);
  const moves = sig => {
    const out = new Map(edges.get(sig) || []);
    if (mode === 'site') for (const {snap} of nodes.get(sig) || []) for (const a of snap.actions) {
      const key = actionKey(mode, snap.page, a);
      if (keyTo.has(key) && !out.has(key) && a.kind !== 'commit') out.set(key, keyTo.get(key));
    }
    return out;
  };
  while (queue.length) {
    const [sig, first] = queue.shift();
    if (sig !== from && nextPress(nodes.get(sig) || [], tried, mode)) return first;
    for (const [key, to] of moves(sig)) {
      if (seen.has(to)) continue;
      seen.add(to);
      queue.push([to, first || key]);
    }
  }
  return null;
}

/**
 * The walk itself. carrier-tabs.mjs gives it the frames of a tab (only frames on the carrier's flow) and a way to
 * run code in them; this keeps the map and decides what to press next.
 */
export function createMapper({store, frames, run, back = () => false, onChange = () => {}, wait = (fn, ms) => setTimeout(fn, ms), settleMs = 1800}) {
  const runs = new Map();
  const get = id => runs.get(id) || null;
  function status(id, carrier) {
    const s = get(id);
    let map = null;
    try { map = store.map?.(carrier) || null; } catch { map = null; }
    const shown = s && !s.quiet ? s : null;
    return {mapping:Boolean(shown), walking:Boolean(shown?.walk), mode:s?.mode || '', mapped:mapSummary(s?.map || map), message:s?.message || ''};
  }
  function finish(id, message) {
    const s = get(id);
    if (!s) return '';
    clearTimeout(s.timer);
    runs.delete(id);
    s.map.runs = (s.map.runs || 0) + 1;
    try { store.saveMap(s.carrier, s.map); } catch { /* locked store: the walk still told the owner what it saw */ }
    const sum = mapSummary(s.map);
    const text = message || `Cove mapped ${s.pages} page${s.pages === 1 ? '' : 's'} (${s.added} new box${s.added === 1 ? '' : 'es'}). ${s.carrierName} map: ${sum.pages} pages, ${sum.fields} boxes${sum.sites.length ? ' across ' + sum.sites.join(' → ') : ''}.`;
    s.done?.(text);
    onChange(id, s.quiet ? '' : text);
    return text;
  }
  async function step(id) {
    const s = get(id);
    if (!s || s.busy) return;
    s.busy = true;
    try {
      const snaps = [];
      for (const frame of frames(id)) {
        let raw = null;
        try { raw = await run(frame.target, SNAPSHOT_CODE); } catch { raw = null; }
        if (get(id) !== s) return;
        const snap = cleanSnapshot(raw, frame);
        if (snap && (snap.fields.length || snap.actions.length)) snaps.push({snap, target:frame.target});
      }
      // The press led off the carrier's websites (or to an empty page): go back and carry on.
      if (!snaps.length && s.walk && s.last && s.backs < 20) {
        s.backs++; s.last = null;
        if (back(id)) { s.waiting = true; s.timer = wait(() => { s.waiting = false; void step(id); }, settleMs); return; }
      }
      const sig = signature(snaps);
      const main = snaps[0]?.snap.page || '';
      // How to reach each page from where the walk started: the presses that first led there.
      // A menu item that is on an earlier page of the way there (the top menu is on every page) shortens the route.
      if (main && !s.routes.has(main)) {
        let route = [];
        if (s.last) {
          const before = s.routes.get(s.last.fromPage) || [];
          const chain = [...before.map(step => step.page), s.last.fromPage];
          const at = chain.findIndex(page => Object.values(s.map.pages[page]?.actions || {}).some(a => a.label === s.last.label));
          const cut = at < 0 ? chain.length - 1 : at;
          route = [...before.slice(0, cut), {page:chain[cut], label:s.last.label}].slice(-8);
        }
        s.routes.set(main, route);
      }
      if (s.last) { if (!s.edges.has(s.last.from)) s.edges.set(s.last.from, new Map()); s.edges.get(s.last.from).set(s.last.key, sig); s.keyTo.set(s.last.key, sig); s.last = null; }
      s.nodes.set(sig, snaps.map(({snap}) => ({snap, target:null})));
      if (snaps.length && !s.seen.has(sig)) {
        s.seen.add(sig);
        if (!s.pageKeys.has(main)) { s.pageKeys.add(main); s.pages++; }
        for (const {snap} of snaps) s.added += mergeMap(s.map, snap);
        for (const {snap} of snaps) {
          const page = s.map.pages[snap.page], route = s.routes.get(snap.page) || s.routes.get(main) || [];
          if (page && (!page.route || route.length < page.route.length)) page.route = route;
        }
        try { store.saveMap(s.carrier, s.map); } catch { /* saved again at the end */ }
      }
      s.message = `Mapping ${s.carrierName}: ${s.pages} page${s.pages === 1 ? '' : 's'}, ${mapSummary(s.map).fields} boxes so far…`;
      onChange(id);
      if (!s.walk) { finish(id); return; }
      const limits = s.mode === 'site' ? SITE_LIMITS : MAP_LIMITS;
      if (s.pages >= limits.pages || s.clicks >= limits.clicks) { finish(id, `Stopped after ${s.pages} pages. ` + finishText(s)); return; }
      let next = nextPress(snaps, s.tried, s.mode);
      if (!next) {
        // Nothing new here: go back the way the walk came (a link it already used) toward a page with more to open.
        const key = pathBack(sig, s.nodes, s.edges, s.tried, s.mode, s.keyTo);
        for (const {snap, target} of snaps) for (const a of snap.actions) {
          if (!next && actionKey(s.mode, snap.page, a) === key) next = {target, page:snap.page, selector:a.selector, label:a.label, key, kind:a.kind};
        }
      }
      if (!next) { finish(id); return; }
      s.tried.add(next.key);
      s.last = {from:sig, fromPage:main, key:next.key, label:next.label};
      s.clicks++;
      let pressed = false;
      try { pressed = Boolean(await run(next.target, pressCode(next.selector, next.label))); } catch { pressed = false; }
      if (get(id) !== s) return;
      s.message = pressed ? `Mapping ${s.carrierName}: opened “${next.label}”…` : s.message;
      onChange(id);
      s.waiting = true;
      s.timer = wait(() => { s.waiting = false; void step(id); }, pressed ? settleMs : 0);
    } finally {
      if (get(id) === s) s.busy = false;
    }
  }
  const finishText = s => { const sum = mapSummary(s.map); return `${s.carrierName} map: ${sum.pages} pages, ${sum.fields} boxes.`; };
  // mode: 'page' (this page only), 'quote' (walk a quote's steps) or 'site' (every menu, tab and link of the portal).
  // quiet: Cove maps the page the owner is on by itself (2026-12-13), with no message in the tab.
  function start(id, carrier, carrierName, mode, {quiet = false} = {}) {
    if (mode === true) mode = 'quote';
    if (mode !== 'quote' && mode !== 'site') mode = 'page';
    const walk = mode !== 'page';
    if (!store.available()) throw Error('This computer can’t encrypt Cove’s quote map, so mapping is off.');
    if (get(id)?.quiet) { clearTimeout(get(id).timer); runs.delete(id); }
    if (get(id)) throw Error('Cove is already mapping this quote.');
    let map = null;
    try { map = store.map?.(carrier) || null; } catch { map = null; }
    const s = {carrier, carrierName, walk, mode, quiet:Boolean(quiet) && !walk, backs:0, routes:new Map(), pageKeys:new Set(), map:map ? structuredClone(map) : emptyMap(carrier), seen:new Set(), tried:new Set(), pages:0, added:0, clicks:0, busy:false, waiting:false, timer:0, nodes:new Map(), edges:new Map(), keyTo:new Map(), last:null,
      message:mode === 'site' ? `Cove is mapping all of ${carrierName}: every menu, tab and link. It only opens pages; it never presses buttons that save, send, bind, pay, sign or submit.`
        : walk ? `Cove is walking this ${carrierName} quote. It only opens step links and Next; it never binds, pays, signs or submits.` : 'Cove is mapping this page…'};
    runs.set(id, s);
    onChange(id);
    void step(id);
  }
  // A page finished loading while walking: look sooner than the timer.
  function navigated(id) {
    const s = get(id);
    if (!s || !s.walk || !s.waiting) return;
    clearTimeout(s.timer);
    s.timer = wait(() => { s.waiting = false; void step(id); }, 700);
  }
  return {start, stop:id => finish(id, get(id) ? 'Stopped. ' + finishText(get(id)) : ''), navigated, status, active:id => Boolean(get(id) && !get(id).quiet), busy:id => Boolean(get(id)), end:id => { const s = get(id); if (s) { clearTimeout(s.timer); runs.delete(id); } }};
}
