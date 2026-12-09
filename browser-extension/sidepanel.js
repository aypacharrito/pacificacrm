const $ = id => document.getElementById(id);
const ask = message => chrome.runtime.sendMessage(message);
const ago = at => { const s = Math.round((Date.now() - at) / 1000); return s < 60 ? 'now' : s < 3600 ? Math.round(s / 60) + ' min' : new Date(at).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}); };

async function paint() {
  const state = await ask({type: 'panel'});
  const status = $('status');
  status.textContent = !state.enabled ? 'Paused. Cove can’t use your tabs.' : state.connected ? 'Connected to Pacifica' : 'Open Pacifica in Chrome to connect';
  status.className = state.enabled && state.connected ? 'on' : '';
  $('enabled').setAttribute('aria-checked', String(state.enabled));
  $('hands-off').setAttribute('aria-checked', String(state.handsOff));
  $('open').dataset.tab = state.pacificaTab ?? '';
  await paintLists(state);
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
$('hands-off').addEventListener('click', async () => { await ask({type: 'set-hands-off', handsOff: $('hands-off').getAttribute('aria-checked') !== 'true'}); void paint(); });
$('stop').addEventListener('click', async () => { await ask({type: 'stop'}); void paint(); });
$('clear').addEventListener('click', async () => { await ask({type: 'clear-log'}); void paint(); });
$('open').addEventListener('click', async () => {
  const tab = Number($('open').dataset.tab);
  if (Number.isInteger(tab) && tab > 0) { const opened = await chrome.tabs.update(tab, {active: true}); await chrome.windows.update(opened.windowId, {focused: true}); }
  else await chrome.tabs.create({url: 'https://pacificacrm.com/dashboard'});
});
async function paintLists(state) {
  const trusted = $('trusted');
  trusted.replaceChildren(...(state.trusted.length ? state.trusted.map(site => {
    const li = document.createElement('li'); const name = document.createElement('span'); name.textContent = site;
    const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = 'Remove'; remove.setAttribute('aria-label', 'Stop trusting ' + site);
    remove.addEventListener('click', async () => { await ask({type: 'trust', site, trusted: false}); void paint(); });
    li.append(name, remove); return li;
  }) : [Object.assign(document.createElement('li'), {className: 'empty', textContent: 'None yet. Cove asks before acting on any site.'})]));
  const current = $('trust-current');
  current.hidden = !state.currentSite || state.trusted.includes(state.currentSite);
  current.textContent = 'Trust ' + state.currentSite;
  current.onclick = async () => { await ask({type: 'trust', site: state.currentSite, trusted: true}); void paint(); };
  const {signIns} = await ask({type: 'vault-list'});
  $('vault').replaceChildren(...(signIns.length ? signIns.map(entry => {
    const li = document.createElement('li'); const name = document.createElement('span'); name.textContent = entry.site + ' ';
    const user = document.createElement('small'); user.textContent = entry.user; name.append(user);
    const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = 'Delete'; remove.setAttribute('aria-label', 'Delete sign-in for ' + entry.site);
    remove.addEventListener('click', async () => { await ask({type: 'vault-remove', site: entry.site}); void paint(); });
    li.append(name, remove); return li;
  }) : [Object.assign(document.createElement('li'), {className: 'empty', textContent: 'No saved sign-ins.'})]));
}
$('trust-form').addEventListener('submit', async event => { event.preventDefault(); const answer = await ask({type: 'trust', site: $('trust-site').value, trusted: true}); if (!answer.error) $('trust-site').value = ''; void paint(); });
$('vault-add').addEventListener('click', () => { $('vault-form').hidden = false; $('vault-site').value = ''; $('vault-site').focus(); });
$('vault-cancel').addEventListener('click', () => { $('vault-form').hidden = true; $('vault-pass').value = ''; });
$('vault-form').addEventListener('submit', async event => {
  event.preventDefault();
  const answer = await ask({type: 'vault-save', site: $('vault-site').value, username: $('vault-user').value, password: $('vault-pass').value});
  $('vault-pass').value = '';
  if (answer.error) { $('vault-error').textContent = answer.error; return; }
  $('vault-error').textContent = ''; $('vault-form').hidden = true; $('vault-user').value = ''; void paint();
});
chrome.storage.onChanged.addListener(() => void paint());
void paint();
setInterval(paint, 15000);
