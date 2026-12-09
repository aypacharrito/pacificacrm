/* Pacifica for Chrome: the service worker. Cove (in a Pacifica tab) asks for tools through bridge.js; this runs them in
 * David's other tabs. Reading is free; acting on a site needs David's OK once per request, and anything that submits,
 * pays, signs, binds or sends needs it every time. Pause or Stop in the side panel ends everything at once. */
import {ACTIVITY_LIMIT, COMMIT_SOURCE, SENSITIVE_SOURCE, TOOL_DEFS, VERSION, isPacificaOrigin, needsApproval, safeNavigation, siteOf, usableUrl} from './lib/tools.js';
import {actOnPage, describeElement, scrollPage, showOverlay, snapshotPage} from './lib/page.js';

const local = chrome.storage.local, session = chrome.storage.session;
const settings = async () => ({enabled: true, log: [], ...(await local.get(['enabled', 'log']))});

chrome.runtime.onInstalled.addListener(() => { chrome.sidePanel?.setPanelBehavior?.({openPanelOnActionClick: true}).catch(() => undefined); });

async function remember(entry) {
  const {log} = await settings();
  await local.set({log: [{at: Date.now(), ...entry}, ...log].slice(0, ACTIVITY_LIMIT)});
}

async function sessionState(id) {
  const key = 's:' + id, value = (await session.get(key))[key];
  return {key, allowed: new Set(value?.allowed || []), stopped: Boolean(value?.stopped)};
}
async function saveSession(state, patch) {
  await session.set({[state.key]: {allowed: [...state.allowed], stopped: state.stopped, ...patch}});
}

