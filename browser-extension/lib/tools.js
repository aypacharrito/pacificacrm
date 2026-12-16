/* Pacifica for Chrome: the tools Cove can use in David's tabs, and the safety rules they share.
 * Pure data and functions only, so the service worker, the page scripts and the tests use the same code.
 * Every tool is listed as read-only to the model loop; the extension itself asks David before Cove acts on a
 * site, and again before anything that submits, pays, signs, binds or sends (see `needsApproval`). */

export const VERSION = '1.0.2';

/** Pacifica pages that may talk to the extension (the content script only runs there). https only: a page on this
 * computer (localhost: any dev server, or malware's local web page) must never be able to drive Cove in David's Chrome.
 * Exact hosts only, no wildcard: a forgotten or taken-over subdomain (a dangling DNS record pointing at a deleted
 * preview or a hosting account someone else can claim) must not get Cove's reach into every signed-in tab. */
export const PACIFICA_ORIGINS = [/^https:\/\/(www\.|app\.)?pacificacrm\.com$/];
export const isPacificaOrigin = origin => PACIFICA_ORIGINS.some(pattern => pattern.test(String(origin || '')));

/** Buttons and keys that commit something. They always need David's OK, even on an allowed site. */
export const COMMIT_SOURCE = String.raw`\b(submit|send|pay|payment|purchase|buy|place (my )?order|order now|checkout|check out|confirm|bind|sign(?! ?(in|up|out|on)\b)( and submit)?|e-?sign|issue( the)? policy|finali[sz]e|book( now)?|schedule( it)?|apply( now)?|i agree|agree|accept|authori[sz]e|delete|remove|cancel( my| the)? (policy|account|subscription)|transfer|enroll|activate|publish|post)\b`;
export const isCommitText = text => new RegExp(COMMIT_SOURCE, 'i').test(String(text || ''));

/** Fields Cove never reads or types into: David types these himself. */
export const SENSITIVE_SOURCE = String.raw`(pass(word|code|phrase)?|ssn|social security|social sec|tax ?id|\bitin\b|\bein\b|card ?number|credit card|debit card|cc-?num|cvv|cvc|security code|routing|account ?number|bank|\bpin\b|one-time|otp|2fa|verification code)`;
export const isSensitiveText = text => new RegExp(SENSITIVE_SOURCE, 'i').test(String(text || ''));

/** Tabs Cove may see: normal web pages only, never Pacifica itself, browser pages or the Web Store. */
export function usableUrl(url) {
  try {
    const parsed = new URL(String(url));
    if (!/^https?:$/.test(parsed.protocol) || parsed.username || parsed.password) return false;
    if (isPacificaOrigin(parsed.origin)) return false;
    if (/^(chrome|chromewebstore)\.google\.com$/.test(parsed.hostname) && /webstore|extensions/.test(parsed.pathname + parsed.hostname)) return false;
    return true;
  } catch { return false; }
}

/** Where Cove may open or send a tab: public web addresses only. */
export function safeNavigation(url) {
  try {
    const parsed = new URL(String(url).trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username || parsed.password || isPacificaOrigin(parsed.origin)) return null;
    return parsed.href;
  } catch { return null; }
}

export const siteOf = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };

const tabArg = {tab_id: {type: 'integer', description: 'The tab, from list_tabs. Leave out for the tab David is looking at.'}};
const elementArg = {element: {type: 'integer', description: 'The element number from read_page or find.'}};
const tool = (name, title, description, properties = {}, required = []) =>
  ({name, title, description, inputSchema: {type: 'object', properties, required}, annotations: {readOnlyHint: true}});

