const $ = id => document.getElementById(id);
const ask = message => chrome.runtime.sendMessage(message);
const ago = at => { const s = Math.round((Date.now() - at) / 1000); return s < 60 ? 'now' : s < 3600 ? Math.round(s / 60) + ' min' : new Date(at).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}); };

async function paint() {
  const state = await ask({type: 'panel'});
  const status = $('status');
  status.textContent = !state.enabled ? 'Paused. Cove can’t use your tabs.' : state.connected ? 'Connected to Pacifica' : 'Open Pacifica in Chrome to connect';
  status.className = state.enabled && state.connected ? 'on' : '';
  $('enabled').setAttribute('aria-checked', String(state.enabled));
  $('open').dataset.tab = state.pacificaTab ?? '';
  const log = $('log');
  log.replaceChildren(...(state.log.length ? state.log.map(entry => {
    const li = document.createElement('li'); if (entry.commit) li.className = 'commit';
    const text = document.createElement('span'); text.textContent = entry.text;
    const time = document.createElement('time'); time.textContent = ago(entry.at);
    li.append(text, time);
    if (entry.site) { const site = document.createElement('small'); site.textContent = entry.site; li.append(site); }
    return li;
  }) : [Object.assign(document.createElement('li'), {className: 'empty', textContent: 'Nothing yet. Ask Cove in Pacifica, like “read the Progressive quote in my tabs”.'})]));
}

$('enabled').addEventListener('click', async () => { await ask({type: 'set-enabled', enabled: $('enabled').getAttribute('aria-checked') !== 'true'}); void paint(); });
$('stop').addEventListener('click', async () => { await ask({type: 'stop'}); void paint(); });
$('clear').addEventListener('click', async () => { await ask({type: 'clear-log'}); void paint(); });
$('open').addEventListener('click', async () => {
  const tab = Number($('open').dataset.tab);
  if (Number.isInteger(tab) && tab > 0) { const opened = await chrome.tabs.update(tab, {active: true}); await chrome.windows.update(opened.windowId, {focused: true}); }
  else await chrome.tabs.create({url: 'https://pacificacrm.com/dashboard'});
});
chrome.storage.onChanged.addListener(() => void paint());
void paint();
setInterval(paint, 15000);
