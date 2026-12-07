import {createHash} from 'node:crypto';
import portals from './carrier-portals.json' with {type:'json'};
import {pageBounds} from './connected-browser.mjs';
import {cleanLogin} from './carrier-sign-ins.mjs';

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
  const url = portal && typeof portal === 'object' ? portalUrl(portal.url) : '';
  if (base) {
    if (!url || url === base.url) return {...base, usual:true};
    const usual = carrierDestination(base, url);
    return {...base, url, domains:usual ? base.domains : [...base.domains, siteOf(new URL(url).hostname)], usual};
  }
  const name = portal && typeof portal.name === 'string' ? portal.name.trim().slice(0, 60) : '';
  if (!/^custom-[a-z0-9-]{1,40}$/.test(String(id)) || !url || !name) return null;
  return {id, name, service:siteOf(new URL(url).hostname), url, domains:[siteOf(new URL(url).hostname)], aliases:[], usual:false};
}
// Saved passwords stay with the website they were typed on: a carrier's usual websites share one sign-in,
// and an address outside them (or a carrier the owner added) gets its own.
export function signInKey(scope, carrier) {
  const parts = carrier.usual ? [scope, carrier.id] : [scope, carrier.id, new URL(carrier.url).hostname];
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

// Carrier sites follow Pacifica's dark mode. Most carrier portals have no dark style of their own, so the page is
// inverted and pictures are inverted back (their colors stay right). Added per page, removed in light mode.
export const DARK_CSS = 'html{filter:invert(.92) hue-rotate(180deg)!important;background:#fff!important}' +
  'img,video,picture,canvas,svg image,[style*="background-image"]{filter:invert(1) hue-rotate(180deg)!important}';
const BACKGROUND = {dark:'#161618', light:'#ffffff'};

// Carrier windows have no page capture or host bridge. Their only preload is
// carrier-preload.cjs (isolated world): it reports submitted sign-ins and fills saved ones.
const PENDING_USER_MS = 10 * 60 * 1000;
export function createCarrierTabs({getWindow, WebContentsView, session, onState, vault = null, preload = undefined}) {
  const tabs = new Map();
  const forgetting = new Set();
  let member = '', active = '';
  const current = () => tabs.get(active);
  function state() {
    const tab = current();
    const contents = tab?.view.webContents;
    const site = contents?.getURL() || tab?.carrier.url;
    const saved = tab && vault ? vault.get(tab.hash) : null;
    return {id:active, host:site && carrierDestination(tab.carrier, site) ? new URL(site).hostname : '',
      loading:Boolean(contents?.isLoading()), error:tab?.error || '', back:Boolean(contents?.navigationHistory.canGoBack()),
      saved:saved?.username || '', canSave:Boolean(vault?.available()), notice:tab?.notice || ''};
  }
  const publish = () => onState(state());
  function remove(id) {
    const tab = tabs.get(id);
    if (!tab) return;
    tabs.delete(id);
    if (active === id) active = '';
    const win = getWindow();
    if (win && !win.isDestroyed()) win.contentView.removeChildView(tab.view);
    if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close();
  }
  function reset() {
    for (const id of [...tabs.keys()]) remove(id);
    member = '';
    publish();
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
    current()?.view.setVisible(false);
    active = id;
    if (!tabs.has(id)) {
      const partition = session.fromPartition('persist:pacifica-carrier-' + hash);
      partition.setPermissionRequestHandler((_wc, _permission, reply) => reply(false));
      partition.setPermissionCheckHandler(() => false);
      const view = new WebContentsView({webPreferences:{session:partition,preload,sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,webviewTag:false}});
      const tab = {carrier, view, partition, hash, error:'', notice:'', pendingUser:null, dark:false, darkCss:null, shown:false};
      tabs.set(id, tab);
      win.contentView.addChildView(view);
      view.setVisible(false);
      const wc = view.webContents;
      const notify = () => { if (current() === tab) publish(); };
      function block(event, url) {
        const destination = typeof url === 'string' ? url : (url?.url ?? event.url);
        if (!carrierDestination(carrier, destination)) {
          event.preventDefault();
          tab.error = 'This sign-in needs another website. Continue in your browser.';
          notify();
        }
      }
      wc.on('will-navigate', block);
      wc.on('will-redirect', block);
      wc.setWindowOpenHandler(() => {
        tab.error = 'This portal needs another window. Continue in your browser.';
        notify();
        return {action:'deny'};
      });
      for (const event of ['did-start-loading','did-stop-loading','did-navigate','did-navigate-in-page']) wc.on(event, notify);
      // Each new page needs the dark style again, and a repaint so it never shows as an empty box.
      wc.on('did-navigate', () => { tab.darkCss = null; });
      wc.on('dom-ready', () => void paintTheme(tab));
      wc.on('did-stop-loading', () => { if (tab.shown && !wc.isDestroyed()) wc.invalidate?.(); });
      wc.on('did-fail-load', (_event, code, _message, _url, main) => {
        if (main && code !== -3) { tab.error = 'Portal unavailable. Retry or open it in your browser.'; notify(); }
      });
      wc.on('render-process-gone', () => {tab.error='Portal stopped responding. Reload to continue.'; notify();});
      void wc.loadURL(carrier.url).catch(() => {tab.error='Could not load the portal. Continue in your browser.';notify();});
    }
    publish();
    return state();
  }
  async function paintTheme(tab) {
    const wc = tab.view.webContents;
    if (wc.isDestroyed()) return;
    tab.view.setBackgroundColor?.(tab.dark ? BACKGROUND.dark : BACKGROUND.light);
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
    if (payload.type === 'form') {
      const saved = vault.get(tab.hash);
      if (saved) wc.send('pacifica:carrier-fill', {username:payload.user ? saved.username : '', password:payload.password ? saved.password : ''});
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
    if (saved && saved.username === username && saved.password === typed.password) return;
    // Saved without asking: signing in once inside Pacifica is the owner's whole step.
    try { vault.set(tab.hash, {username, password:typed.password}); tab.error = ''; tab.notice = (saved ? 'Updated' : 'Saved') + ' your ' + tab.carrier.name + ' sign-in on this computer.'; }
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
  return {select, bounds, action, reset, state, login, savedSignIn, saveSignIn, removeSignIn};
}