/** The tools as Cove's model sees them. */
export const TOOL_DEFS = [
  tool('list_tabs', 'List tabs', 'Lists David’s open Chrome tabs (title, address, which one is active). Pacifica and browser pages are left out.'),
  tool('read_page', 'Read a page', 'Reads a tab: its title, address, visible text and the numbered buttons, links and form fields on it. Read again after anything changes the page.', tabArg),
  tool('find', 'Find on a page', 'Finds buttons, links and fields on a tab whose label or text contains the words.', {...tabArg, text: {type: 'string'}}, ['text']),
  tool('scroll', 'Scroll', 'Scrolls a tab up or down one screen, then returns what is newly visible.', {...tabArg, direction: {type: 'string', enum: ['up', 'down']}}, ['direction']),
  tool('switch_tab', 'Show a tab', 'Brings a tab to the front so David can see it.', {tab_id: {type: 'integer'}}, ['tab_id']),
  tool('open_tab', 'Open a tab', 'Opens a web address in a new tab. David approves the site first.', {url: {type: 'string'}}, ['url']),
  tool('navigate', 'Go to an address', 'Sends a tab to a web address, or back. David approves the site first.', {...tabArg, url: {type: 'string', description: 'An https address, or "back".'}}, ['url']),
  tool('click', 'Click', 'Clicks a numbered element. Buttons that submit, pay, sign, bind, book or send need David’s OK every time.', {...tabArg, ...elementArg}, ['element']),
  tool('type', 'Type', 'Types text into a numbered field (replacing what is there). Password, SSN, card and bank fields are refused: David types those.', {...tabArg, ...elementArg, text: {type: 'string'}}, ['element', 'text']),
  tool('select_option', 'Choose an option', 'Chooses an option in a numbered dropdown, by its visible text.', {...tabArg, ...elementArg, option: {type: 'string'}}, ['element', 'option']),
  tool('sign_in', 'Sign in', 'Signs in to the site in a tab with the username and password David saved in the extension’s vault. You never see the password. If nothing is saved for the site, or a code or CAPTCHA appears, David does that step.', tabArg),
  tool('press_key', 'Press a key', 'Presses Enter, Tab or Escape in a tab (on a numbered field if given). Enter in a form counts as submitting it.', {...tabArg, element: {type: 'integer'}, key: {type: 'string', enum: ['Enter', 'Tab', 'Escape']}}, ['key']),
];

export const READ_TOOLS = new Set(['list_tabs', 'read_page', 'find', 'scroll', 'switch_tab']);

/**
 * Should David approve this action first? On a trusted site with hands-off on, never. `allowed` is the set of sites he already allowed for this request.
 * Returns null (go ahead), or {kind: 'site' | 'commit', site, text} for the approval card.
 */
export function needsApproval(name, {site, element, confirmed, approvedSite}, allowed, trusted = new Set(), handsOff = false) {
  if (READ_TOOLS.has(name)) return null;
  // Hands-off (David's choice): on a trusted site nothing is asked, not even submit, bind or pay.
  if (trusted.has(site) && handsOff) return null;
  if (element?.commit && !confirmed) return {kind: 'commit', site, text: element.label || 'this button'};
  if (trusted.has(site)) return null;
  if (!allowed.has(site) && approvedSite !== site) return {kind: 'site', site, text: ''};
  return null;
}

export const ACTIVITY_LIMIT = 40;

/** A trusted site matches itself and its subdomains (trusting progressive.com covers autoinsurance1.progressive.com). */
export function trustedSet(list, site) {
  const sites = new Set(list);
  for (const entry of list) if (site && site.endsWith('.' + entry)) sites.add(site);
  return sites;
}

/** Vault entries: one sign-in per site. Only the extension reads the password; Cove gets the site and a masked user. */
export const maskUser = user => { const text = String(user || ''); const [name, domain] = text.split('@'); return name.slice(0, 2) + '•••' + (domain ? '@' + domain : ''); };
export function cleanSite(value) {
  const text = String(value || '').trim().toLowerCase();
  try { return siteOf(/^https?:\/\//.test(text) ? text : 'https://' + text) || null; } catch { return null; }
}
