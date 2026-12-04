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

// Carrier windows have no host bridge. Their only preload is carrier-preload.cjs (isolated world):
// it reports submitted sign-ins and fills saved ones. Doxa can read the active tab only through the
// fixed, read-only script in carrier-session.mjs, started from the signed-in CRM page.
const PENDING_USER_MS = 10 * 60 * 1000;
export function createCarrierTabs({getWindow, WebContentsView, session, onState, vault = null, preload = undefined}) {
  const tabs = new Map();
  const forgetting = new Set();
  let member = '', active = '';
  const current = () => tabs.get(active);
  const memberKey = () => createHash('sha256').update('auto-save:' + member).digest('hex');
  function state() {
    const tab = current();
    const contents = tab?.view.webContents;
    const site = contents?.getURL() || tab?.carrier.url;
    const saved = tab && vault ? vault.get(tab.hash) : null;
    return {id:active, host:site && carrierDestination(tab.carrier, site) ? new URL(site).hostname : '',
      loading:Boolean(contents?.isLoading()), error:tab?.error || '', back:Boolean(contents?.navigationHistory.canGoBack()),
      saved:saved?.username || '', autoSave:Boolean(vault && member && vault.autoSave(memberKey())), canSave:Boolean(vault?.available()),
      offer:tab?.offer ? {username:tab.offer.username, update:tab.offer.update} : null, notice:tab?.notice || ''};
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
  function select(id, scope) {
    const carrier = portals.find(item => item.id === id);
    if (!carrier || typeof scope !== 'string' || !scope || scope.length > 400) throw Error('Select a carrier in your workspace.');
    const win = getWindow();
    if (!win || win.isDestroyed()) throw Error('Open your workspace first.');
    if (scope !== member) { reset(); member = scope; }
    const hash = createHash('sha256').update(JSON.stringify([scope,id])).digest('hex');
    if (forgetting.has(hash)) throw Error('Finishing sign-out. Try again shortly.');
    current()?.view.setVisible(false);
    active = id;
    if (!tabs.has(id)) {
      const partition = session.fromPartition('persist:pacifica-carrier-' + hash);
      partition.setPermissionRequestHandler((_wc, _permission, reply) => reply(false));
      partition.setPermissionCheckHandler(() => false);
      const view = new WebContentsView({webPreferences:{session:partition,preload,sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,webviewTag:false}});
      const tab = {carrier, view, partition, hash, error:'', offer:null, notice:'', pendingUser:null};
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
      wc.on('did-fail-load', (_event, code, _message, _url, main) => {
        if (main && code !== -3) { tab.error = 'Portal unavailable. Retry or open it in your browser.'; notify(); }
      });
      wc.on('render-process-gone', () => {tab.error='Portal stopped responding. Reload to continue.'; notify();});
      void wc.loadURL(carrier.url).catch(() => {tab.error='Could not load the portal. Continue in your browser.';notify();});
    }
    publish();
    return state();
  }
  function bounds(id, value) {
    const tab = tabs.get(id);
    if (!tab || active !== id) return;
    const box = pageBounds(value?.bounds, getWindow()?.getContentSize() || [0,0]);
    if (box) tab.view.setBounds(box);
    tab.view.setVisible(Boolean(value?.visible && box && box.width > 20 && box.height > 20));
  }
  async function action(id, name) {
    const tab = tabs.get(id);
    if (!tab) return state();
    const wc = tab.view.webContents;
    if (name === 'close') remove(id);
    try {
      if (name === 'save-login' || name === 'always-save') {
        if (name === 'always-save') vault?.setAutoSave(memberKey(), true);
        if (tab.offer) { vault?.set(tab.hash, tab.offer); tab.notice = 'Saved your ' + tab.carrier.name + ' sign-in.'; }
        tab.offer = null;
      }
      if (name === 'dismiss-login') tab.offer = null;
      if (name === 'ask-first') vault?.setAutoSave(memberKey(), false);
      if (name === 'remove-login') { vault?.remove(tab.hash); tab.offer = null; tab.notice = 'Removed the saved ' + tab.carrier.name + ' sign-in.'; }
    } catch (error) { tab.offer = null; tab.error = error instanceof Error ? error.message : 'Could not save this sign-in.'; }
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
    if (!event.senderFrame || event.senderFrame !== wc.mainFrame || !carrierDestination(tab.carrier, wc.getURL())) return;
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
    const offer = {username, password:typed.password, update:Boolean(saved)};
    tab.notice = '';
    if (vault.autoSave(memberKey())) {
      try { vault.set(tab.hash, offer); tab.notice = 'Saved your ' + tab.carrier.name + ' sign-in.'; }
      catch (error) { tab.error = error instanceof Error ? error.message : 'Could not save this sign-in.'; }
    } else tab.offer = offer;
    if (current() === tab) publish();
  }
  // The active carrier tab's page, for Doxa's read-only page reader and owner-approved uploads (carrier-session.mjs).
  function contents() { const wc = current()?.view.webContents; return wc && !wc.isDestroyed() && carrierDestination(current().carrier, wc.getURL()) ? wc : null; }
  return {select, bounds, action, reset, state, login, contents};
}
