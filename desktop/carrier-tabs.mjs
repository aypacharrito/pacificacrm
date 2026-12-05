import {createHash} from 'node:crypto';
import portals from './carrier-portals.json' with {type:'json'};
import {pageBounds} from './connected-browser.mjs';
import {cleanLogin} from './carrier-sign-ins.mjs';
import {createQuoteCoach,pageKey} from './quote-lessons.mjs';

export function carrierDestination(carrier, value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      carrier.domains.some(domain => url.hostname === domain || url.hostname.endsWith('.' + domain));
  } catch { return false; }
}

// Carrier windows have no page capture or host bridge. Their only preload is
// carrier-preload.cjs (isolated world): it reports submitted sign-ins and fills saved ones.
const PENDING_USER_MS = 10 * 60 * 1000;
export function createCarrierTabs({getWindow, WebContentsView, session, onState, vault = null, preload = undefined, lessons = null}) {
  const tabs = new Map();
  const coach = lessons ? createQuoteCoach({store:lessons, send:(wc, channel, value) => { if (!wc.isDestroyed()) wc.send(channel, value); },
    onChange:id => { if (id === active) publish(); }}) : null;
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
      saved:saved?.username || '', canSave:Boolean(vault?.available()), notice:tab?.notice || '',
      quote:tab && coach ? coach.status(active, tab.carrier.id) : null};
  }
  const publish = () => onState(state());
  function remove(id) {
    const tab = tabs.get(id);
    if (!tab) return;
    tabs.delete(id);
    coach?.end(id);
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
      const tab = {carrier, view, partition, hash, error:'', notice:'', pendingUser:null};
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
      // Cove's "fill and continue" picks up each new page of the quote.
      const onPage = () => { if (carrierDestination(carrier, wc.getURL())) coach?.navigated(id, pageKey(wc.getURL()), wc); };
      wc.on('did-stop-loading', onPage);
      wc.on('did-navigate-in-page', (_event, _url, main) => { if (main !== false) onPage(); });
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
  // Teach Cove / fill a quote. The client's worksheet comes from the Quoter page; it stays in memory
  // for this run only and is never written as typed text (see quote-lessons.mjs).
  function quote(id, name, value) {
    const tab = tabs.get(id);
    if (!tab || !coach) throw Error('Open a carrier tab in the Pacifica app first.');
    const wc = tab.view.webContents;
    const page = carrierDestination(tab.carrier, wc.getURL()) ? pageKey(wc.getURL()) : '';
    if ((name === 'teach' || name === 'fill') && !page) throw Error('Wait for the ' + tab.carrier.name + ' page to load.');
    const client = value?.client && typeof value.client === 'object' ? value.client : null;
    tab.error = '';
    if (name === 'teach') coach.teach(id, tab.carrier.id, client, wc);
    else if (name === 'fill') coach.fill(id, tab.carrier.id, client, Boolean(value?.auto), wc, page);
    else if (name === 'stop') tab.notice = coach.stop(id, wc);
    else if (name === 'learn') coach.learn(id, value?.mappings, wc, page);
    else if (name === 'forget-lessons') { coach.forget(id, tab.carrier.id); tab.notice = 'Cove forgot what it learned in ' + tab.carrier.name + '.'; }
    else throw Error('Unknown Cove action.');
    publish();
    return state();
  }
  function observe(event, payload) {
    const tab = [...tabs.values()].find(item => item.view.webContents === event?.sender);
    if (!tab || !coach || !payload || typeof payload !== 'object') return;
    const wc = tab.view.webContents, frame = event.senderFrame;
    if (!frame || frame.parent || !carrierDestination(tab.carrier, frame.url) || !carrierDestination(tab.carrier, wc.getURL())) return;
    const page = pageKey(wc.getURL());
    const id = [...tabs.entries()].find(([, item]) => item === tab)[0];
    if (payload.type === 'step' && payload.step && typeof payload.step === 'object') coach.observe(id, {type:'step', step:{...payload.step, page}});
    else if (payload.type === 'filled') coach.observe(id, {...payload, unknown:Array.isArray(payload.unknown) ? payload.unknown.map(u => ({...u, page})) : []});
    else coach.observe(id, payload);
  }
  return {select, bounds, action, reset, state, login, quote, observe};
}
