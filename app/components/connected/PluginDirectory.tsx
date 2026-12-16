'use client';

import {useCallback, useEffect, useRef, useState, type ReactNode} from 'react';
import type {PluginApp, PluginAccount} from '../../lib/connected/plugin-bridge';
import ConnectedAccounts from './ConnectedAccounts';
import {connectedOverview, connectedPost, connectedRequest, connectionChanged, errorText, type AccountOverview} from './client';
import {categories, directoryUrl, entryStatus, isReady, liveEntry, pluginUrl, searchPlugins, type BridgeStatus, type Entry} from './plugin-catalog';
import PluginIcon from './PluginIcon';
import styles from './PluginDirectory.module.css';

type Tab = 'Discover' | 'Manage' | 'Workspace' | 'More apps';
const services: Record<string, string> = {
  Gmail: 'Read and organize Gmail', 'Outlook Email': 'Microsoft 365 and Outlook.com', 'iCloud Mail': 'Read and organize iCloud Mail',
  'Google Calendar': 'View Google events', 'Outlook Calendar': 'View Microsoft events', 'iCloud Calendar': 'View Apple events',
};
const descriptions: Record<string, string> = {
  'Google Drive': 'Files, Docs and Sheets', Dropbox: 'Cloud files and folders', Notion: 'Notes and databases', Asana: 'Projects and tasks',
  HubSpot: 'Contacts and deals', 'Zoho CRM': 'Customers and pipelines', 'Apollo.io': 'Sales prospecting', ZoomInfo: 'Company and contact data',
  Slack: 'Channels and conversations', Teams: 'Microsoft Teams', Zoom: 'Meetings and recordings', Granola: 'Meeting notes',
  Stripe: 'Payments and billing', 'Intuit QuickBooks': 'Accounting and invoices', Canva: 'Designs and presentations',
  GitHub: 'Repositories and issues', Figma: 'Design and prototypes', Shopify: 'Store and orders', WordPress: 'Website content',
};
const external = {target: '_blank', rel: 'noopener noreferrer'} as const;

function PluginRow({entry, status, onOpen}: {entry: Entry; status: string; onOpen: () => void}) {
  return <button type="button" className={styles.row} onClick={onOpen} aria-label={entry.name + ', ' + status}>
    <PluginIcon name={entry.name}/>
    <span className={styles.caption}><b>{entry.name}</b><small>{services[entry.name] || descriptions[entry.name] || entry.category}</small></span>
    <span className={styles.action} data-status={status}>{status}{status === 'ChatGPT' && <span aria-hidden="true"> ↗</span>}</span>
  </button>;
}

function MoreApps({onOpen, bridge, initial}: {onOpen: (entry: Entry) => void; bridge: BridgeStatus; initial: string}) {
  const [query, setQuery] = useState(initial.slice(0, 90));
  const [result, setResult] = useState<{apps: PluginApp[]; more: boolean; page: number; query: string}>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function browse(page: number, term: string) {
    setBusy(true); setError('');
    try {
      const data = await connectedPost<{apps: PluginApp[]; more: boolean}>('plugins', {action: 'browse', page, query: term});
      setResult({...data, page, query: term});
    } catch (e) {setError(errorText(e));}
    finally {setBusy(false);}
  }
  return <>
    <form className={styles.controls} onSubmit={e => {e.preventDefault(); void browse(1, query);}}>
      <input type="search" placeholder="Search Pipedream apps" aria-label="Search Pipedream apps" maxLength={90} value={query} onChange={e => setQuery(e.target.value)}/>
      <button className={styles.primary} disabled={busy}>Search apps</button>
    </form>
    {!result && <p>Search by app name or leave the field blank to browse Pipedream’s live directory.</p>}
    {busy && <p role="status">Checking available apps…</p>}
    {error && <p role="alert">{error}</p>}
    {result && <>
      {!result.apps.length && <p>No apps found. Try a shorter name.</p>}
      <div className={styles.grid}>{result.apps.map(app => {
        const entry = liveEntry(app);
        return <PluginRow key={app.slug} entry={entry} status={entryStatus(entry, null, bridge)} onOpen={() => onOpen(entry)}/>;
      })}</div>
      <div className={styles.controls}>
        {result.page > 1 && <button disabled={busy} onClick={() => void browse(result.page - 1, result.query)}>Previous</button>}
        {result.more && <button disabled={busy} onClick={() => void browse(result.page + 1, result.query)}>Next page</button>}
      </div>
    </>}
  </>;
}

