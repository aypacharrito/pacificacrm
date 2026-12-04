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
  if (!shape || shape === announced) return;
  announced = shape;
  ipcRenderer.send('pacifica:carrier-login', {type:'form', user:Boolean(user), password:Boolean(password)});
}
let pending = 0;
const observer = new MutationObserver(() => { if (!pending) pending = setTimeout(() => { pending = 0; announce(); }, 250); });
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
ipcRenderer.on('pacifica:carrier-fill', (_event, login) => {
  const {user, password} = fields();
  put(user, login?.username);
  put(password, login?.password);
});
