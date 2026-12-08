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
