// Runs in the carrier portal's isolated world (sandboxed, main frame only). The portal's
// own scripts cannot reach ipcRenderer. It only reports sign-in forms the owner submits
// and fills fields Pacifica hands back for this carrier's own website.
const {ipcRenderer} = require('electron');

const USERISH = /user|login|logon|email|e-mail|agent|producer|account|id$/i;
function shown(input) {
  if (!input || input.disabled || input.readOnly) return false;
  const box = input.getBoundingClientRect();
  return box.width > 0 && box.height > 0 && getComputedStyle(input).visibility !== 'hidden';
}
function textInput(input) { return /^(text|email|tel|)$/i.test(input.getAttribute('type') || ''); }
function describe(input) {
  return [input.autocomplete, input.name, input.id, input.placeholder, input.getAttribute('aria-label')].filter(Boolean).join(' ');
}
// A password field stays one after its "show password" eye turns it into a text field.
const secrets = new WeakSet();
function fields() {
  const inputs = [...document.querySelectorAll('input')].filter(shown);
  for (const input of inputs) if (input.type === 'password') secrets.add(input);
  const password = inputs.find(input => secrets.has(input)) || null;
  let user = null;
  if (password) {
    // The text field closest before the password field is the username, as browsers assume.
    for (const input of inputs) {
      if (input === password) break;
      if (textInput(input) && !secrets.has(input)) user = input;
    }
  } else {
    const candidates = inputs.filter(input => textInput(input) && (/username|email/.test(input.autocomplete) || USERISH.test(describe(input))));
    if (candidates.length === 1) user = candidates[0];
  }
  return {user, password};
}

let lastSent = '', lastAt = 0;
function report() {
  const {user, password} = fields();
  const username = user?.value.trim() || '';
  const secret = password?.value || '';
  if (!secret && !username) return;
  if (!secret && password) return; // Password page submitted empty.
  const key = username + '\u0000' + secret;
  if (key === lastSent && Date.now() - lastAt < 3000) return;
  lastSent = key; lastAt = Date.now();
  ipcRenderer.send('pacifica:carrier-login', {type:'submit', username: username.slice(0, 256), password: secret.slice(0, 256)});
}
document.addEventListener('submit', report, true);
document.addEventListener('click', event => {
  const target = event.target instanceof Element ? event.target.closest('button,input[type=submit],input[type=button],input[type=image],[role=button],a') : null;
  if (!target) return;
  const label = target.textContent + ' ' + (target.getAttribute('value') || '') + ' ' + (target.getAttribute('aria-label') || '');
  if (fields().password?.value || /sign|log|next|continue|submit/i.test(label)) report();
}, true);
document.addEventListener('keydown', event => {
  if (event.key === 'Enter' && event.target instanceof HTMLInputElement) report();
}, true);

let announced = '';
function announce() {
  const {user, password} = fields();
  const shape = (user ? 'u' : '') + (password ? 'p' : '');
  if (!shape) { if (!announced && document.readyState === 'complete') { announced = '-'; ipcRenderer.send('pacifica:carrier-login', {type:'page'}); } return; }
  if (shape === announced) return;
  announced = shape;
  ipcRenderer.send('pacifica:carrier-login', {type:'form', user:Boolean(user), password:Boolean(password)});
}
let pending = 0;
const observer = new MutationObserver(() => { if (!pending) pending = setTimeout(() => { pending = 0; announce(); }, 250); });
window.addEventListener('load', () => setTimeout(announce, 600));
window.addEventListener('DOMContentLoaded', () => {
  announce();
  observer.observe(document.documentElement, {childList:true, subtree:true});
});

function put(input, value) {
  if (!input || !value || input.value) return false; // Never overwrite what the owner typed.
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(input, value);
  input.dispatchEvent(new Event('input', {bubbles:true}));
  input.dispatchEvent(new Event('change', {bubbles:true}));
  return true;
}

// ---- Automatic sign-in (2026-12-07) ----
// With a saved sign-in, Pacifica presses the portal's own Sign in button after filling it, so the
// carrier opens signed in. It stops and leaves the page to the owner for a CAPTCHA, a verification
// code, or anything he already typed. Pacifica's main process allows one try per step (see
// carrier-tabs.mjs), so a wrong saved password can't loop and lock the account.
const LABEL = element => [element.textContent, element.getAttribute('value'), element.getAttribute('aria-label'), element.getAttribute('title')]
  .filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().slice(0, 80);
