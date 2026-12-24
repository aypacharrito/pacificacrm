import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import portals from './carrier-portals.json' with {type:'json'};
import {carrierFlow, cleanSite, guessName, placeOf} from './carrier-flows.mjs';
import {createMapper} from './quote-map.mjs';
import {pageBounds} from './connected-browser.mjs';
import {cleanLogin} from './carrier-sign-ins.mjs';
import {createQuoteCoach,pageKey} from './quote-lessons.mjs';
import {CarrierWatchError, WATCHED, checkNationalGeneral} from './carrier-watch.mjs';

export function carrierDestination(carrier, value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      carrier.domains.some(domain => url.hostname === domain || url.hostname.endsWith('.' + domain));
  } catch { return false; }
}

// The workspace can give a carrier a new address, or add a carrier (custom-…). Same rules as app/lib/carrier-portals.ts:
// https only, a real host name, no sign-in details or port. A new address outside the carrier's usual websites adds
// only that site for that carrier.
function portalUrl(value) {
  try {
    const url = new URL(String(value || '').slice(0, 500));
    const host = url.hostname.toLowerCase();
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ||
      /^[\d.]+$/.test(host) || /\.(?:local|localhost|internal)$/.test(host)) return '';
    url.hash = '';
    return url.href;
  } catch { return ''; }
}
export function siteOf(host) {
  const parts = host.toLowerCase().split('.');
  const keep = parts.length > 2 && parts.at(-2).length <= 3 && parts.at(-1).length === 2 ? 3 : 2;
  return parts.slice(-keep).join('.');
}
export function resolveCarrier(id, portal) {
  const base = portals.find(item => item.id === id);
  const requested = portal && typeof portal === 'object' ? portalUrl(portal.url) : '';
  // Old renderer versions and remembered startup lists may still send the former gateway.
  const url = id === 'national-general' && portal?.configured !== true && requested && siteOf(new URL(requested).hostname)==='firstconnectinsurance.com' ? '' : requested;
  if (base) {
    const sites = workspaceSites(portal);
    const extra = sites.length ? {sites} : {};
    if (!url || url === base.url) return {...base, usual:true, ...extra};
    const usual = carrierDestination(base, url);
    return {...base, url, domains:usual ? base.domains : [...base.domains, siteOf(new URL(url).hostname)], usual, ...extra};
  }
  const name = portal && typeof portal.name === 'string' ? portal.name.trim().slice(0, 60) : '';
  if (!/^custom-[a-z0-9-]{1,40}$/.test(String(id)) || !url || !name) return null;
  const sites = workspaceSites(portal);
  return {id, name, service:siteOf(new URL(url).hostname), url, domains:[siteOf(new URL(url).hostname)], aliases:[], usual:false, ...(sites.length ? {sites} : {})};
}
// Websites the workspace says a carrier's quote moves through (Settings can add them without a new app). Host names only.
function workspaceSites(portal) {
  const list = Array.isArray(portal?.sites) ? portal.sites.slice(0, 10) : [];
  return list.map(cleanSite).filter(Boolean).map(site => ({name:guessName(site), domains:[site]}));
}
// Saved passwords stay with the website they were typed on: a carrier's usual websites share one sign-in,
// and an address outside them (or a carrier the owner added) gets its own.
export function signInKey(scope, carrier) {
  // Legacy NatGen logins carried no provenance and might belong to the former gateway.
  // Preserve the browser session below, but never send ambiguous credentials to another site.
  if (carrier.id === 'national-general' && carrier.usual) {
    return createHash('sha256').update(JSON.stringify([scope,'custom-pacifica-natgen-direct','natgenagency.com'])).digest('hex');
  }
  return partitionKey(scope,carrier);
}
function partitionKey(scope, carrier) {
  const parts = carrier.usual ? [scope, carrier.id] : [scope, carrier.id, new URL(carrier.url).hostname];
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

// Carrier sites follow Pacifica's dark mode. Most carrier portals have no dark style of their own, so the page is
// inverted and pictures are inverted back (their colors stay right). Added per page, removed in light mode.
export const DARK_CSS = 'html{filter:invert(.92) hue-rotate(180deg)!important;background:#fff!important}' +
  'img,video,picture,canvas,svg image,[style*="background-image"]{filter:invert(1) hue-rotate(180deg)!important}';
const BACKGROUND = {dark:'#161618', light:'#ffffff'};
// Carrier sites draw Windows' wide grey scrollbar with arrows, which looked out of place inside Pacifica.
// One short pill like the rest of the app instead: 6 x 32 px whatever the page length, no track or arrows.
export const SCROLLBAR_CSS = '::-webkit-scrollbar{width:10px!important;height:10px!important;background:transparent!important}' +
  '::-webkit-scrollbar-track,::-webkit-scrollbar-corner,::-webkit-scrollbar-track-piece{background:transparent!important;border:0!important;box-shadow:none!important}' +
  '::-webkit-scrollbar-button{display:none!important;width:0!important;height:0!important}' +
  '::-webkit-scrollbar-thumb{min-height:36px!important;min-width:36px!important;border:2px solid transparent!important;border-radius:0!important;box-shadow:none!important;background:linear-gradient(rgb(128 128 128 / .65),rgb(128 128 128 / .65)) 50%/6px 32px no-repeat padding-box!important}' +
  '::-webkit-scrollbar-thumb:horizontal{background-size:32px 6px!important}';

// Carrier windows have no page capture or host bridge. Their only preload is
// carrier-preload.cjs (isolated world): it reports submitted sign-ins and fills saved ones.
const WARM_LIMIT = 6;
export const KEEP_WARM_MS = 10 * 60 * 1000;
const PENDING_USER_MS = 10 * 60 * 1000;
// Automatic sign-in: one press of the portal's button per step (username page, password page, home page's
// "Log in" link) in this window. A sign-in form that comes back after that means the saved password was refused,
// so Pacifica fills it and stops instead of trying again (repeated tries can lock a carrier account).
export const AUTO_RETRY_MS = 5 * 60 * 1000;
const BLOCKED = {
  captcha:name => name + ' wants you to confirm you’re not a robot. Finish that and press Sign in.',
  locked:name => name + ' says your account is locked. Pacifica won’t try to sign in again. Unlock it with ' + name + ', then sign in once yourself.',
  code:name => name + ' sent a verification code. Enter it to finish signing in.',
};
export function createCarrierTabs({getWindow, WebContentsView, session, onState, vault = null, preload = undefined, autoSignIn = true, memory = null, lessons = null,
  flows = null, exportDir = '', openPath = null, autoMapMs = 1500}) {
  const tabs = new Map();
  // Where a tab may go: the carrier's own websites, its flow (Farmers → Apex → Alta), the ones allowed from the tab.
  const flowFor = tab => carrierFlow(tab.carrier, {learned:[...(flows?.list(tab.carrier.id) || []), ...tab.sessionSites]});
  const onFlow = (tab, url) => placeOf(flowFor(tab), url);
  // The tab's frames on the carrier's flow. Portals like Alta draw parts of the quote in iframes.
  function framesOf(id, withMain) {
    const tab = tabs.get(id);
    const wc = tab?.view.webContents;
    if (!wc || wc.isDestroyed() || !wc.mainFrame) return [];
    const main = wc.mainFrame;
    if (!onFlow(tab, main.url).allowed) return [];
    const all = Array.isArray(main.framesInSubtree) ? main.framesInSubtree : [main];
    return all.filter(frame => (withMain || frame !== main) && !frame.detached && onFlow(tab, frame.url).allowed)
      .map(frame => { const place = onFlow(tab, frame.url); return {target:frame, page:pageKey(frame.url), hop:place.name, host:place.host}; });
  }
  const sendTo = (target, channel, value) => { if (!target || target.isDestroyed?.() || target.detached) return; try { target.send(channel, value); } catch { /* frame went away */ } };
  const coach = lessons ? createQuoteCoach({store:lessons, send:sendTo, frames:id => framesOf(id, false).map(f => f.target),
    onChange:id => { if (id === active) publish(); }}) : null;
  const mapper = lessons ? createMapper({store:lessons, frames:id => framesOf(id, true), run:(target, code) => target.executeJavaScript(code, true),
    back:id => { const wc = tabs.get(id)?.view.webContents; if (!wc || wc.isDestroyed() || !wc.navigationHistory.canGoBack()) return false; wc.navigationHistory.goBack(); return true; },
    onChange:(id, text) => { const tab = tabs.get(id); if (tab && text) tab.notice = text; if (id === active) publish(); }}) : null;
  const forgetting = new Set();
  let member = '', active = '';
  const current = () => tabs.get(active);
  function state() {
    const tab = current();
    const contents = tab?.view.webContents;
    const site = contents?.getURL() || tab?.carrier.url;
    const saved = tab && vault ? vault.get(tab.hash) : null;
    const place = tab && site ? onFlow(tab, site) : null;
    return {id:active, host:place?.allowed ? place.host : '', hop:place?.allowed ? place.name : '',
      ask:tab?.ask ? {host:tab.ask.host, site:tab.ask.site, name:tab.ask.name} : null,
      loading:Boolean(contents?.isLoading()), error:tab?.error || '', back:Boolean(contents?.navigationHistory.canGoBack()),
      saved:saved?.username || '', canSave:Boolean(vault?.available()), notice:tab?.notice || '',
      quote:tab && coach ? quoteStatus(active, tab.carrier.id) : null};
  }
  function quoteStatus(id, carrier) {
    const map = mapper.status(id, carrier);
    return {...coach.status(id, carrier), mapping:map.mapping, walking:map.walking, mapped:map.mapped, ...(map.mapping ? {message:map.message} : {})};
  }
  const publish = () => onState(state());
  function remove(id) {
    const tab = tabs.get(id);
    if (!tab) return;
    tabs.delete(id);
    clearTimeout(tab.mapTimer);
    releaseRun(tab);
    coach?.end(id);
    mapper?.end(id);
    if (active === id) active = '';
    const win = getWindow();
    if (win && !win.isDestroyed()) win.contentView.removeChildView(tab.view);
    if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close();
  }
  function reset() {
    if (checking) { checking.stopped = true; if (!checking.wc.isDestroyed()) checking.wc.close(); }
    for (const id of [...tabs.keys()]) remove(id);
    member = '';
    publish();
  }
  // Only a requested carrier run may keep Pacifica's timers running while minimized.
  // Electron shares this policy across this app window. Always restore its original value.
  function releaseRun(tab) {
    clearTimeout(tab.runTimer);
    const wc = tab.view.webContents;
    if (typeof tab.throttled === 'boolean' && !wc.isDestroyed()) wc.setBackgroundThrottling?.(tab.throttled);
    tab.throttled = undefined;
  }
  function beginRun(id,tab) {
    const wc = tab.view.webContents;
    tab.throttled = wc.getBackgroundThrottling?.();
    if (tab.throttled === true) wc.setBackgroundThrottling?.(false);
    tab.runTimer = setTimeout(() => {
      if (tabs.get(id) !== tab) return;
      stopWorksheet(id,tab);
      tab.notice = 'Quote paused after four minutes. Review this page before starting again.';
      publish();
    },240000);
    tab.runTimer.unref?.();
  }
  function stopWorksheet(id,tab) {
    releaseRun(tab);
    tab.run = null;
    tab.client = null;
    if (!coach) return;
    const wc = tab.view.webContents;
    if (coach.mode(id) === 'auto') coach.save(id);
    if (coach.mode(id)) tab.notice = coach.stop(id,wc);
  }
  function select(id, scope, portal) {
    const carrier = resolveCarrier(id, portal);
    if (!carrier || typeof scope !== 'string' || !scope || scope.length > 400) throw Error('Select a carrier in your workspace.');
    const win = getWindow();
    if (!win || win.isDestroyed()) throw Error('Open your workspace first.');
    if (scope !== member) { reset(); member = scope; }
    // The owner changed this carrier's address: open the new one.
    if (tabs.get(id) && tabs.get(id).carrier.url !== carrier.url) remove(id);
    const hash = signInKey(scope, carrier);
    if (forgetting.has(hash)) throw Error('Finishing sign-out. Try again shortly.');
    if (id !== active && current()) stopWorksheet(active,current());
    current()?.view.setVisible(false);
    active = id;
    if (!tabs.has(id)) open(id, carrier, hash, win);
    publish();
    return state();
  }
  function open(id, carrier, hash, win) {
    const partition = session.fromPartition('persist:pacifica-carrier-' + partitionKey(member,carrier));
    partition.setPermissionRequestHandler((_wc, _permission, reply) => reply(false));
    partition.setPermissionCheckHandler(() => false);
    // Dec pages, ID cards and other documents a portal sends as a download go straight to Downloads and open.
    if (!partition.pacificaDownloads && typeof partition.on === 'function') {
      partition.pacificaDownloads = true;
      partition.on('will-download', (_event, item) => saveDownload(item, hash));
    }
    // nodeIntegrationInSubFrames only runs the same sandboxed preload in iframes (Teach Cove and filling reach boxes
    // drawn in frames); it gives no page Node access. Sign-ins are still only filled in the top frame.
    // plugins: Chromium's built-in PDF viewer, so a dec page that opens as a PDF shows instead of an empty page.
    const view = new WebContentsView({webPreferences:{session:partition,preload,sandbox:true,contextIsolation:true,nodeIntegration:false,nodeIntegrationInSubFrames:true,webSecurity:true,webviewTag:false,plugins:true}});
    const tab = {carrier, view, partition, hash, error:'', notice:'', pendingUser:null, auto:{}, autoFailed:false, dark:false, darkCss:null, shown:false, used:false, loadedAt:Date.now(),
      ask:null, sessionSites:[]};
    tabs.set(id, tab);
    win.contentView.addChildView(view);
    view.setVisible(false);
    const wc = view.webContents;
    const notify = () => { if (current() === tab) publish(); };
    // Farmers' dashboard → Apex → Alta: any website on the carrier's flow opens right here. A website that isn't
    // on it yet stops once and asks the owner ("Allow for Farmers"); after that it is part of the flow.
    function block(event, url) {
      const destination = typeof url === 'string' ? url : (url?.url ?? event.url);
      const place = onFlow(tab, destination);
      if (place.allowed) return;
      event.preventDefault();
      if (place.host) askFor(tab, destination, place);
      else tab.error = 'This step needs another kind of page. Continue in your browser.';
      notify();
    }
    wc.on('will-navigate', block);
    wc.on('will-redirect', block);
    // New windows. Two kinds:
    //  - A document window on the portal's own website (Mercury's dec pages, ID cards, printable quotes, which
    //    often start as about:blank or a blob: and get their address from the portal's script): opens as its own
    //    small Pacifica window, signed in like the tab, with the PDF viewer. It only goes to websites on the flow.
    //  - "Start quote" in Apex opening Alta: the other website opens in this tab (with the form data it was sent
    //    with, for single sign-on hand-offs), and Back returns to where it came from.
    wc.setWindowOpenHandler(details => {
      const place = onFlow(tab, details?.url);
      if (documentWindow(tab, details)) return popupOptions(tab);
      if (place.allowed) {
        go(tab, details.url, details.postBody, details.referrer);
        tab.error = '';
        tab.notice = place.name && place.kind !== 'own' ? 'Opened ' + place.name + ' in this tab. Back returns to ' + carrier.name + '.' : '';
      } else if (place.host) askFor(tab, details.url, place, details.postBody, details.referrer);
      else tab.error = 'This portal needs another window. Continue in your browser.';
      notify();
      return {action:'deny'};
    });
    wc.on('did-create-window', child => guardPopup(tab, child));
    for (const event of ['did-start-loading','did-stop-loading','did-navigate','did-navigate-in-page']) wc.on(event, notify);
    // Each new page of the carrier's flow: Cove learns, fills what it knows and maps the page on its own.
    const onPage = () => {
      if (active !== id) return;
      const place = onFlow(tab, wc.getURL());
      if (!place.allowed) return;
      if (coach && tab.run) {
        const client = tab.run;
        tab.run = null;
        if (coach.mode(id)) coach.end(id);
        coach.fill(id, tab.carrier.id, client, true, wc, pageKey(wc.getURL()));
        return;
      }
      if (coach && tab.client?.name && !coach.mode(id)) coach.auto(id, tab.carrier.id, tab.client, wc, pageKey(wc.getURL()), place.name);
      else coach?.navigated(id, pageKey(wc.getURL()), wc, place.name);
      mapper?.navigated(id);
      autoMap(id, tab);
    };
    wc.on('did-stop-loading', onPage);
    wc.on('did-navigate-in-page', (_event, _url, main) => { if (main !== false) onPage(); });
    // An iframe of the quote finished loading (its own page of boxes).
    wc.on('did-frame-finish-load', (_event, isMain, processId, routingId) => {
      if (isMain || !coach || active !== id || coach.mode(id) === 'fill') return;
      const frame = (wc.mainFrame?.framesInSubtree || []).find(item => item.processId === processId && item.routingId === routingId);
      if (!frame || !onFlow(tab, frame.url).allowed || !onFlow(tab, wc.getURL()).allowed) return;
      coach.navigated(id, pageKey(frame.url), frame, onFlow(tab, frame.url).name);
      mapper?.navigated(id);
      autoMap(id, tab);
    });
    // Moving on in the portal drops an unanswered "Allow for <carrier>" question.
    wc.on('did-navigate', () => { tab.ask = null; });
    // Each new page needs the dark style again, and a repaint so it never shows as an empty box.
    wc.on('did-navigate', () => { tab.darkCss = null; tab.darkAuto = null; });
    wc.on('dom-ready', () => { void paintTheme(tab); Promise.resolve().then(() => wc.insertCSS(SCROLLBAR_CSS, {cssOrigin:'user'})).catch(() => {}); });
    wc.on('did-stop-loading', () => { if (tab.shown && !wc.isDestroyed()) wc.invalidate?.(); });
    wc.on('did-fail-load', (_event, code, _message, _url, main) => {
      if (main && code !== -3) { tab.error = 'Portal unavailable. Retry or open it in your browser.'; notify(); }
    });
    wc.on('render-process-gone', () => {tab.error='Portal stopped responding. Reload to continue.'; notify();});
    void wc.loadURL(carrier.url).catch(() => {tab.error='Could not load the portal. Continue in your browser.';notify();});
  }
  // Open carriers with a saved sign-in in the background (hidden), so they're already signed in when the
  // owner clicks their tab. Never switches the shown tab and never opens another member's carriers.
  function warm(items, scope) {
    const win = getWindow();
    if (!vault || !Array.isArray(items) || !win || win.isDestroyed() || typeof scope !== 'string' || !scope || scope.length > 400) return [];
    if (member && scope !== member) return [];
    member = scope;
    // Normalize before remembering. A stale startup cache must never trigger 2FA or open retired entries.
    items = items.slice(0,12).flatMap(item=>{
      if(!item || typeof item.id!=='string')return [];
      const carrier=resolveCarrier(item.id,item.portal);
      if(!carrier || carrier.manualOpen || (carrier.optional && !item.portal?.configured))return [];
      return [{id:item.id,portal:{...item.portal,url:carrier.url,name:carrier.name}}];
    });
    remember(items, scope);
    const opened = [];
    for (const item of items.slice(0, 12)) {
      if (opened.length >= WARM_LIMIT || !item || typeof item.id !== 'string') continue;
      const carrier = resolveCarrier(item.id, item.portal);
      if (!carrier) continue;
      const hash = signInKey(scope, carrier);
      if (forgetting.has(hash) || !vault.get(hash)) continue;
      if (tabs.has(item.id) && tabs.get(item.id).carrier.url === carrier.url) { opened.push(item.id); continue; }
      if (tabs.has(item.id)) continue;
      open(item.id, carrier, hash, win);
      opened.push(item.id);
    }
    return opened;
  }
  // The carrier list (ids, addresses, names: no sign-ins) is kept on this computer, so the next launch can
  // open and sign in to carriers before the workspace page has even loaded.
  let remembered = '';
  function remember(items, scope) {
    if (!memory) return;
    const list = items.slice(0, 12).filter(item => item && typeof item.id === 'string' && resolveCarrier(item.id, item.portal))
      .map(item => ({id:item.id, portal:item.portal && typeof item.portal === 'object' ? {url:String(item.portal.url || '').slice(0, 500), name:String(item.portal.name || '').slice(0, 60),...(item.portal.configured===true?{configured:true}:{})} : undefined}));
    const value = JSON.stringify({scope, items:list});
    if (value === remembered) return;
    remembered = value;
    try { memory.save({scope, items:list}); } catch { /* warming next launch is only a speed-up */ }
  }
  function warmSaved() {
    let saved = null;
    try { saved = memory?.load(); } catch { saved = null; }
    if (!saved || typeof saved.scope !== 'string' || !Array.isArray(saved.items)) return [];
    return warm(saved.items, saved.scope);
  }
  // Portals sign out after a while without use. Carriers opened in the background and not looked at yet are
  // reloaded now and then, so they stay signed in (and sign in again by themselves if they were signed out).
  // A tab the owner has used is never reloaded: it may hold a quote he is working on.
  function keepWarm(now = Date.now()) {
    for (const tab of tabs.values()) {
      const wc = tab.view.webContents;
      if (tab.carrier.manualOpen || tab.used || tab.shown || wc.isDestroyed() || wc.isLoading() || now - tab.loadedAt < KEEP_WARM_MS) continue;
      tab.loadedAt = now;
      wc.reload();
    }
  }
  function go(tab, url, postBody, referrer) {
    const options = {};
    if (referrer && typeof referrer === 'object' && referrer.url) options.httpReferrer = referrer;
    if (postBody && Array.isArray(postBody.data) && postBody.data.length) {
      options.postData = postBody.data;
      if (postBody.contentType) options.extraHeaders = 'Content-Type: ' + postBody.contentType + (postBody.boundary ? '; boundary=' + postBody.boundary : '');
    }
    const wc = tab.view.webContents;
    if (!wc.isDestroyed()) void wc.loadURL(url, options).catch(() => {});
  }
  function askFor(tab, url, place, postBody = null, referrer = null) {
    tab.ask = {url, host:place.host, site:place.site, name:guessName(place.host), postBody, referrer, pending:true};
    tab.error = '';
    tab.notice = tab.carrier.name + ' is sending you to ' + place.host + '. Allow it for ' + tab.carrier.name + ' to keep going here.';
  }
  // Is this new window a document of the page (same website, a blank or blob: start), not a hop to another site?
  function documentWindow(tab, details) {
    const url = String(details?.url || '');
    if (/^(?:about:blank|blob:https:|data:application\/pdf)/i.test(url)) return onFlow(tab, tab.view.webContents.getURL()).allowed;
    const here = onFlow(tab, tab.view.webContents.getURL()), there = onFlow(tab, url);
    return Boolean(here.allowed && there.allowed && here.site === there.site && details?.disposition !== 'foreground-tab' && details?.disposition !== 'background-tab' ||
      there.allowed && /\.pdf(?:$|[?#])|\/document|\/print|\/(?:view|get|open)[-_]?(?:doc|file|pdf)/i.test(new URL(url).pathname));
  }
  function popupOptions(tab) {
    const parent = getWindow();
    return {action:'allow', outlivesOpener:false, overrideBrowserWindowOptions:{width:980, height:1100, minWidth:420, minHeight:320, autoHideMenuBar:true,
      title:tab.carrier.name + ' document', backgroundColor:'#ffffff', ...(parent && !parent.isDestroyed() ? {parent} : {}),
      webPreferences:{sandbox:true, contextIsolation:true, nodeIntegration:false, webSecurity:true, webviewTag:false, plugins:true}}};
  }
  // A document window may only go where the tab may go (blob:/data: PDFs and about:blank included); anything it
  // tries to open is a document again or nothing.
  function guardPopup(tab, child) {
    const contents = child?.webContents;
    if (!contents) return;
    const ok = url => /^(?:about:blank|blob:https:|data:application\/pdf)/i.test(String(url || '')) || onFlow(tab, url).allowed;
    const stop = (event, url) => { if (!ok(typeof url === 'string' ? url : url?.url ?? event.url)) event.preventDefault(); };
    contents.on('will-navigate', stop);
    contents.on('will-redirect', stop);
    contents.setWindowOpenHandler?.(details => ok(details?.url) ? popupOptions(tab) : {action:'deny'});
    contents.on('did-create-window', next => guardPopup(tab, next));
  }
  function saveDownload(item, hash) {
    const tab = [...tabs.values()].find(entry => entry.hash === hash);
    if (!tab || !exportDir) return;
    const name = String(item.getFilename?.() || 'document').replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').trim().slice(0, 120) || 'document';
    const parsed = path.parse(name);
    let file = path.join(exportDir, name);
    for (let n = 2; fs.existsSync(file) && n < 100; n++) file = path.join(exportDir, parsed.name + ' (' + n + ')' + parsed.ext);
    try { fs.mkdirSync(exportDir, {recursive:true}); } catch { /* Downloads exists */ }
    item.setSavePath(file);
    tab.notice = 'Downloading ' + name + '…';
    if (current() === tab) publish();
    item.once('done', (_event, result) => {
      tab.notice = result === 'completed' ? 'Saved ' + path.basename(file) + ' to Downloads.' : 'The download didn’t finish. Try again or use Open in browser.';
      if (result === 'completed' && openPath) void Promise.resolve(openPath(file)).catch(() => {});
      if (current() === tab) publish();
    });
  }
  // Dark carrier pages. Chromium's own automatic dark mode (the one Chrome uses for "dark mode for web contents")
  // draws the page dark directly, so text stays as sharp as the light page. The old way, inverting the whole page
  // with a CSS filter, made Windows draw the text without ClearType: slightly blurry. It's kept only as a fallback.
  async function autoDark(tab) {
    const wc = tab.view.webContents, debug = wc.debugger;
    if (!debug || tab.autoDarkFailed) return false;
    if (tab.darkAuto === tab.dark) return true;
    try {
      if (!debug.isAttached()) debug.attach('1.3');
      await debug.sendCommand('Emulation.setAutoDarkModeOverride', tab.dark ? {enabled:true} : {});
      tab.darkAuto = tab.dark;
      return true;
    } catch { tab.autoDarkFailed = true; return false; }
  }
  async function paintTheme(tab) {
    const wc = tab.view.webContents;
    if (wc.isDestroyed()) return;
    tab.view.setBackgroundColor?.(tab.dark ? BACKGROUND.dark : BACKGROUND.light);
    if (await autoDark(tab)) {
      if (tab.darkCss) { const key = tab.darkCss; tab.darkCss = null; try { await wc.removeInsertedCSS(key); } catch { /* page changed */ } }
      return;
    }
    try {
      if (tab.dark && !tab.darkCss) tab.darkCss = await wc.insertCSS(DARK_CSS, {cssOrigin:'user'});
      else if (!tab.dark && tab.darkCss) { const key = tab.darkCss; tab.darkCss = null; await wc.removeInsertedCSS(key); }
    } catch { /* page navigated away meanwhile; dom-ready on the next page applies it */ }
  }
  function bounds(id, value) {
    const tab = tabs.get(id);
    if (!tab || active !== id) return;
    const box = pageBounds(value?.bounds, getWindow()?.getContentSize() || [0,0]);
    if (box) tab.view.setBounds(box);
    if (typeof value?.dark === 'boolean' && value.dark !== tab.dark) { tab.dark = value.dark; void paintTheme(tab); }
    const shown = Boolean(value?.visible && box && box.width > 20 && box.height > 20);
    tab.view.setVisible(shown);
    // A view that was hidden can come back without repainting (an empty box): ask it to draw again.
    if (shown && !tab.shown && !tab.view.webContents.isDestroyed()) tab.view.webContents.invalidate?.();
    tab.shown = shown;
    if (shown) tab.used = true;
  }
  async function action(id, name) {
    const tab = tabs.get(id);
    if (!tab) return state();
    const wc = tab.view.webContents;
    if (name === 'close') remove(id);
    if (name === 'remove-login') {
      try { vault?.remove(tab.hash); tab.notice = 'Removed the saved ' + tab.carrier.name + ' sign-in.'; }
      catch { tab.error = 'Could not remove the saved sign-in.'; }
    }
    if (name === 'forget') {
      forgetting.add(tab.hash);
      remove(id);
      try {
        await tab.partition.clearStorageData();
        await tab.partition.clearAuthCache();
      } finally {forgetting.delete(tab.hash);}
    }
    if (name === 'back' && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
    // The owner allowed a new website for this carrier (Farmers → a new Apex or Alta address): it joins the
    // carrier's flow on this computer and the page it was opening continues here.
    if (name === 'allow-site' && tab.ask) {
      const ask = tab.ask;
      tab.ask = null;
      tab.sessionSites.push({name:ask.name, domains:[ask.site]});
      try { flows?.allow(tab.carrier.id, ask.site, ask.name); tab.notice = ask.site + ' is now part of ' + tab.carrier.name + '’s quotes.'; }
      catch { tab.notice = ask.site + ' is allowed until Pacifica closes.'; }
      go(tab, ask.url, ask.postBody, ask.referrer);
    }
    if (name === 'deny-site' && tab.ask) { tab.ask = null; tab.notice = ''; tab.error = 'Stayed on ' + tab.carrier.name + '. Use Open in browser for that website.'; }
    if (name === 'reload') {tab.error='';wc.reload();}
    publish();
    return state();
  }
  // Messages from carrier-preload.cjs. Only the main frame of a carrier tab that is
  // on that carrier's own website is listened to or given a saved sign-in.
  function login(event, payload) {
    const tab = [...tabs.values()].find(item => item.view.webContents === event?.sender);
    if (!tab || !vault || !payload || typeof payload !== 'object') return;
    const wc = tab.view.webContents;
    const frame = event.senderFrame;
    // WebFrameMain wrappers aren't guaranteed to be the same object, so check for the top frame itself.
    if (!frame || frame.parent || !carrierDestination(tab.carrier, frame.url) || !carrierDestination(tab.carrier, wc.getURL())) return;
    if (tab.carrier.id === 'national-general') {
      // A configured external gateway gets only its own exact-site credential, even across redirects.
      const permitted = value => tab.carrier.usual
        ? ['natgenagency.com','nationalgeneral.com'].includes(siteOf(new URL(value).hostname))
        : new URL(value).hostname === new URL(tab.carrier.url).hostname;
      if (!permitted(frame.url) || !permitted(wc.getURL())) return;
    }
    const now = Date.now();
    const refused = () => tab.autoFailed || vault.refused?.(tab.hash) === true;
    const recent = step => now - (tab.auto[step] || 0) < AUTO_RETRY_MS;
    if (payload.type === 'form') {
      const saved = vault.get(tab.hash);
      if (!saved) return;
      const step = payload.password ? 'password' : 'user';
      const submit = autoSignIn && !refused() && !recent(step);
      if (!submit && step === 'password' && recent('password') && !tab.autoFailed) {
        tab.autoFailed = true;
        vault.refuse?.(tab.hash);
        tab.notice = 'The saved ' + tab.carrier.name + ' password didn’t work. Sign in once yourself and Pacifica will save the new one.';
        if (current() === tab) publish();
      }
      wc.send('pacifica:carrier-fill', {username:payload.user ? saved.username : '', password:payload.password ? saved.password : '', submit});
      return;
    }
    if (payload.type === 'page') {
      // Past the sign-in pages: the next sign-out or time-out may sign in again.
      // After a refused password, only the owner signing in himself turns automatic sign-in back on.
      if (tab.ownerTriedAt && now - tab.ownerTriedAt < AUTO_RETRY_MS) { tab.ownerTriedAt = 0; tab.autoFailed = false; vault.refuse?.(tab.hash, false); }
      if (recent('password') || recent('user')) { if (tab.notice.startsWith('Signing in')) { tab.notice = ''; if (current() === tab) publish(); } }
      // A home page without a sign-in form: press its "Log in" link once, so the portal opens on the sign-in page.
      if (autoSignIn && !refused() && vault.get(tab.hash) && !recent('open')) wc.send('pacifica:carrier-open-login');
      return;
    }
    if (payload.type === 'auto') {
      if (!['user','password','open'].includes(payload.step)) return;
      tab.auto[payload.step] = now;
      if (payload.step === 'password') { tab.error = ''; tab.notice = 'Signing in to ' + tab.carrier.name + ' with your saved sign-in…'; if (current() === tab) publish(); }
      return;
    }
    if (payload.type === 'blocked') {
      const text = BLOCKED[payload.reason];
      if (!text) return;
      if (payload.reason === 'locked') { tab.autoFailed = true; tab.ownerTriedAt = 0; vault.refuse?.(tab.hash); }
      tab.notice = text(tab.carrier.name);
      if (current() === tab) publish();
      return;
    }
    if (payload.type !== 'submit') return;
    const typed = cleanLogin(payload);
    if (!typed) return;
    if (!typed.password) {
      if (typed.username) tab.pendingUser = {username:typed.username, at:Date.now()};
      return;
    }
    const username = typed.username || (tab.pendingUser && Date.now() - tab.pendingUser.at < PENDING_USER_MS ? tab.pendingUser.username : '');
    if (!username) return;
    const saved = vault.get(tab.hash);
    if (saved && saved.username === username && saved.password === typed.password) { if (refused()) tab.ownerTriedAt = now; return; }
    // Saved without asking: signing in once inside Pacifica is the owner's whole step.
    try { vault.set(tab.hash, {username, password:typed.password}); tab.error = ''; tab.autoFailed = false; tab.auto = {}; tab.notice = (saved ? 'Updated' : 'Saved') + ' your ' + tab.carrier.name + ' sign-in on this computer.'; }
    catch (error) { tab.error = error instanceof Error ? error.message : 'Could not save this sign-in.'; }
    if (current() === tab) publish();
  }
  // The secure sign-in form in Cove: the password goes from that form straight into the encrypted vault.
  function signInFor(id, scope, portal) {
    const carrier = resolveCarrier(id, portal);
    if (!carrier || typeof scope !== 'string' || !scope || scope.length > 400) throw Error('Select a carrier in your workspace.');
    return {carrier, key:signInKey(scope, carrier)};
  }
  function savedSignIn(id, scope, portal) {
    const {carrier, key} = signInFor(id, scope, portal);
    return {id, name:carrier.name, host:new URL(carrier.url).hostname, saved:vault?.get(key)?.username || '', canSave:Boolean(vault?.available())};
  }
  function saveSignIn(id, scope, portal, login) {
    const {key} = signInFor(id, scope, portal);
    if (!vault) throw Error('Saved sign-ins aren’t available here.');
    vault.set(key, login);
    for (const tab of tabs.values()) if (tab.hash === key) { tab.autoFailed = false; tab.auto = {}; }
    for (const tab of tabs.values()) if (tab.hash === key) tab.notice = 'Saved your ' + tab.carrier.name + ' sign-in on this computer.';
    publish();
    return savedSignIn(id, scope, portal);
  }
  function removeSignIn(id, scope, portal) {
    const {key} = signInFor(id, scope, portal);
    vault?.remove(key);
    publish();
    return savedSignIn(id, scope, portal);
  }
  // Cove maps every page the owner opens, once it has settled: boxes, buttons and layout, never typed values
  // (quote-map.mjs). It only reads the page; it never presses anything. The same page is looked at again after a minute.
  function autoMap(id, tab) {
    if (!mapper || !autoMapMs || !lessons?.available?.()) return;
    clearTimeout(tab.mapTimer);
    tab.mapTimer = setTimeout(() => {
      const wc = tab.view.webContents;
      if (tabs.get(id) !== tab || wc.isDestroyed() || wc.isLoading() || mapper.busy(id)) return;
      const url = wc.getURL();
      if (!onFlow(tab, url).allowed) return;
      const key = pageKey(url), now = Date.now();
      tab.mappedAt ||= new Map();
      if (now - (tab.mappedAt.get(key) || 0) < 60000) return;
      tab.mappedAt.set(key, now);
      try { mapper.start(id, tab.carrier.id, tab.carrier.name, 'page', {quiet:true}); } catch { /* store locked: try on the next page */ }
    }, autoMapMs);
    tab.mapTimer?.unref?.();
  }
  // Teach Cove / fill a quote. The client's worksheet comes from the Quoter page; it stays in memory
  // for this run only and is never written as typed text (see quote-lessons.mjs).
  function quote(id, name, value) {
    const tab = tabs.get(id);
    if (!tab || !coach) throw Error('Open a carrier tab in the Pacifica app first.');
    if (name === 'stop') { stopWorksheet(id, tab); publish(); return state(); }
    if (active !== id) throw Error('Select this carrier before starting a quote.');
    const wc = tab.view.webContents;
    const place = onFlow(tab, wc.getURL());
    const page = place.allowed ? pageKey(wc.getURL()) : '';
    if ((name === 'teach' || name === 'fill' || name === 'map') && !page) throw Error('Wait for the ' + tab.carrier.name + ' page to load.');
    const client = value?.client && typeof value.client === 'object' ? value.client : null;
    // The Quoter tells each carrier tab which client's quote is open (or none). Cove takes it from there.
    if (name === 'auto') {
      tab.client = client?.name ? {...client} : null;
      if (tab.run) return state(); // a run is about to start in this tab
      coach.auto(id, tab.carrier.id, tab.client, page ? wc : null, page, place.name);
      return state();
    }
    tab.error = '';
    if (name === 'teach') { if (mapper.active(id)) throw Error('Stop mapping before teaching.'); coach.teach(id, tab.carrier.id, client, wc); coach.navigated(id, page, wc, place.name); }
    // A run from Cove's chat starts from the carrier's own first page, so a second set of limits never lands in the
    // quote (or the premium) that is still on screen. It begins once that page has loaded (see onPage).
    else if (name === 'fill' && value?.fresh && value?.auto) {
      if (mapper.active(id)) throw Error('Stop mapping before Cove fills a quote.');
      if (!client?.name) throw Error('Open the client’s quote in the Quote tab first.');
      stopWorksheet(id,tab);
      tab.run = {...client};
      beginRun(id,tab);
      go(tab, tab.carrier.url);
    }
    else if (name === 'fill') { if (mapper.active(id)) throw Error('Stop mapping before Cove fills a quote.'); coach.fill(id, tab.carrier.id, client, Boolean(value?.auto), wc, page); }
    // Map a quote: open an existing quote in the portal, then Cove records every page, box and button of it.
    else if (name === 'map') {
      if (coach.status(id, tab.carrier.id).mode) throw Error('Stop teaching or filling before Cove maps the quote.');
      mapper.start(id, tab.carrier.id, tab.carrier.name, value?.mode === 'site' ? 'site' : value?.walk === false ? 'page' : 'quote');
    }
    else if (name === 'map-stop') tab.notice = mapper.stop(id) || tab.notice;
    else if (name === 'export-map') tab.notice = exportMap(tab);
    else if (name === 'learn') coach.learn(id, value?.mappings, wc, page);
    else if (name === 'forget-lessons') { coach.forget(id, tab.carrier.id); tab.notice = 'Cove forgot what it learned in ' + tab.carrier.name + '.'; }
    else throw Error('Unknown Cove action.');
    publish();
    return state();
  }
  // The map as a file the owner can keep or hand to support: pages, boxes, buttons and HTML outlines, no values.
  function exportMap(tab) {
    const map = lessons?.map?.(tab.carrier.id);
    if (!map) throw Error('Map a ' + tab.carrier.name + ' quote first.');
    if (!exportDir) throw Error('Saving files isn’t available here.');
    const file = path.join(exportDir, 'Pacifica ' + tab.carrier.name.replace(/[^\w .-]+/g, '') + ' quote map ' + new Date().toISOString().slice(0, 10) + '.json');
    fs.mkdirSync(exportDir, {recursive:true});
    fs.writeFileSync(file, JSON.stringify({carrier:tab.carrier.name, flow:flowFor(tab), map}, null, 2), {mode:0o600});
    return 'Saved the ' + tab.carrier.name + ' map to ' + file + '.';
  }
  // Read the agent's own policies and quotes at a carrier (carrier-watch.mjs). It works in its own hidden page with the
  // carrier's saved session, so the visible tab and any quote in it stay as they are.
  let checking = null;
  async function watch(id, scope, portal, request) {
    const carrier = resolveCarrier(id, portal);
    if (!carrier || !carrier.usual || !WATCHED.includes(id) || typeof scope !== 'string' || !scope || scope.length > 400) throw Error('Pacifica can’t check this carrier yet.');
    if (member && scope !== member) throw Error('Open your workspace first.');
    if (checking) throw Error('A carrier check is already running.');
    if (tabs.get(id)?.run || coach?.mode(id) === 'fill') throw Error('Cove is running a quote there. Check again when it’s done.');
    const hash = signInKey(scope, carrier);
    if (forgetting.has(hash)) throw Error('Finishing sign-out. Try again shortly.');
    const view = new WebContentsView({webPreferences:{session:session.fromPartition('persist:pacifica-carrier-' + partitionKey(scope, carrier)), sandbox:true, contextIsolation:true,
      nodeIntegration:false, webSecurity:true, webviewTag:false, disableDialogs:true, backgroundThrottling:false}});
    const wc = view.webContents, flow = carrierFlow(carrier), job = {stopped:false, wc};
    checking = job;
    const stay = (event, url) => { if (!placeOf(flow, typeof url === 'string' ? url : (url?.url ?? event.url)).allowed) event.preventDefault(); };
    const timer = setTimeout(() => { job.stopped = true; }, 8 * 60 * 1000);
    timer.unref?.();
    try {
      view.setBounds({x:0, y:0, width:1280, height:1000});
      wc.setAudioMuted?.(true);
      wc.setWindowOpenHandler(() => ({action:'deny'}));
      wc.on('will-navigate', stay);
      wc.on('will-redirect', stay);
      const result = await checkNationalGeneral({agent:String(request?.agent || '').slice(0, 80), known:(Array.isArray(request?.known) ? request.known : []).slice(0, 40).map(String),
        months:Math.min(12, Math.max(1, Number(request?.months) || 6)), stopped:() => job.stopped || wc.isDestroyed(),
        home:() => wc.loadURL(carrier.url).catch(() => {}),
        run:async code => {
          const main = wc.mainFrame;
          for (const frame of [main, ...main.framesInSubtree.filter(item => item !== main)]) {
            if (frame.detached || !placeOf(flow, frame.url).allowed) continue;
            const value = await frame.executeJavaScript(code, true);
            if (value) return value;
          }
          return null;
        }});
      return {ok:true, ...result};
    } catch (error) {
      // A plain answer the page can show. Never page contents.
      return {ok:false, code:error instanceof CarrierWatchError ? error.code : 'failed', message:error instanceof CarrierWatchError ? error.message : 'The carrier check didn’t finish. Try again.'};
    } finally {
      clearTimeout(timer);
      checking = null;
      if (!wc.isDestroyed()) wc.close();
    }
  }
  function observe(event, payload) {
    const entry = [...tabs.entries()].find(([, item]) => item.view.webContents === event?.sender);
    if (!entry || !coach || !payload || typeof payload !== 'object') return;
    const [id, tab] = entry;
    const wc = tab.view.webContents, frame = event.senderFrame;
    if (active !== id || (coach.mode(id) === 'fill' && frame?.parent)) return;
    // Any frame on the carrier's flow (an Alta iframe inside Apex too); its own address names the page.
    if (!frame || !frame.url || !onFlow(tab, frame.url).allowed || !onFlow(tab, wc.getURL()).allowed) return;
    const page = pageKey(frame.url);
    if (payload.type === 'step' && payload.step && typeof payload.step === 'object') coach.observe(id, {type:'step', step:{...payload.step, page}});
    else if (payload.type === 'filled') coach.observe(id, {...payload, unknown:Array.isArray(payload.unknown) ? payload.unknown.map(u => ({...u, page})) : []});
    else if (payload.type === 'pressed') coach.pressed(id, payload, page, frame === wc.mainFrame || !frame.parent ? wc : frame);
    else coach.observe(id, payload);
    if (tab.throttled !== undefined && coach.status(id,tab.carrier.id).premiums.length) releaseRun(tab);
  }
  return {select, warm, warmSaved, keepWarm, bounds, action, reset, state, login, savedSignIn, saveSignIn, removeSignIn, quote, observe, watch};
}
