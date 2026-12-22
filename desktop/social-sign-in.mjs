import {pageBounds} from './connected-browser.mjs';

const providers = ['instagram', 'tiktok'];
function providerHost(url, provider) {
  const domain = provider + '.com';
  return url.hostname === domain || url.hostname.endsWith('.' + domain);
}

// Never let an older dashboard's connect link redirect the main window into a provider.
export function socialRedirect(target) {
  try {
    const url = new URL(target);
    return providers.some(provider => providerHost(url, provider));
  } catch { return false; }
}

// Use Pacifica's session for the authenticated start and callback, but no preload,
// page capture, URL, credentials or provider content is exposed to the dashboard.
export function createSocialSignIn({getWindow, WebContentsView, appOrigin}) {
  let current;
  function finish(flow, result) {
    if (!flow || current !== flow) return;
    current = undefined;
    const {host, view, resolve} = flow;
    if (flow.attached && !host.isDestroyed()) host.contentView.removeChildView(view);
    if (!view.webContents.isDestroyed()) view.webContents.close({waitForBeforeUnload:false});
    resolve(result);
  }
  function bounds(value) {
    if (!current) return;
    const {host, view} = current;
    if (host.isDestroyed()) return finish(current, 'cancelled');
    const box = pageBounds(value?.bounds, host.getContentSize(), host.webContents.getZoomFactor());
    if (!value?.visible || !box || box.width <= 20 || box.height <= 20) {
      if (current.attached) host.contentView.removeChildView(view);
      current.attached = false;
      return;
    }
    view.setBounds(box);
    if (!current.attached) host.contentView.addChildView(view);
    current.attached = true;
  }
  async function start(name) {
    const provider = typeof name === 'string' ? name.toLowerCase() : '';
    const host = getWindow();
    if (current || !providers.includes(provider) || !host || host.isDestroyed()) return 'failed';
    const base = appOrigin + '/api/' + provider;
    const view = new WebContentsView({webPreferences:{
      session:host.webContents.session, sandbox:true, contextIsolation:true,
      nodeIntegration:false, webSecurity:true, webviewTag:false, spellcheck:false
    }});
    const contents = view.webContents;
    return new Promise(resolve => {
      const flow = current = {host, view, resolve, attached:false};
      const fail = () => finish(flow, 'failed');
      const cancel = () => finish(flow, 'cancelled');
      const guard = (event, target) => {
        if (event.isMainFrame === false) return;
        let url;
        try { url = new URL(event.url || target); } catch { event.preventDefault(); fail(); return; }
        if (url.protocol === 'https:' && !url.username && !url.password && !url.port &&
            providerHost(url, provider)) return;
        const here = url.origin === appOrigin && !url.username && !url.password;
        if (here && url.pathname === '/api/' + provider + '/callback') return;
        event.preventDefault();
        // Only the server's normal dashboard redirect ends sign-in. Vyra rechecks
        // the account through its own API instead of trusting an identity here.
        const result = here && url.pathname === '/dashboard' && url.searchParams.get(provider);
        finish(flow, result === 'connected' || result === 'denied' ? result : 'failed');
      };
      contents.setWindowOpenHandler(() => ({action:'deny'}));
      contents.on('will-navigate', guard);
      contents.on('will-redirect', guard);
      contents.on('will-attach-webview', event => event.preventDefault());
      contents.on('before-input-event', (event, input) => {
        if (input.type === 'keyDown' && input.key === 'Escape') { event.preventDefault(); cancel(); }
      });
      contents.on('did-fail-load', (_event, code, _message, _url, main) => {
        if (main && code !== -3) fail();
      });
      contents.on('did-navigate', (_event, _url, status) => { if (status >= 400) fail(); });
      contents.once('render-process-gone', fail);
      contents.once('destroyed', cancel);
      void contents.loadURL(base + '/connect').catch(error => {
        if (error?.code !== 'ERR_ABORTED') fail();
      });
    });
  }
  return {start, bounds, cancel:() => finish(current, 'cancelled')};
}
