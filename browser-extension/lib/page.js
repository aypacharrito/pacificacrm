/* Functions the extension runs inside a tab with chrome.scripting.executeScript. Each one must stand alone (no
 * imports, no outside variables): Chrome copies the function's source into the page. They only read what is
 * visible, never password/SSN/card values, cookies or storage. */

/** Visible text plus numbered buttons, links and fields. Numbers stay on the elements until the page changes. */
export function snapshotPage(commitSource, sensitiveSource, maxText, maxElements) {
  const commit = new RegExp(commitSource, 'i'), sensitive = new RegExp(sensitiveSource, 'i');
  const visible = el => { const box = el.getBoundingClientRect(); const style = getComputedStyle(el);
    return box.width > 0 && box.height > 0 && style.visibility !== 'hidden' && style.display !== 'none' && !el.closest('[aria-hidden="true"]'); };
  const clean = value => String(value || '').replace(/\s+/g, ' ').trim();
  const labelOf = el => {
    const byId = el.getAttribute('aria-labelledby')?.split(/\s+/).map(id => document.getElementById(id)?.innerText || '').join(' ');
    const labels = el.labels ? Array.from(el.labels).map(label => label.innerText).join(' ') : '';
    return clean(el.getAttribute('aria-label') || byId || labels || el.getAttribute('placeholder') || (el.tagName === 'INPUT' && ['submit', 'button'].includes(el.type) ? el.value : '') ||
      el.innerText || el.getAttribute('title') || el.getAttribute('alt') || el.getAttribute('name') || '').slice(0, 120);
  };
  // Text first (the same walk as Pacifica's page panel).
  const parts = []; let total = 0;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node && total < maxText; node = walker.nextNode()) {
    const el = node.parentElement;
    if (!el || el.closest('script,style,noscript,input,textarea,select,[contenteditable],[aria-hidden="true"]')) continue;
    const text = clean(node.textContent);
    if (!text || !el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') continue;
    parts.push(text); total += text.length + 1;
  }
  const selector = 'a[href],button,input:not([type=hidden]),select,textarea,[role=button],[role=link],[role=checkbox],[role=radio],[role=tab],[role=option],[role=menuitem],[role=combobox],[role=switch],[contenteditable=""],[contenteditable=true],summary';
  document.querySelectorAll('[data-pacifica-id]').forEach(el => el.removeAttribute('data-pacifica-id'));
  const elements = [];
  for (const el of document.querySelectorAll(selector)) {
    if (elements.length >= maxElements) break;
    if (!visible(el)) continue;
    const id = elements.length + 1;
    el.setAttribute('data-pacifica-id', String(id));
    const tag = el.tagName.toLowerCase(), type = (el.getAttribute('type') || '').toLowerCase(), label = labelOf(el);
    const hint = [label, el.getAttribute('name'), el.id, el.getAttribute('autocomplete')].join(' ');
    const isSensitive = type === 'password' || /^cc-|one-time-code/.test(el.getAttribute('autocomplete') || '') || ((tag === 'input' || tag === 'textarea') && sensitive.test(hint));
    const field = tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
    const row = {id, kind: tag === 'a' ? 'link' : tag === 'select' ? 'dropdown' : field ? (type === 'checkbox' || type === 'radio' ? type : 'field') : 'button', label};
    if (type && type !== 'text') row.type = type;
    if (isSensitive) row.sensitive = true;
    else if (tag === 'select') { row.value = clean(el.selectedOptions?.[0]?.text); row.options = Array.from(el.options).slice(0, 25).map(option => clean(option.text)); }
    else if (type === 'checkbox' || type === 'radio') row.checked = el.checked;
    else if (field) row.value = clean(el.isContentEditable ? el.innerText : el.value).slice(0, 200);
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') row.disabled = true;
    const isButton = !field || type === 'submit' || type === 'button';
    if (isButton && (type === 'submit' || commit.test(label))) row.commit = true;
    if (tag === 'a') { try { row.href = new URL(el.href).href.slice(0, 200); } catch { /* not a link */ } }
    elements.push(row);
  }
  return {title: document.title.slice(0, 180), url: location.href, text: parts.join('\n').slice(0, maxText), elements};
}