const SUBMIT_WORDS = /^(?:agent\s+|producer\s+|secure\s+)?(?:sign\s*-?\s*in|log\s*-?\s*in|log\s*on|login|logon|next|continue|submit|go|enter)\b/i;
const NOT_SUBMIT = /forgot|reset|regist|sign\s*up|create|enroll|help|google|microsoft|apple|facebook|linkedin|another|different|cancel|back|remember/i;
const OPEN_LOGIN = /^(?:agent\s+|producer\s+|secure\s+)?(?:sign\s*-?\s*in|log\s*-?\s*in|login|log\s*on|logon)(?:\s+(?:here|now|to\b.*))?$/i;
const CAPTCHA = 'iframe[src*="recaptcha"],iframe[src*="hcaptcha"],iframe[src*="turnstile"],iframe[src*="captcha" i],iframe[src*="arkoselabs"],' +
  '.g-recaptcha,.h-captcha,.cf-turnstile,[data-sitekey],input[name*="captcha" i],img[src*="captcha" i]';
const CODE = /verification\s*code|security\s*code|one[\s-]*time|passcode|\botp\b|authenticat|2fa|two[\s-]*(?:step|factor)|code\s+(?:we\s+)?sent/i;
function captcha() {
  return [...document.querySelectorAll(CAPTCHA)].some(element => {
    if (element.matches('iframe') && /recaptcha/.test(element.src) && /size=invisible/.test(element.src)) return false; // invisible badge only
    const box = element.getBoundingClientRect();
    return box.width > 0 && box.height > 0;
  });
}
function codePage() {
  return [...document.querySelectorAll('input')].filter(shown).some(input => !secrets.has(input) &&
    (/one-time-code/.test(input.autocomplete) || CODE.test(describe(input) + ' ' + (input.labels?.[0]?.textContent || ''))));
}
const LOCKED = /\b(?:account|user\s*(?:id|name)?|profile|access)\s+(?:has\s+been|is|was)\s+(?:temporarily\s+|currently\s+)?(?:locked|blocked|suspended|disabled)\b|too\s+many\s+(?:failed\s+|unsuccessful\s+|consecutive\s+)?(?:log\s*-?\s*in|sign\s*-?\s*in|password)?\s*attempts/i;
const lockedOut = () => LOCKED.test((document.body?.innerText || '').slice(0, 6000));
function visible(element) {
  if (!element || element.disabled || element.getAttribute('aria-disabled') === 'true') return false;
  const box = element.getBoundingClientRect();
  return box.width > 0 && box.height > 0 && getComputedStyle(element).visibility !== 'hidden';
}
const BUTTONS = 'button,input[type=submit],input[type=image],input[type=button],[role=button],a';
function submitButton(form) {
  if (form) {
    const own = [...form.querySelectorAll('button,input[type=submit],input[type=image]')].filter(visible)
      .filter(button => (button.type === 'submit' || button.type === 'image' || !button.getAttribute('type')) && !NOT_SUBMIT.test(LABEL(button)));
    const named = own.find(button => SUBMIT_WORDS.test(LABEL(button)));
    if (named || own.length === 1) return named || own[0];
  }
  const pick = root => [...root.querySelectorAll(BUTTONS)].filter(visible).find(button => SUBMIT_WORDS.test(LABEL(button)) && !NOT_SUBMIT.test(LABEL(button)));
  return (form && pick(form)) || (form ? null : pick(document));
}
function blocked(reason) { ipcRenderer.send('pacifica:carrier-login', {type:'blocked', reason}); }
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let autoBusy = false;
async function signIn(login) {
  if (autoBusy) return;
  autoBusy = true;
  try {
    // Let the portal's own scripts finish drawing the form; some clear fields while they start.
    await pause(350);
    let {user, password} = fields();
    if (lockedOut()) return blocked('locked');
    if (captcha()) return blocked('captcha');
    if (codePage() && !password) return blocked('code');
    const ours = [];
    for (const [input, value] of [[user, login.username], [password, login.password]]) {
      if (!input) continue;
      if (input.value && input.value !== value) return; // The owner is typing: leave it to him.
      if (!value) return;
      if (!input.value) put(input, value);
      ours.push(input);
    }
    if (!ours.length) return;
    await pause(250);
    ({user, password} = fields());
    if ((user && user.value !== login.username && login.username) || (password && password.value !== login.password)) return;
    if (captcha()) return blocked('captcha');
    const form = (password || user).form;
    const button = submitButton(form);
    ipcRenderer.send('pacifica:carrier-login', {type:'auto', step:password ? 'password' : 'user'});
    if (button) button.click();
    else if (form) form.requestSubmit();
    else (password || user).dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', code:'Enter', keyCode:13, bubbles:true}));
  } finally { autoBusy = false; }
}
// A home page with only a "Log in" link: open the sign-in page (asked by Pacifica once per tab).
function openLogin() {
  if (fields().password) return false;
  if (lockedOut()) { blocked('locked'); return false; }
  const link = [...document.querySelectorAll(BUTTONS)].filter(visible).find(element => OPEN_LOGIN.test(LABEL(element)));
  if (!link) return false;
  ipcRenderer.send('pacifica:carrier-login', {type:'auto', step:'open'});
  link.click();
  return true;
}