export default function PluginDirectory({callback = '', children, onInstagram}: {
  callback?: string; children?: ReactNode; onInstagram?: () => void;
}) {
  const [tab, setTab] = useState<Tab>(() => callback === 'gmail' && children ? 'Workspace' : callback ? 'Manage' : 'Discover');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [onlyHere, setOnlyHere] = useState(false);
  const [selected, setSelected] = useState<Entry>();
  const [overview, setOverview] = useState<AccountOverview | null>(null);
  const [bridge, setBridge] = useState<BridgeStatus | null>(null);
  const [accountError, setAccountError] = useState('');
  const [bridgeError, setBridgeError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const lastButton = useRef<HTMLElement | null>(null);
  const detail = useRef<HTMLButtonElement>(null);
  const current = useRef<AbortController | null>(null);
  const refresh = useCallback(() => {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    const {signal} = controller;
    // A slow service must not hold up search or erase results from the other check.
    const timeout = setTimeout(() => controller.abort(new Error('Connection check timed out.')), 12000);
    signal.addEventListener('abort', () => clearTimeout(timeout), {once: true});
    const accounts = connectedOverview(signal).then(value => {
      if (!signal.aborted) {setOverview(value); setAccountError('');}
    }).catch(e => {
      if (current.current === controller) {setOverview(null); setAccountError(errorText(signal.reason ?? e));}
    });
    const plugins = connectedRequest<BridgeStatus>('plugins', {signal}).then(value => {
      if (!Array.isArray(value.accounts)) throw Error('Plugin status is unavailable.');
      if (!signal.aborted) {setBridge(value); setBridgeError('');}
    }).catch(e => {
      if (current.current === controller) {setBridge(null); setBridgeError(errorText(signal.reason ?? e));}
    });
    void Promise.allSettled([accounts, plugins]).then(() => clearTimeout(timeout));
  }, []);
  const retry = () => {
    setAccountError('');
    setBridgeError('');
    refresh();
  };
  useEffect(() => {
    const focus = () => {if (document.visibilityState === 'visible') refresh();};
    refresh();
    window.addEventListener(connectionChanged, refresh);
    window.addEventListener('focus', focus);
    return () => {
      current.current?.abort();
      current.current = null;
      window.removeEventListener(connectionChanged, refresh);
      window.removeEventListener('focus', focus);
    };
  }, [refresh]);
  useEffect(() => {if (selected) detail.current?.focus();}, [selected]);
  const open = (entry: Entry) => {
    lastButton.current = document.activeElement as HTMLElement;
    setActionError(''); setSelected(entry);
  };
  const close = () => {
    setSelected(undefined); setActionError('');
    requestAnimationFrame(() => lastButton.current?.focus());
  };
  async function connect(slug: string) {
    if (busy) return;
    setBusy(true); setActionError('');
    try {
      const {url} = await connectedPost<{url: string}>('plugins', {action: 'connect', slug});
      window.location.assign(url);
    } catch (e) {setActionError(errorText(e)); setBusy(false);}
  }
  async function disconnect(account: PluginAccount) {
    if (busy || !window.confirm('Disconnect ' + account.label + ' from Pacifica?')) return;
    setBusy(true); setActionError('');
    try {
      await connectedPost('plugins', {action: 'disconnect', id: account.id});
      setBridge(old => old && {...old, accounts: old.accounts.filter(row => row.id !== account.id)});
      refresh();
    } catch (e) {setActionError(errorText(e));}
    finally {setBusy(false);}
  }
  const accounts = bridge?.accounts ?? [];
  const matches = searchPlugins(query, category, onlyHere, Boolean(bridge?.configured));
  const preview = !category && !query.trim();
  const selection = selected?.selection;
  const tabs: Tab[] = ['Discover', 'Manage'];
  if (bridge?.configured) tabs.push('More apps');
  if (children) tabs.push('Workspace');
  const accountList = (rows: PluginAccount[]) => rows.map(row => <div key={row.id} className={styles.account}>
    <PluginIcon name={row.name}/><span className={styles.caption}><b>{row.label}</b>
      <small>{row.name} · {row.state === 'connected' ? 'Connected' : row.state === 'reconnect' ? 'Reconnect needed' : 'Status unknown'}</small></span>
    {row.state === 'reconnect' && <button disabled={busy} onClick={() => void connect(row.slug)}>Reconnect</button>}
    <button disabled={busy} onClick={() => void disconnect(row)}>Disconnect</button>
  </div>);

  return <div id={styles.catalog} onKeyDown={e => {if (e.key === 'Escape' && selected && !busy) close();}}>
    <div className={styles.heading}><h2>Plugins</h2><button type="button" onClick={retry}>Refresh</button></div>
    <nav className={styles.tabs} aria-label="Plugin views">{tabs.map(name =>
      <button type="button" key={name} aria-pressed={tab === name && !selected} onClick={() => {
        setSelected(undefined); setActionError(''); setTab(name);
      }}>{name}</button>)}</nav>
    {(accountError || bridgeError) && <div role="alert" className={styles.note}>{accountError || bridgeError} <button onClick={retry}>Retry</button></div>}
    {actionError && <p role="alert">{actionError}</p>}
    {selected && <div className={styles.detail}>
      <button ref={detail} type="button" onClick={close}>Back to results</button>
      {selection && overview && (isReady(selection, overview) || overview.accounts.some(a => a.provider === selection.provider)) ?
        <ConnectedAccounts key={selected.id} overview={overview} selection={selection} onClose={close}/> :
        <div className={styles.summary}>
          <div className={styles.identity}><PluginIcon name={selected.name}/><h3>{selected.name}</h3></div>
          {selection ? <p>{!overview ? (accountError ? 'Retry the connection check to see account settings.' : 'Checking account settings…') : !overview.providers.storage
            ? 'An administrator needs to enable encrypted account storage for this workspace.'
            : selection.provider === 'icloud' ? 'An administrator needs to enable iCloud ' + selection.service + ' on this server. Once enabled, use an Apple app-specific password.'
            : 'An administrator needs to configure ' + (selection.provider === 'google' ? 'Google' : 'Microsoft') + ' sign-in and the Pacifica callback before you can connect.'}</p>
          : selected.slug && bridge?.configured ? <>
            <p>Authorize {selected.name} through Pipedream for your Pacifica account. Review the requested access before continuing. Linking an account does not import records or run automations.</p>
            {accountList(accounts.filter(a => a.slug === selected.slug))}
            <button type="button" className={styles.primary} disabled={busy} onClick={() => void connect(selected.slug!)}>
              {busy ? 'Working…' : accounts.some(a => a.slug === selected.slug) ? 'Add account' : 'Connect ' + selected.name}</button>
          </> : <p>{selected.slug ? 'This app needs Pipedream Connect set up on the Pacifica server.' : 'This listing is available through ChatGPT.'} Opening it in ChatGPT leaves your CRM data and accounts separate.</p>}
          {!selected.id.startsWith('live-') && <a href={pluginUrl(selected)} {...external}>Open {selected.name} in ChatGPT ↗</a>}
        </div>}
    </div>}
    {tab === 'Discover' && <div hidden={Boolean(selected)}>
      <div className={styles.controls}>
        <label className={styles.search}><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="10" cy="10" r="6.5"/><path d="M15 15l6 6"/></svg>
          <input type="search" value={query} aria-label="Search plugins" placeholder="Search plugins" onChange={e => setQuery(e.target.value)}/></label>
        <select value={category} aria-label="Plugin category" onChange={e => setCategory(e.target.value)}>
          <option value="">All categories</option>{categories.map(name => <option key={name}>{name}</option>)}
        </select>
        <button type="button" aria-pressed={onlyHere} onClick={() => setOnlyHere(!onlyHere)}>In Pacifica</button>
      </div>
      {!matches.length && <div className={styles.note} role="status">No matching plugins. <button onClick={() => {setQuery(''); setCategory(''); setOnlyHere(false);}}>Clear filters</button></div>}
      {categories.map(group => {
        const rows = matches.filter(item => item.category === group);
        if (!rows.length) return null;
        const limit = group === 'Email & calendar' ? 6 : 4;
        return <section className={styles.group} key={group}>
          <div className={styles.heading}><h3>{group}</h3>
            {preview && rows.length > limit && <button onClick={() => setCategory(group)} aria-label={'View all ' + group}>View all {rows.length}</button>}
            {category && <button onClick={() => setCategory('')}>All categories</button>}
          </div>
          <div className={styles.grid}>{rows.slice(0, preview ? limit : undefined).map(entry =>
            <PluginRow key={entry.id} entry={entry} status={entryStatus(entry, overview, bridge)} onOpen={() => open(entry)}/>)}</div>
        </section>;
      })}
      {bridge?.configured && query.trim() && <div className={styles.note}><button onClick={() => setTab('More apps')}>Look for more apps on Pipedream</button></div>}
      <a className={styles.footer} href={directoryUrl} {...external}>Browse the full ChatGPT directory ↗</a>
    </div>}
    {tab === 'Manage' && <>
      {callback === 'cancelled' && <p role="status">Sign-in didn’t finish. Choose the plugin to try again.</p>}
      {callback === 'return' && <p role="status">Check your connections below. Refresh if your account hasn’t appeared yet.</p>}
      {!accountError && <ConnectedAccounts callback={callback} overview={overview}/>}
      {bridge?.configured && <section className={styles.group}><h3>Other connected apps</h3>
        {accounts.length ? accountList(accounts) : <p>No accounts linked through Pipedream.</p>}</section>}
    </>}
    {tab === 'More apps' && <div hidden={Boolean(selected)}>{bridge?.configured && <MoreApps bridge={bridge} onOpen={open} initial={query}/>}</div>}
    {tab === 'Workspace' && <div className={styles.workspace}>
      {onInstagram && <div className={styles.heading}><h3>Instagram</h3><button onClick={onInstagram}>Manage in Vyra</button></div>}
      {children}
    </div>}
  </div>;
}