/** One element's facts, for the approval check before acting. */
export function describeElement(id, commitSource) {
  const el = document.querySelector(`[data-pacifica-id="${Number(id)}"]`);
  if (!el) return null;
  const type = (el.getAttribute('type') || '').toLowerCase();
  const isField = /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
  const label = String(el.getAttribute('aria-label') || (el.labels?.length ? Array.from(el.labels).map(item => item.innerText).join(' ') : '') || el.getAttribute('placeholder') ||
    (isField ? (type === 'submit' || type === 'button' ? el.value : '') : el.innerText) || el.getAttribute('title') || el.getAttribute('name') || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const field = /^(input|textarea|select)$/i.test(el.tagName) && type !== 'submit' && type !== 'button';
  return {label, commit: !field && (type === 'submit' || new RegExp(commitSource, 'i').test(label)), inForm: Boolean(el.closest('form')),
    formCommit: Boolean(el.closest('form')?.querySelector('[type=submit],button:not([type=button])'))};
}

/** Click, type, choose or press a key on a numbered element. Returns what happened in plain words. */
export function actOnPage(action, id, value, sensitiveSource) {
  const sensitive = new RegExp(sensitiveSource, 'i');
  const el = id ? document.querySelector(`[data-pacifica-id="${Number(id)}"]`) : document.activeElement;
  if (id && !el) return {ok: false, error: 'That element is gone. Read the page again.'};
  if (el?.scrollIntoView) el.scrollIntoView({block: 'center', inline: 'nearest'});
  const isField = /^(INPUT|TEXTAREA|SELECT)$/.test(el?.tagName || '');
  const label = String(el?.getAttribute?.('aria-label') || (el?.labels?.length ? Array.from(el.labels).map(item => item.innerText).join(' ') : '') || el?.getAttribute?.('placeholder') ||
    (isField ? '' : el?.innerText) || (el?.type === 'submit' ? el.value : '') || el?.getAttribute?.('title') || el?.getAttribute?.('name') || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (action === 'click') {
    if (el.disabled) return {ok: false, error: `“${label}” is disabled.`};
    el.focus?.(); el.click(); return {ok: true, did: `Clicked “${label}”.`};
  }
  if (action === 'type') {
    const hint = [label, el.getAttribute('name'), el.id, el.getAttribute('autocomplete'), el.getAttribute('type')].join(' ');
    if (el.getAttribute('type') === 'password' || /^cc-|one-time-code/.test(el.getAttribute('autocomplete') || '') || sensitive.test(hint))
      return {ok: false, error: 'That is a password, SSN, card or bank field. David types it himself.'};
    el.focus();
    if (el.isContentEditable) { el.textContent = value; el.dispatchEvent(new InputEvent('input', {bubbles: true})); return {ok: true, did: `Typed into “${label}”.`}; }
    if (!/^(INPUT|TEXTAREA)$/.test(el.tagName)) return {ok: false, error: 'That isn’t a text field.'};
    const setter = Object.getOwnPropertyDescriptor(el.tagName === 'INPUT' ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype, 'value').set;
    setter.call(el, value);
    el.dispatchEvent(new Event('input', {bubbles: true})); el.dispatchEvent(new Event('change', {bubbles: true}));
    return {ok: true, did: `Typed into “${label}”.`};
  }
  if (action === 'select') {
    if (el.tagName !== 'SELECT') return {ok: false, error: 'That isn’t a dropdown. Click it and read the page for its options.'};
    const want = String(value).toLowerCase().trim();
    const option = Array.from(el.options).find(item => item.text.trim().toLowerCase() === want) || Array.from(el.options).find(item => item.text.toLowerCase().includes(want) || item.value.toLowerCase() === want);
    if (!option) return {ok: false, error: `No option “${value}”. Options: ${Array.from(el.options).slice(0, 20).map(item => item.text.trim()).join(', ')}`};
    el.value = option.value; el.dispatchEvent(new Event('input', {bubbles: true})); el.dispatchEvent(new Event('change', {bubbles: true}));
    return {ok: true, did: `Chose “${option.text.trim()}” in “${label}”.`};
  }
  if (action === 'key') {
    const target = el || document.body;
    for (const type of ['keydown', 'keypress', 'keyup']) target.dispatchEvent(new KeyboardEvent(type, {key: value, code: value, bubbles: true, cancelable: true}));
    if (value === 'Enter' && target.form) { if (target.form.requestSubmit) target.form.requestSubmit(); else target.form.submit(); }
    if (value === 'Tab') { const all = Array.from(document.querySelectorAll('input,select,textarea,button,a[href]')); const next = all[all.indexOf(target) + 1]; next?.focus(); }
    return {ok: true, did: `Pressed ${value}.`};
  }
  return {ok: false, error: 'Unknown action.'};
}

export function scrollPage(direction) {
  window.scrollBy({top: (direction === 'up' ? -1 : 1) * Math.round(innerHeight * 0.85), behavior: 'instant'});
  return {ok: true, top: Math.round(scrollY), height: document.documentElement.scrollHeight};
}

/** The glow around a tab while Cove works in it, with a Stop button (like Claude in Chrome). */
export function showOverlay(on, text) {
  const id = 'pacifica-cove-overlay';
  document.getElementById(id)?.remove();
  if (!on) return true;
  const host = document.createElement('div'); host.id = id;
  const root = host.attachShadow({mode: 'closed'});
  root.innerHTML = `<style>
    .glow{position:fixed;inset:0;pointer-events:none;z-index:2147483646;box-shadow:inset 0 0 0 3px #2f7bf5aa,inset 0 0 28px 6px #2f7bf533;border-radius:0;animation:p 2.4s ease-in-out infinite}
    @keyframes p{50%{box-shadow:inset 0 0 0 3px #2f7bf566,inset 0 0 18px 4px #2f7bf522}}
    .pill{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:2147483647;display:flex;align-items:center;gap:10px;padding:7px 8px 7px 14px;border-radius:999px;
      background:#111827ee;color:#fff;font:500 13px/1.2 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,sans-serif;box-shadow:0 8px 28px #0006;backdrop-filter:blur(12px)}
    .dot{width:8px;height:8px;border-radius:50%;background:#3b82f6;box-shadow:0 0 0 4px #3b82f633}
    button{border:0;border-radius:999px;padding:5px 12px;background:#ffffff1f;color:#fff;font:inherit;cursor:pointer}button:hover{background:#ffffff33}
  </style><div class="glow"></div><div class="pill" role="status"><span class="dot"></span><span></span><button type="button">Stop</button></div>`;
  root.querySelector('.pill span:nth-child(2)').textContent = text || 'Cove is working in this tab';
  root.querySelector('button').addEventListener('click', () => { try { chrome.runtime.sendMessage({type: 'stop'}); } catch { /* extension reloaded */ } host.remove(); });
  document.documentElement.appendChild(host);
  return true;
}

/** Fills a sign-in form with the vault's username and password and presses its button. Returns no secrets. */
export function fillSignIn(username, password, site) {
  // Checked inside the page, at the moment of filling: if the tab moved to another site (a redirect, a look-alike
  // domain, plain http) the password is never typed there.
  const host = location.hostname.toLowerCase().replace(/^www\./, '');
  if (location.protocol !== 'https:' || !site || !(host === site || host.endsWith('.' + site))) return {ok: false, error: `This tab is on ${host}, not ${site}. The saved sign-in was not filled.`};
  const visible = el => { const box = el.getBoundingClientRect(); return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  const pass = Array.from(document.querySelectorAll('input[type=password]')).find(visible);
  const setValue = (el, value) => {
    el.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', {bubbles: true})); el.dispatchEvent(new Event('change', {bubbles: true}));
  };
  const scope = pass?.form || document;
  const userField = Array.from(scope.querySelectorAll('input[type=email],input[type=text],input:not([type]),input[type=tel]')).filter(visible)
    .find(el => /user|email|login|id|account/i.test([el.name, el.id, el.autocomplete, el.placeholder, el.getAttribute('aria-label')].join(' '))) ||
    Array.from(scope.querySelectorAll('input[type=email],input[type=text],input:not([type])')).filter(visible)[0];
  if (!pass && !userField) return {ok: false, error: 'No sign-in form on this page.'};
  if (userField) setValue(userField, username);
  if (pass) setValue(pass, password);
  const button = Array.from(scope.querySelectorAll('button,input[type=submit],[role=button]')).filter(visible)
    .find(el => /sign ?in|log ?in|log ?on|continue|next|submit/i.test(el.innerText || el.value || el.getAttribute('aria-label') || ''));
  if (button) button.click(); else if (pass?.form?.requestSubmit) pass.form.requestSubmit();
  // Two-step sites ask for the username first, then show the password on the next page.
  return {ok: true, step: pass ? 'password' : 'username', pressed: Boolean(button)};
}

/** After a sign-in: still on a sign-in page, or asking for a code or CAPTCHA? */
export function signInState() {
  const text = document.body.innerText.slice(0, 6000);
  const visiblePassword = Array.from(document.querySelectorAll('input[type=password]')).some(el => el.getBoundingClientRect().width > 0);
  const captcha = Boolean(document.querySelector('iframe[src*="recaptcha"],iframe[src*="hcaptcha"],iframe[src*="turnstile"],[class*="captcha" i]')) || /captcha|i'?m not a robot/i.test(text);
  const code = /verification code|one-time|security code|enter the code|we sent (you )?a code|two-step|2-step|authenticator/i.test(text);
  const wrong = /incorrect|invalid (user|password|credentials)|doesn'?t match|try again|locked/i.test(text);
  return {visiblePassword, captcha, code, wrong, url: location.href, title: document.title};
}