ipcRenderer.on('pacifica:carrier-fill', (_event, login) => {
  if (login?.submit) { void signIn(login); return; }
  const {user, password} = fields();
  put(user, login?.username);
  put(password, login?.password);
});
ipcRenderer.on('pacifica:carrier-open-login', () => { openLogin(); });

// ---- Teach Cove (2026-12-05) ----
// Only while the owner has Teach Cove on: reports each box he fills (label + value, or no value
// for anything private), the buttons he uses to move on, and premiums shown on the page.
// When Cove fills a quote, it puts learned values in empty boxes only and moves on only through a
// "Next / Continue / Get quote" button it saw him use. It never presses bind, buy, pay, sign or submit.
// Same patterns as quote-lessons.mjs (a sandboxed preload can't import it); a test keeps them equal.
const SENSITIVE_LABEL = /pass(?:word|code|phrase)?|pwd|\bpin\b|ssn|social\s*sec|tax\s*id|\btin\b|\bein\b|bank|routing|\baba\b|account\s*(?:number|no|#)|acct|iban|card|\bcc\b|cvv|cvc|\bcsc\b|security\s*code|expir|\bexp\b|driver'?s?\s*lic|licen[cs]e\s*(?:number|no|#)|\bdln?\b|one[\s-]*time|\botp\b|verification\s*code|secret|answer/i;
const SAFE_ADVANCE = /^\s*(?:next|continue|save\s*(?:and|&)\s*continue|save\s*(?:and|&)\s*next|get\s*(?:a\s*|my\s*)?(?:quote|rates?|price)|rate|re-?rate|calculate|view\s*(?:quote|rates?)|proceed|(?:start|begin)\s*(?:a\s*)?(?:new\s*)?quote|new\s*quote|quote\s*now)\s*$/i;
const COMMIT = /bind|purchase|buy|\bpay|issue|submit\s*(?:the\s*)?app|application|e-?sign|\bsign\b|signature|finali[sz]e|accept|agree|checkout|order|delete|cancel|remove|log\s*out|sign\s*out|email|send|print/i;
const clip = (value, max) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
let teaching = false;

function labelOf(el) {
  const by = el.getAttribute('aria-labelledby');
  const named = by ? by.split(/\s+/).map(id => document.getElementById(id)?.textContent || '').join(' ') : '';
  const forLabel = el.id ? document.querySelector('label[for="' + CSS.escape(el.id) + '"]')?.textContent : '';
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
// A stable way to find the same box next time. Generated ids (long digit runs) aren't stable.
function selectorOf(el) {
  const tag = el.tagName.toLowerCase();
  if (el.id && !/\d{4,}|^[a-f0-9-]{16,}$/i.test(el.id)) return '#' + CSS.escape(el.id);
  if (el.name) return tag + '[name="' + CSS.escape(el.name) + '"]' + (el.type === 'radio' ? '[value="' + CSS.escape(el.value) + '"]' : '');
  const aria = el.getAttribute('aria-label');
  if (aria) return tag + '[aria-label="' + CSS.escape(aria) + '"]';
  const same = [...document.querySelectorAll(tag)];
  return tag + ':nth-of-type-all(' + same.indexOf(el) + ')';
}
function find(selector) {
  const all = /^([a-z]+):nth-of-type-all\((\d+)\)$/.exec(selector);
  try {
    if (all) return document.querySelectorAll(all[1])[Number(all[2])] || null;
    const matches = document.querySelectorAll(selector);
    return matches.length === 1 ? matches[0] : null;
  } catch { return null; }
}
function kindOf(el) {
  if (el instanceof HTMLSelectElement) return 'select';
  if (el instanceof HTMLTextAreaElement) return 'text';
  if (el.type === 'radio') return 'radio';
  if (el.type === 'checkbox') return 'checkbox';
  if (el.type === 'date') return 'date';
  return /^(text|email|tel|number|search|)$/i.test(el.getAttribute('type') || '') ? 'text' : '';
}
function privateBox(el) {
  return secrets.has(el) || el.type === 'password' || /^cc-|one-time-code|password/i.test(el.autocomplete || '') ||
    SENSITIVE_LABEL.test([labelOf(el), el.name, el.id, el.autocomplete].join(' '));
}
// A box that asks only for the driver's license number (see licenseField in quote-lessons.mjs). Cove fills it from the
// quote's licenseNumber in a fill run; while watching, its value is still never read.
const LICENSE_LABEL = /driver'?s?\s*lic(?:en[cs]e)?(?:\s*(?:number|no\.?|#))?|licen[cs]e\s*(?:number|no\.?|#)|\bdln?\b/i;
function licenseBox(el) {
  if (secrets.has(el) || el.type === 'password' || /^cc-|one-time-code|password/i.test(el.autocomplete || '')) return false;
  const words = [labelOf(el), el.name, el.id, el.autocomplete].join(' ');
  return LICENSE_LABEL.test(words) && !SENSITIVE_LABEL.test(words.replace(new RegExp(LICENSE_LABEL.source, 'gi'), ' '));
}
function step(el) {
  const kind = kindOf(el);
  if (!kind) return null;
  const sensitive = privateBox(el);
  let value = '';
  if (!sensitive) {
    if (kind === 'select') value = el.selectedOptions[0]?.textContent || el.value;
    else if (kind === 'radio') value = labelOf(el) || el.value;
    else if (kind !== 'checkbox') value = el.value;
  }
  return {kind, selector:selectorOf(el), label:kind === 'radio' ? groupLabel(el) : labelOf(el), name:clip(el.name, 80), type:clip(el.type, 20),
    autocomplete:clip(el.autocomplete, 40), value:sensitive ? '' : clip(value, 180), checked:Boolean(el.checked), sensitive};
}
document.addEventListener('change', event => {
  if (!teaching || !(event.target instanceof Element) || !event.target.matches('input,select,textarea')) return;
  if (event.target.type === 'radio' && !event.target.checked) return;
  const item = step(event.target);
  if (item) ipcRenderer.send('pacifica:carrier-quote', {type:'step', step:item});
}, true);
// Dropdowns that aren't <select> (Alta and other new portals draw their own): a click on one of the list's
// options is the answer for the box that opened the list.
function pickerOf(option) {
  const list = option.closest('[role=listbox]');
  const owner = list?.id ? document.querySelector('[aria-controls~="' + CSS.escape(list.id) + '"],[aria-owns~="' + CSS.escape(list.id) + '"]') : null;
  return owner || (list && list.getAttribute('aria-labelledby') ? list : null) || option.closest('[role=combobox]') || list;
}
document.addEventListener('click', event => {
  if (!teaching || !(event.target instanceof Element)) return;
  const option = event.target.closest('[role=option]');
  if (!option) return;
  const box = pickerOf(option);
  if (!box) return;
  const label = labelOf(box);
  const sensitive = SENSITIVE_LABEL.test(label);
  ipcRenderer.send('pacifica:carrier-quote', {type:'step', step:{kind:'pick', selector:selectorOf(box), label, name:clip(box.getAttribute('name'), 80), type:'',
    autocomplete:'', value:sensitive ? '' : clip(option.textContent, 180), checked:false, sensitive}});
}, true);
document.addEventListener('click', event => {
  if (!teaching) return;
  const target = event.target instanceof Element ? event.target.closest('button,input[type=submit],input[type=button],a,[role=button]') : null;
  if (!target) return;
  const label = clip(target.textContent || target.getAttribute('value') || target.getAttribute('aria-label'), 80);
  if (SAFE_ADVANCE.test(label) && !COMMIT.test(label)) ipcRenderer.send('pacifica:carrier-quote', {type:'step', step:{kind:'click', selector:selectorOf(target), label}});
}, true);

// Premiums: "$1,234.56" next to words like premium / total / monthly. Only the keyword and amount are sent.
const MONEY = /\b(total premium|full term premium|policy premium|(?:6|six|12)[- ]?month premium|annual premium|monthly payment|down payment|pay in full|premium|total)\b[^$\n]{0,40}\$\s?([\d,]+(?:\.\d{2})?)/gi;
let lastPremiums = '';
function premiums() {
  if (!document.body) return;
  const found = [];
  for (const m of (document.body.innerText || '').slice(0, 200000).matchAll(MONEY)) {
    found.push({label:m[1].toLowerCase(), amount:Number(m[2].replace(/,/g, ''))});
    if (found.length >= 12) break;
  }
  const key = JSON.stringify(found);
  if (!found.length || key === lastPremiums) return;
  lastPremiums = key;
  ipcRenderer.send('pacifica:carrier-quote', {type:'premiums', items:found});
}
let premiumTimer = 0, watchingPremiums = false;
const premiumObserver = new MutationObserver(() => { clearTimeout(premiumTimer); premiumTimer = setTimeout(premiums, 800); });
function watchPremiums(on) {
  if (on && !watchingPremiums && document.documentElement) { premiumObserver.observe(document.documentElement, {childList:true, subtree:true, characterData:true}); watchingPremiums = true; premiums(); }
  if (!on && watchingPremiums) { premiumObserver.disconnect(); watchingPremiums = false; }
}
ipcRenderer.on('pacifica:carrier-teach', (_event, value) => { teaching = Boolean(value?.on); if (!teaching) { fillGeneration++; clearTimeout(premiumTimer); } lastPremiums = ''; watchPremiums(teaching); });

function numbers(value) {
  return [...String(value || '').matchAll(/(\d[\d,]*)(?:\.\d+)?\s*(k)?/gi)].map(([, n, k]) => Number(n.replace(/,/g, '')) * (k ? 1000 : 1));
}
function sameChoice(a, b, key) {
  const x = numbers(a), y = numbers(b);
  const compact = (v, label) => v > 0 && v < 1000 && !String(label).includes('$') &&
    (x.length === 2 || key === 'propertyDamage') ? v * 1000 : v;
  return x.length > 0 && x.length === y.length && x.every((v, i) => v === y[i] || compact(v,a) === compact(y[i],b));
}
const same = (a, b) => clip(a, 180).toLowerCase() === clip(b, 180).toLowerCase();
function uniqueOption(options, item, label) {
  const enabled = [...options].filter(o => !o.disabled && o.getAttribute('aria-disabled') !== 'true');
  const answers = [item.value, ...(Array.isArray(item.also) ? item.also : [])].filter(Boolean);
  // Use visible labels first. An opaque option id is never a coverage amount.
  const exact = enabled.filter(o => answers.some(answer => same(label(o),answer)));
  if (exact.length) return exact.length === 1 ? exact[0] : null;
  const matches = enabled.filter(o => sameChoice(label(o),item.value,item.key) ||
    (!numbers(item.value).length && answers.some(answer => same(label(o).replace(/^\s*[A-Za-z]\s*[-–:]\s*/,''),answer))));
  return matches.length === 1 ? matches[0] : null;
}
function fieldMatches(el, item) {
  if (!el || !shown(el)) return false;
  if (item.kind !== 'pick' && kindOf(el) !== item.kind) return false;
  if (item.label && !same(item.kind === 'radio' ? groupLabel(el) : labelOf(el), item.label)) return false;
  return item.key === 'licenseNumber' ? licenseBox(el) : !privateBox(el);
}
function setValue(el, value) {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
  el.dispatchEvent(new Event('input', {bubbles:true}));
  el.dispatchEvent(new Event('change', {bubbles:true}));
}
// A drawn dropdown: open it, then press the option with the learned text. Never one already answered.
function pickOne(item) {
  const generation = fillGeneration, locationBefore = location.href;
  const el = find(item.selector);
  if (!fieldMatches(el, item) || SENSITIVE_LABEL.test(labelOf(el))) return false;
  const current = clip(el.value ?? el.getAttribute('aria-valuetext') ?? '', 180);
  if (current && !/^(?:select|choose|--|please)/i.test(current)) return false;
  el.click();
  setTimeout(() => {
    if (generation !== fillGeneration || locationBefore !== location.href) return;
    const list = el.getAttribute('aria-controls') || el.getAttribute('aria-owns');
    const root = list && document.getElementById(list.split(/\s+/)[0]);
    if (!root || find(item.selector) !== el || !fieldMatches(el, item)) return;
    const option = uniqueOption([...root.querySelectorAll('[role=option]')].filter(shown), item, o => o.textContent);
    if (option) option.click();
  }, 300);
  return true;
}
function fillOne(item) {
  const el = find(item.selector);
  if (!fieldMatches(el, item)) return false;
  if (item.kind === 'pick') return pickOne(item);
  if (item.kind === 'select' && el instanceof HTMLSelectElement) {
    if (el.selectedIndex > 0 && el.value) return false; // owner already chose
    const option = uniqueOption(el.options, item, o => o.textContent);
    if (!option) return false;
    setValue(el, option.value);
    return true;
  }
  if (item.kind === 'radio') {
    const group = el.name ? [...document.querySelectorAll('input[type=radio][name="' + CSS.escape(el.name) + '"]')] : [el];
    if (group.some(r => r.checked)) return false;
    const pick = uniqueOption(group, item, labelOf);
    if (!pick) return false;
    pick.click();
    return true;
  }
  if (item.kind === 'checkbox') {
    const want = item.value === 'checked';
    if (el.checked === want) return false;
    el.click();
    return true;
  }
  if (el.value) return false; // never overwrite what's there
  setValue(el, item.value);
  return true;
}
function unknownBoxes(known) {
  const out = [];
  for (const el of document.querySelectorAll('input,select,textarea')) {
    const kind = kindOf(el);
    if (!kind || !shown(el) || (privateBox(el) && !licenseBox(el)) || el.type === 'hidden') continue;
    const selector = selectorOf(el);
    if (known.has(selector)) continue;
    if (kind === 'radio' ? [...document.querySelectorAll('input[type=radio][name="' + CSS.escape(el.name) + '"]')].some(r => r.checked) : kind === 'checkbox' ? true : el.value) continue;
    if (kind === 'radio' && out.some(u => u.name && u.name === el.name)) continue;
    const label = kind === 'radio' ? groupLabel(el) : labelOf(el);
    if (!label) continue;
    const options = kind === 'select' ? [...el.options].map(o => clip(o.textContent, 80)).filter(Boolean).slice(0, 30)
      : kind === 'radio' ? [...document.querySelectorAll('input[type=radio][name="' + CSS.escape(el.name) + '"]')].map(r => labelOf(r)).slice(0, 30) : [];
    const required = Boolean(el.required || el.getAttribute('aria-required') === 'true' || /\*\s*$/.test(label));
    out.push({selector, label, kind, options, required, name:el.name});
    if (out.length >= 25) break;
  }
  return out.map(item => ({selector:item.selector, label:item.label, kind:item.kind, options:item.options, required:item.required}));
}
// ---- A quote run the owner asked Cove for (2026-12-22) ----
// Until now a page Cove had never seen was filled and then left there: only a learned button was ever pressed.
// In a run Cove uses the page's own Next / Continue / Get quote button (same SAFE_ADVANCE and COMMIT rules), and
// "New quote" once, to leave the portal's home page. It stops for the owner when the portal marks an empty box as
// required, and when the page says that pressing the button agrees to or certifies something.
const START = /^\s*(?:(?:start|begin)\s*(?:a\s*)?(?:new\s*)?quote|new\s*quote|quote\s*now)\b/i;
const AGREEMENT = /\bby\s+(?:click|press|select|continu|proceed|submit)[^.]{0,160}\b(?:agree|certif|attest|acknowledge|authori[sz]e|consent|confirm)/i;
const buttonLabel = el => clip(el.textContent || el.getAttribute('value') || el.getAttribute('aria-label'), 80);
function nextButton(canStart) {
  const buttons = [...document.querySelectorAll('button,input[type=submit],input[type=button],a,[role=button]')].filter(visible)
    .filter(el => SAFE_ADVANCE.test(buttonLabel(el)) && !COMMIT.test(buttonLabel(el)));
  const forward = buttons.filter(el => !START.test(buttonLabel(el)));
  if (forward.length) return forward.length === 1 ? forward[0] : null;
  return canStart && buttons.length === 1 ? buttons[0] : null;
}
// Only the words around the button count: a site-wide "by using this site you agree" footer isn't about this page.
function agreesTo(button) {
  let near = '';
  for (let box = button.parentElement, up = 0; box && box !== document.body && up < 4; box = box.parentElement, up++) {
    const words = clip(box.innerText ?? box.textContent, 1600);
    if (words.length > 1500) break;
    near = words;
  }
  return AGREEMENT.test(near);
}
// Labels of the boxes the portal wants before it goes on. Never what is typed in them.
function neededBoxes(onlyInvalid) {
  const out = [];
  for (const el of document.querySelectorAll('input,select,textarea,[role=combobox]')) {
    if (!shown(el) || /^(?:hidden|submit|button|image|reset)$/i.test(el.type || '')) continue;
    const invalid = el.getAttribute('aria-invalid') === 'true';
    const label = el.type === 'radio' ? groupLabel(el) : labelOf(el);
    const must = el.required || el.getAttribute('aria-required') === 'true' || /\*\s*$/.test(label);
    const group = el.type === 'radio' && el.name ? [...document.querySelectorAll('input[type=radio][name="' + CSS.escape(el.name) + '"]')] : null;
    const empty = group ? !group.some(r => r.checked) : el.type === 'checkbox' ? !el.checked :
      'value' in el && typeof el.value === 'string' ? !el.value.trim() : !clip(el.textContent, 5) || /^(?:select|choose|--|please)/i.test(clip(el.textContent, 40));
    if (!(invalid || (!onlyInvalid && must && empty)) || out.includes(label)) continue;
    out.push(label || 'Required field');
    if (out.length >= 8) break;
  }
  return out;
}
const outline = () => location.href + '|' + [...document.querySelectorAll('input,select,textarea,[role=combobox],h1,h2')].filter(shown)
  .map(el => /^H/.test(el.tagName) ? clip(el.textContent, 60) : selectorOf(el)).join('|');
function press(button, current) {
  const before = outline();
  if (!current()) return;
  button.click();
  {
    // Still this document after a while: the portal drew the next step in place, or refused this one.
    let looks = 0;
    const look = () => {
      if (!current()) return;
      const invalid = neededBoxes(true);
      if (invalid.length) ipcRenderer.send('pacifica:carrier-quote', {type:'pressed', outcome:'refused', needed:invalid});
      else if (outline() !== before) ipcRenderer.send('pacifica:carrier-quote', {type:'pressed', outcome:'moved'});
      else if (++looks < 8) setTimeout(look, 1500);
      else ipcRenderer.send('pacifica:carrier-quote', {type:'pressed', outcome:'refused', needed:neededBoxes(false)});
    };
    setTimeout(look, 1500);
  }
}
// A box of the plan that already has an answer on the page.
function answered(item) {
  const el = item && typeof item.selector === 'string' ? find(item.selector) : null;
  if (!el || item.kind === 'checkbox') return false;
  if (item.kind === 'pick') { const current = clip(el.value ?? el.getAttribute('aria-valuetext') ?? '', 180); return Boolean(current) && !/^(?:select|choose|--|please)/i.test(current); }
  if (el instanceof HTMLSelectElement) return el.selectedIndex > 0 && Boolean(el.value);
  if (item.kind === 'radio') return el.name ? [...document.querySelectorAll('input[type=radio][name="' + CSS.escape(el.name) + '"]')].some(r => r.checked) : el.checked;
  return Boolean(el.value);
}
function verified(item) {
  const el = find(item.selector);
  if (!fieldMatches(el, item)) return false;
  if (item.kind === 'select') return Boolean(el.value) && uniqueOption(el.options, item, o => o.textContent) === el.selectedOptions[0];
  if (item.kind === 'radio') {
    const group = el.name ? document.querySelectorAll('input[type=radio][name="' + CSS.escape(el.name) + '"]') : [el];
    return Boolean(uniqueOption(group, item, labelOf)?.checked);
  }
  if (item.kind === 'checkbox') return el.checked === (item.value === 'checked');
  if (item.kind === 'pick') return same(el.value || el.getAttribute('aria-valuetext'), item.value);
  return el.value === item.value;
}
let fillGeneration = 0;
ipcRenderer.on('pacifica:carrier-quote-fill', (_event, plan) => {
  const items = Array.isArray(plan?.fields) ? plan.fields : [];
  const generation = ++fillGeneration, url = location.href, deadline = Date.now() + 2500;
  const current = () => generation === fillGeneration && location.href === url;
  const signInPage = () => Boolean(fields().password) || codePage() ||
    Boolean(document.querySelector('input[autocomplete=username]')) ||
    /\b(?:sign\s*in|log\s*in)\b/i.test(document.querySelector('h1,h2')?.textContent || '');
  function run() {
    if (!current()) return;
    if (signInPage()) {
      ipcRenderer.send('pacifica:carrier-quote', {type:'filled', filled:0, unknown:[], advanced:false, signIn:true, waiting:false});
      return;
    }
    if (Date.now() < deadline && items.some(item => !find(item.selector))) return setTimeout(run, 75);
    let filled = 0;
    // Cove filling by itself (no button pressed): a page someone already started is only topped up. Checkboxes there
    // are left alone, because a box that isn't ticked may be the owner's answer.
    const fresh = !plan?.background || !items.some(answered);
    for (const item of items) {
      if (!item || typeof item.selector !== 'string' || typeof item.value !== 'string') continue;
      if (!fresh && item.kind === 'checkbox') continue;
      if (!current()) return;
      if (fillOne(item)) filled++;
    }
    const candidate = () => {
      const canStart = Boolean(plan?.run && plan.start && !items.length);
      const button = plan?.advance ? find(plan.advance.selector) : plan?.run ? nextButton(canStart) : null;
      if (!button || !visible(button) || plan.background) return null;
      const label = buttonLabel(button);
      if (!SAFE_ADVANCE.test(label) || COMMIT.test(label) || (START.test(label) && !canStart)) return null;
      return plan.advance && !same(label,plan.advance.label) ? null : button;
    };
    const initial = candidate(), initialLabel = initial && buttonLabel(initial);
    function check() {
      if (!current()) return;
      const pending = items.filter(item => !verified(item)).length;
      if (pending && items.some(i => i.kind === 'pick') && Date.now() < deadline) return setTimeout(check, 75);
      const known = new Set(items.map(item => item.selector));
      const signIn = signInPage();
      const unknown = signIn ? [] : unknownBoxes(known);
      const waiting = Boolean(!pending && unknown.length && !plan?.settled);
      const needed = waiting ? [] : neededBoxes(false);
      const button = candidate();
      const agreement = Boolean(button && agreesTo(button));
      const advanced = Boolean(button && button === initial && buttonLabel(button) === initialLabel &&
        !pending && !waiting && !signIn && !agreement && !needed.length);
      ipcRenderer.send('pacifica:carrier-quote', {type:'filled', filled, unknown, advanced, pending,
        started:advanced && START.test(initialLabel), waiting, needed, signIn, agreement});
      if (!pending && !waiting && !signIn && !advanced) watchPremiums(true);
      if (advanced) {
        // Revalidate after the portal redraws, immediately before the single allowed click.
        const commit = () => {
          if (!current()) return;
          if (candidate() !== initial || initialLabel !== buttonLabel(initial) || signInPage() ||
              agreesTo(initial) || neededBoxes(false).length || !items.every(verified) ||
              unknownBoxes(known).some(u => !unknown.some(prev => prev.selector === u.selector && prev.label === u.label))) {
            ipcRenderer.send('pacifica:carrier-quote', {type:'filled',filled:0,unknown:[],pending:1,advanced:false,waiting:false});
            return;
          }
          if (plan.run) press(initial,current);
          else initial.click();
        };
        setTimeout(commit, 250);
      }
    }
    setTimeout(check, 150);
  }
  setTimeout(run, 80);
});
