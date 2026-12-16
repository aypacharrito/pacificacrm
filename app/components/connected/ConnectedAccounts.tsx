'use client';

import {useDeveloperTools} from '../DeveloperTools';
import {useCallback, useEffect, useState, type FormEvent} from 'react';
import {providerNames, providers, type Provider, type Services} from '../../lib/connected/types';
import {canConnect, connectedOverview, connectedPost, connectionChanged, errorText, providerInitial, stateLabel, type AccountOverview, type AccountRow} from './client';
import styles from './Connected.module.css';

const defaults: Services = {mail: true, calendar: true, mailWrite: false};
type DesktopBridge = {openInBrowser?: (url: string) => Promise<unknown>};
const desktopBridge = () => typeof window === 'undefined' ? undefined : (window as unknown as {pacificaDesktop?: DesktopBridge}).pacificaDesktop;
const serviceKeys = ['mail', 'calendar', 'mailWrite'] as const;
// The Windows app hands Google/Microsoft sign-in to the user's own browser (where they are already
// signed in). The browser opens this same page with ?connect=… and continues to the provider there.
function browserConnectRequest() {
  if (typeof window === 'undefined') return null;
  const query = new URLSearchParams(window.location.search);
  const provider = query.get('connect');
  if (provider !== 'google' && provider !== 'microsoft') return null;
  const wanted = new Set((query.get('services') || '').split(','));
  const id = query.get('account') || undefined;
  return {provider: provider as Provider, id: id && /^[A-Za-z0-9_-]{8,200}$/.test(id) ? id : undefined,
    services: Object.fromEntries(serviceKeys.map(key => [key, wanted.has(key)])) as Services};
}
const messages: Record<string, string> = {
  connected: 'Sign-in finished. Check the account and enabled services below. If you started from the Pacifica app, you can go back to it now.',
  declined: 'The provider did not grant access. You can connect again when ready.',
  'wrong-account': 'Choose the original account when reconnecting.',
  invalid: 'This connection request expired. Start again below.',
  failed: 'The provider connection could not finish. Check permissions and try again.',
};

function syncLabel(account: AccountRow) {
  const last = account.lastSync ? 'Last synced ' + new Date(account.lastSync).toLocaleString() : 'First sync pending';
  if (account.calendarDelivery === 'push') return last + ' · Google Calendar notifications registered';
  if (account.calendarDelivery === 'scheduled') return last + ' · Calendar updates on a schedule';
  return last;
}

export function ConnectedHealth({onSettings}: {onSettings: () => void}) {
  const developerTools = useDeveloperTools();
  const [state, setState] = useState<AccountOverview | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const load = () => void connectedOverview().then(value => {
      if (active) {setState(value); setError('');}
    }).catch(error => {if (active) setError(errorText(error));});
    load();
    window.addEventListener(connectionChanged, load);
    return () => {active = false; window.removeEventListener(connectionChanged, load);};
  }, []);
  return <section className={styles.health}>
    <header><h3>Connected mail and calendars</h3><button type="button" onClick={onSettings}>Manage accounts</button></header>
    {error ? <p role="status">{error}</p> : !state ? <p role="status">Checking accounts…</p> : !state.accounts.length ? <p>No personal accounts connected.</p> :
      <ul>{state.accounts.map(account => <li key={account.id}><b>{account.email}</b><span>{stateLabel[account.state]}</span>
        {developerTools && <small>{syncLabel(account)}</small>}</li>)}</ul>}
  </section>;
}