/** The tab Cove means: the one asked for, or the last web tab David looked at (not Pacifica). */
async function targetTab(tabId) {
  if (Number.isInteger(tabId)) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab || tab.incognito || !usableUrl(tab.url)) throw Error('Cove can’t use that tab. Choose one from list_tabs.');
    return tab;
  }
  const tabs = (await chrome.tabs.query({})).filter(tab => !tab.incognito && usableUrl(tab.url));
  if (!tabs.length) throw Error('No web tabs are open. Open the page in Chrome first.');
  return tabs.sort((a, b) => Number(b.active && b.highlighted) - Number(a.active && a.highlighted) || (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
}

const run = async (tabId, func, args) => (await chrome.scripting.executeScript({target: {tabId}, func, args}))[0]?.result;
const waitForLoad = tabId => new Promise(resolve => {
  const done = () => { chrome.tabs.onUpdated.removeListener(listen); clearTimeout(timer); resolve(); };
  const listen = (id, change) => { if (id === tabId && change.status === 'complete') done(); };
  const timer = setTimeout(done, 8000);
  chrome.tabs.onUpdated.addListener(listen);
});
const overlayTimers = new Map();
async function glow(tabId) {
  await run(tabId, showOverlay, [true, 'Cove is working in this tab']).catch(() => undefined);
  clearTimeout(overlayTimers.get(tabId));
  overlayTimers.set(tabId, setTimeout(() => void run(tabId, showOverlay, [false, '']).catch(() => undefined), 7000));
}
const snapshot = tabId => run(tabId, snapshotPage, [COMMIT_SOURCE, SENSITIVE_SOURCE, 20000, 180]);
const result = (value, isError = false) => ({isError, structuredContent: value});

async function callTool(name, args, sessionId) {
  const {enabled} = await settings();
  if (!enabled) return result({error: 'David paused Cove in the Pacifica extension. Nothing was done.'}, true);
  const state = await sessionState(sessionId);
  if (state.stopped) return result({error: 'David pressed Stop. Nothing more was done.'}, true);
  if (!TOOL_DEFS.some(tool => tool.name === name)) return result({error: 'No tool named ' + name}, true);

  if (name === 'list_tabs') {
    const tabs = (await chrome.tabs.query({})).filter(tab => !tab.incognito && usableUrl(tab.url));
    return result({tabs: tabs.slice(0, 40).map(tab => ({tab_id: tab.id, title: (tab.title || '').slice(0, 120), url: tab.url.slice(0, 200), active: tab.active, window: tab.windowId}))});
  }
  if (name === 'open_tab') {
    const url = safeNavigation(args.url);
    if (!url) return result({error: 'Use a public web address (https://…).'}, true);
    const ask = needsApproval(name, {site: siteOf(url), approvedSite: args._approve === 'site' ? siteOf(url) : ''}, state.allowed);
    if (ask) return result({needsApproval: {...ask, action: `Open ${url}`}});
    state.allowed.add(siteOf(url)); await saveSession(state);
    const tab = await chrome.tabs.create({url, active: false});
    try { const group = await chrome.tabs.group({tabIds: [tab.id]}); await chrome.tabGroups.update(group, {title: 'Cove', color: 'blue'}); } catch { /* groups unavailable */ }
    await waitForLoad(tab.id); await glow(tab.id);
    await remember({site: siteOf(url), text: `Opened ${siteOf(url)}`});
    const fresh = await chrome.tabs.get(tab.id);
    return result({did: 'Opened a new tab in the Cove group.', tab_id: tab.id, title: fresh.title, url: fresh.url});
  }

  const tab = await targetTab(args.tab_id);
  const site = siteOf(tab.url);
  if (name === 'switch_tab') { await chrome.tabs.update(tab.id, {active: true}); await chrome.windows.update(tab.windowId, {focused: true}); return result({did: 'Showing ' + (tab.title || site)}); }
  if (name === 'read_page') { const page = await snapshot(tab.id); return result({tab_id: tab.id, ...page}); }
  if (name === 'find') {
    const page = await snapshot(tab.id), words = String(args.text || '').toLowerCase().split(/\s+/).filter(Boolean);
    const found = page.elements.filter(row => words.every(word => `${row.label} ${row.value || ''} ${row.href || ''}`.toLowerCase().includes(word)));
    return result({tab_id: tab.id, url: page.url, found: found.slice(0, 30)});
  }
  if (name === 'scroll') { const moved = await run(tab.id, scrollPage, [args.direction]); const page = await snapshot(tab.id); return result({tab_id: tab.id, ...moved, ...page}); }

  // Everything below acts on the page.
  let element = null;
  if (Number.isInteger(args.element)) {
    element = await run(tab.id, describeElement, [args.element, COMMIT_SOURCE]);
    if (!element) return result({error: 'That element number is gone. Read the page again.'}, true);
  }
  if (name === 'press_key' && args.key === 'Enter' && element?.formCommit) element = {...element, commit: true, label: element.label || 'Enter (submits the form)'};
  if (name === 'type' || name === 'select_option') element = element && {...element, commit: false};
  const target = name === 'navigate' && args.url !== 'back' ? safeNavigation(args.url) : null;
  if (name === 'navigate' && args.url !== 'back' && !target) return result({error: 'Use a public web address (https://…).'}, true);
  const approvalSite = target ? siteOf(target) : site;
  const ask = needsApproval(name, {site: approvalSite, element, confirmed: args._approve === 'commit', approvedSite: args._approve === 'site' ? approvalSite : ''}, state.allowed);
  if (ask) return result({needsApproval: {...ask, action: describe(name, args, element, target)}});
  if (!state.allowed.has(approvalSite)) { state.allowed.add(approvalSite); await saveSession(state); }

  await glow(tab.id);
  let outcome;
  if (name === 'navigate') {
    if (args.url === 'back') await chrome.tabs.goBack(tab.id); else await chrome.tabs.update(tab.id, {url: target});
    await waitForLoad(tab.id); outcome = {ok: true, did: args.url === 'back' ? 'Went back.' : 'Opened ' + target};
  } else {
    const action = {click: 'click', type: 'type', select_option: 'select', press_key: 'key'}[name];
    const value = name === 'type' ? String(args.text ?? '') : name === 'select_option' ? String(args.option ?? '') : name === 'press_key' ? args.key : '';
    outcome = await run(tab.id, actOnPage, [action, args.element, value, SENSITIVE_SOURCE]);
    if (outcome?.ok && (name === 'click' || name === 'press_key')) await new Promise(resolve => setTimeout(resolve, 900));
  }
  if (!outcome?.ok) return result({error: outcome?.error || 'That didn’t work on this page.'}, true);
  await remember({site, text: outcome.did, commit: Boolean(element?.commit)});
  await glow(tab.id).catch(() => undefined);
  const after = await chrome.tabs.get(tab.id);
  return result({did: outcome.did, tab_id: tab.id, title: after.title, url: after.url, next: 'Read the page again to see what changed.'});
}

function describe(name, args, element, target) {
  const label = element?.label ? `“${element.label}”` : 'an element';
  if (name === 'click') return 'Click ' + label;
  if (name === 'type') return `Type “${String(args.text || '').slice(0, 80)}” into ${label}`;
  if (name === 'select_option') return `Choose “${args.option}” in ${label}`;
  if (name === 'press_key') return `Press ${args.key}${element ? ' in ' + label : ''}`;
  if (name === 'navigate') return target ? 'Go to ' + target : 'Go back';
  return name;
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  (async () => {
    const fromPacifica = sender.tab && sender.origin && isPacificaOrigin(sender.origin);
    const fromExtension = sender.id === chrome.runtime.id && String(sender.url || '').startsWith(chrome.runtime.getURL('')); // the side panel
    if (message?.type === 'stop' && (fromPacifica || fromExtension || sender.tab)) {
      const all = await session.get(null);
      await session.set(Object.fromEntries(Object.entries(all).map(([key, value]) => [key, {...value, stopped: true}])));
      await remember({site: '', text: 'Stopped by David'});
      return {ok: true};
    }
    if (fromExtension && message?.type === 'panel') {
      const pacifica = (await chrome.tabs.query({})).filter(tab => { try { return isPacificaOrigin(new URL(tab.url).origin); } catch { return false; } });
      return {...await settings(), version: VERSION, connected: pacifica.length > 0, pacificaTab: pacifica[0]?.id ?? null};
    }
    if (fromExtension && message?.type === 'set-enabled') { await local.set({enabled: message.enabled === true}); return {ok: true}; }
    if (fromExtension && message?.type === 'clear-log') { await local.set({log: []}); return {ok: true}; }
    if (!fromPacifica) return {error: 'Only Pacifica can use this extension.'};
    if (message?.type === 'hello') { const {enabled} = await settings(); return {ok: true, version: VERSION, enabled}; }
    if (message?.type === 'tools') return {tools: TOOL_DEFS};
    if (message?.type === 'call') {
      const sessionId = /^[A-Za-z0-9-]{8,64}$/.test(String(message.session || '')) ? message.session : 'default';
      try { return await callTool(String(message.name || ''), message.args && typeof message.args === 'object' ? message.args : {}, sessionId); }
      catch (error) { return result({error: error instanceof Error ? error.message : 'That didn’t work.'}, true); }
    }
    return {error: 'Unknown request.'};
  })().then(reply, error => reply({error: String(error?.message || error)}));
  return true;
});