export type AccountSelection = {provider: Provider; service: 'mail' | 'calendar'; name: string};
export default function ConnectedAccounts({callback, selection, overview, onClose}: {
  callback?: string; selection?: AccountSelection; overview?: AccountOverview | null; onClose?: () => void;
}) {
  const developerTools=useDeveloperTools();
  const [local, setState] = useState<AccountOverview | null>(null);
  const standalone = overview === undefined;
  const state = standalone ? local : overview;
  const [attempt, setAttempt] = useState<{provider: Provider; id?: string; email?: string} | null>(() =>
    selection && !overview?.accounts.some(row => row.provider === selection.provider)
      ? {provider: selection.provider} : null);
  const [requested, setServices] = useState<Services>(selection ?
    {mail: selection.service === 'mail', calendar: selection.service === 'calendar', mailWrite: false} : defaults);
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [notice, setNotice] = useState(callback && Object.hasOwn(messages, callback) ? messages[callback] : '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [shown, setShown] = useState(10);

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!standalone) return;
    try { const overview = await connectedOverview(signal); if (!signal?.aborted) setState(overview); }
    catch (error) { if (!signal?.aborted) setError(errorText(error)); }
  }, [standalone]);
  useEffect(() => {
    const request = browserConnectRequest();
    if (!request || desktopBridge()?.openInBrowser) return;
    const url = new URL(window.location.href);
    ['connect', 'services', 'account'].forEach(key => url.searchParams.delete(key));
    history.replaceState(null, '', url.pathname + url.search);
    setBusy('connect'); setNotice('Opening ' + providerNames[request.provider] + ' sign-in…');
    void connectedPost<{url?: string}>('accounts', {action: 'connect', ...request}).then(response => {
      if (response.url) window.location.assign(response.url);
      else {setBusy(''); setNotice(messages.connected); window.dispatchEvent(new Event(connectionChanged));}
    }).catch(error => {setBusy(''); setNotice(''); setError(errorText(error));});
  }, []);
  useEffect(() => {
    // Coming back to the app after finishing in the browser: show the new account right away.
    if (!standalone) return;
    const refresh = () => {if (document.visibilityState === 'visible') {void load(); window.dispatchEvent(new Event(connectionChanged));}};
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [load, standalone]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const configured = state?.providers;
  const mailReady = !!attempt && canConnect(configured, attempt.provider, 'mail');
  const calendarReady = !!attempt && canConnect(configured, attempt.provider, 'calendar');
  const services = {mail: mailReady && requested.mail, calendar: calendarReady && requested.calendar,
    mailWrite: mailReady && requested.mail && requested.mailWrite};
  function begin(provider: Provider, account?: AccountRow, addService?: 'mail' | 'calendar') {
    const available = provider === 'icloud' ? configured?.icloud : {mail: true, calendar: true};
    setAttempt({provider, id: account?.id, email: account?.email}); setLogin(account?.email || ''); setPassword(''); setError('');
    setServices(account ? (addService ? {...account.enabled, [addService]: true} : account.enabled) : (selection
      ? {mail: selection.service === 'mail', calendar: selection.service === 'calendar', mailWrite: false}
      : {mail: Boolean(available?.mail), calendar: Boolean(available?.calendar), mailWrite: false}));
  }
  async function connect(event: FormEvent) {
    event.preventDefault();
    if (!attempt || busy || !(services.mail || services.calendar)) return;
    setBusy('connect'); setError(''); setNotice('');
    try {
      const bridge = desktopBridge();
      if (attempt.provider !== 'icloud' && bridge?.openInBrowser) {
        const query = new URLSearchParams({connect: attempt.provider, services: serviceKeys.filter(key => services[key]).join(',')});
        if (attempt.id) query.set('account', attempt.id);
        await bridge.openInBrowser(window.location.origin + '/dashboard?' + query);
        setAttempt(null); setNotice('Finish connecting in your browser. This page updates when you come back.');
        return;
      }
      const response = await connectedPost<{url?: string}>('accounts', {
        action: 'connect', provider: attempt.provider, id: attempt.id, services,
        ...(attempt.provider === 'icloud' ? {login, password} : {}),
      });
      setPassword('');
      if (response.url) {window.location.assign(response.url); return;}
      setAttempt(null); setNotice(messages.connected);
      await load(); window.dispatchEvent(new Event(connectionChanged));
    } catch (error) {setError(errorText(error)); setPassword('');}
    finally {setBusy('');}
  }
  async function update(account: AccountRow, action: string, value: Record<string, unknown> = {}) {
    if (busy) return;
    const confirm = action !== 'disconnect' || window.confirm('Disconnect ' + account.email + ' from this workspace? External mail and events stay in the provider.');
    if (!confirm) return;
    setBusy(account.id); setNotice(''); setError('');
    try {
      const result = await connectedPost<Partial<AccountRow>>('accounts', {id: account.id, action, ...value});
      await load(); window.dispatchEvent(new Event(connectionChanged));
      if (action === 'disconnect') setNotice(account.email + ' disconnected.');
      if (action === 'sync') setNotice(result.state === 'connected' ? account.email + ' synced.' : stateLabel[result.state || 'syncing'] + ' · ' + account.email);
    } catch (error) { setError(errorText(error)); }
    finally {setBusy('');}
  }

  useEffect(() => {
    // The Add account list closes on Escape or a click elsewhere, like other menus.
    const close = (event: Event) => {
      document.querySelectorAll<HTMLDetailsElement>('details[data-add-account][open]').forEach(menu => {
        if (event instanceof KeyboardEvent ? event.key === 'Escape' : !menu.contains(event.target as Node)) menu.removeAttribute('open');
      });
    };
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', close);
    return () => {document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close);};
  }, []);

  const accounts = state?.accounts.filter(row => !selection || row.provider === selection.provider) ?? [];
  const available = selection && canConnect(configured, selection.provider, selection.service);
  const choices = providers.filter(provider => canConnect(configured, provider));
  return <section className={styles.accounts} aria-label="Connected accounts">
    <header className={styles.moduleHeader}><div><h2>{selection?.name ?? 'Connected accounts'}</h2><p>Mail and calendars are private to you in this workspace.</p></div>
      {selection && available && !attempt && <button type="button" disabled={Boolean(busy)} onClick={() => begin(selection.provider)}>Add account</button>}
      {!selection && choices.length > 0 && <details className={styles.menu} data-add-account><summary>Add account</summary><div>{choices.map(provider => {
        return <button key={provider} type="button" disabled={Boolean(busy)} onClick={event => {event.currentTarget.closest('details')?.removeAttribute('open'); begin(provider);}}>
          <span className={styles.providerBadge} data-provider={provider}>{providerInitial[provider]}</span>{providerNames[provider]}
        </button>;
      })}</div></details>}
    </header>
    {!state && !error && <p role="status">Loading connected accounts…</p>}
    {configured && !configured.storage && <p className={styles.notice}>{developerTools?'This deployment needs connected account storage before it can accept provider grants.':'New connections are temporarily unavailable. Try again later.'}</p>}
    {notice && <p role="status" className={styles.notice}>{notice}</p>}
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {state?.legacy?.filter(provider => choices.includes(provider) && (!selection || selection.provider === provider)).map(provider => <div className={styles.legacy} key={provider}>
      <p>Your existing {providerNames[provider]} calendar is available in Calendar settings. Connect it here to grant personal calendar access.</p>
      <button type="button" disabled={!configured?.[provider] || Boolean(busy)} onClick={() => begin(provider)}>Connect {providerNames[provider]} calendar</button>
    </div>)}
    {attempt && (mailReady || calendarReady) && <form autoComplete="off" onSubmit={connect} className={styles.connectForm}>
      <h3>{attempt.id ? 'Reconnect ' + attempt.email : 'Connect ' + providerNames[attempt.provider]}</h3>
      <fieldset><legend>Services</legend>
        {mailReady && <label><input type="checkbox" checked={services.mail}
          onChange={event => setServices(old => ({...old, mail: event.target.checked, mailWrite: event.target.checked && old.mailWrite}))}/> Mail</label>}
        {calendarReady && <label><input type="checkbox" checked={services.calendar}
          onChange={event => setServices(old => ({...old, calendar: event.target.checked}))}/> Calendar</label>}
        {mailReady && <label><input type="checkbox" checked={services.mailWrite} disabled={!services.mail}
          onChange={event => setServices(old => ({...old, mailWrite: event.target.checked}))}/> Allow explicit mailbox actions</label>}
      </fieldset>
      {attempt.provider === 'icloud' && <div className={styles.appleCredentials}>
        <label>Primary iCloud Mail address<input required type="email" autoComplete="off" value={login} onChange={event => setLogin(event.target.value)}/></label>
        <label>Apple app-specific password<input required type="password" autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)}/></label>
        <a href="https://account.apple.com/" target="_blank" rel="noreferrer">Create an app-specific password</a>
      </div>}
      <div className={styles.buttons}><button type="submit" className={styles.primary} disabled={Boolean(busy) || !(services.mail || services.calendar)}>{busy === 'connect' ? 'Connecting…' : 'Continue'}</button>
        <button type="button" disabled={Boolean(busy)} onClick={() => {setAttempt(null); setPassword(''); if (!accounts.length) onClose?.();}}>Cancel</button></div>
    </form>}
    {state && !accounts.length && !attempt && <p className={styles.empty}>{choices.length ? 'Add an account to start syncing your mail and calendars.' : 'No connected mail or calendar accounts.'}</p>}
    <div className={styles.accountList}>{accounts.slice(0, shown).map(account =>
      <article className={styles.account} key={account.id}>
        <header><span className={styles.providerBadge} data-provider={account.provider}>{providerInitial[account.provider]}</span><div><h3>{account.name || account.email}</h3>
          <p>{account.name && account.name !== account.email && account.email + ' · '}{providerNames[account.provider]}</p></div><span className={styles.statusPill} data-state={account.state}>{stateLabel[account.state]}</span></header>
        <p>{[account.enabled.mail && 'Mail', account.enabled.calendar && 'Calendar', account.enabled.mailWrite && 'Mailbox actions'].filter(Boolean).join(' · ')}</p>
        {developerTools && <small>{syncLabel(account)}</small>}
        {account.retryAt && account.retryAt > Date.now() ? <small>Retry after {new Date(account.retryAt).toLocaleTimeString()}</small> : null}
        <div className={styles.buttons}><button type="button" disabled={Boolean(busy) || account.state === 'reconnect'} onClick={() => void update(account, 'sync')}>{busy === account.id ? 'Working…' : 'Sync now'}</button>
          {selection && available && !account.enabled[selection.service] && <button type="button" disabled={Boolean(busy)}
            onClick={() => begin(account.provider, account, selection.service)}>Add {selection.service} access</button>}
          {choices.includes(account.provider) && <button type="button" disabled={Boolean(busy)} onClick={() => begin(account.provider, account)}>Reconnect</button>}
          <button type="button" disabled={Boolean(busy)} onClick={() => void update(account, 'disconnect')}>Disconnect</button></div>
        <details className={styles.options}><summary>Permissions and views</summary>
          <div className={styles.checks}>{(['mail', 'calendar', 'mailWrite'] as const).map(service => <label key={service}>
            <input type="checkbox" checked={account.enabled[service]} disabled={Boolean(busy) || !account.granted[service] ||
              service === 'mailWrite' && !account.enabled.mail || service === 'mail' && !account.enabled.calendar && account.enabled.mail ||
              service === 'calendar' && !account.enabled.mail && account.enabled.calendar}
              onChange={event => void update(account, 'options', {services: {...account.enabled, [service]: event.target.checked}})}/>
              {{mail: 'Mail', calendar: 'Calendar', mailWrite: 'Mailbox actions'}[service]}</label>)}</div>
          {account.provider !== 'google' && account.enabled.mail && <label className={styles.mapping}>Updates folder
            <select value={account.updates || ''} disabled={Boolean(busy)} onChange={event => void update(account, 'options', {updates: event.target.value})}>
              <option value="">Choose a folder</option>{account.folders.filter(folder => !['drafts', 'junk', 'trash'].includes(folder.special || '')).map(folder =>
                <option key={folder.id} value={folder.id}>{folder.path || folder.name}</option>)}
            </select></label>}
          {account.provider === 'google' && account.enabled.mail && <p>The Updates mailbox shows Gmail’s own Updates tab.</p>}
        </details>
      </article>)}</div>
    {accounts.length > shown && <button type="button" onClick={() => setShown(value => value + 10)}>Show more accounts</button>}
  </section>;
}
