'use client';

import Icon from '../Icon';
import {useCallback, useEffect, useRef, useState, type FormEvent} from 'react';
import {defaultPreferences, providerNames, type MailAction, type MailDetail, type MailRow, type MailView, type Preferences} from '../../lib/connected/types';
import {connectedOverview, connectedPost, connectedRequest, connectionChanged, errorText, type AccountOverview} from './client';
import {clearMailCache, readMailCache, writeMailCache} from './mail-cache';
import {useDeveloperTools} from '../DeveloperTools';
import Linkified from '../Linkified';
import styles from './Connected.module.css';

type Page = {rows: MailRow[]; next?: string; coverage: Array<{connection: string; account: string; status: string; reason?: string}>};
type Search = {q: string; from: string; subject: string; start: string; end: string; attachments: boolean};
const emptySearch: Search = {q: '', from: '', subject: '', start: '', end: '', attachments: false};
const viewLabel: Record<MailView, string> = {
  all: 'All Mail', starred: 'Starred', updates: 'Updates', inbox: 'Inbox', unread: 'Unread', sent: 'Sent', archive: 'Archive',
  drafts: 'Drafts', junk: 'Spam / Junk', trash: 'Trash', folder: 'Folder or label',
};
/** Outline glyphs like Apple Mail's sidebar (24px grid, stroke follows text color). */
const mailboxGlyph: Record<MailView, string> = {
  inbox: 'M3 13h5l1.5 3h5L16 13h5M5 5h14l2 8v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5Z',
  unread: 'M12 12m-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0',
  all: 'M4 7h16M4 12h16M4 17h16',
  starred: 'm12 4 2.4 5 5.4.6-4 3.7 1.1 5.4L12 16l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6Z',
  updates: 'M12 4v4m0 8v4M4 12h4m8 0h4M6.3 6.3l2.8 2.8m5.8 5.8 2.8 2.8m0-11.4-2.8 2.8m-5.8 5.8-2.8 2.8',
  sent: 'M21 3 10 14M21 3l-7 18-4-7-7-4Z',
  archive: 'M3 5h18v4H3zM5 9v10h14V9M10 13h4',
  drafts: 'M14 3H6v18h12V7Zm0 0v4h4M9 13h6M9 17h4',
  junk: 'M12 3 21 19H3ZM12 10v4m0 3v.01',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  folder: 'M3 6h6l2 2h10v11H3Z',
};
function MailboxIcon({view}: {view: MailView}) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={mailboxGlyph[view]}/></svg>;
}
const primary: MailView[] = ['all', 'starred', 'updates'];
const folders: MailView[] = ['inbox', 'unread', 'sent', 'archive', 'drafts', 'junk', 'trash'];
const rowKey = (row: MailRow) => JSON.stringify([row.connection, row.id]);
const newMailWindow = 10 * 60 * 1000;
const newestAt = (rows: MailRow[]) => rows.reduce((newest, row) => Math.max(newest, Number(row.at) || 0), 0);
/** New mail goes on top of the list already on screen; rows already shown are kept, the "load more" cursor too. */
export function mergeNewMail(previous: Page | null, fresh: Page): Page | null {
  if (!previous) return fresh;
  const known = new Set(previous.rows.map(rowKey));
  const added = fresh.rows.filter(row => !known.has(rowKey(row)));
  // A refresh can change which accounts responded even when no new mail arrived.
  if (!added.length) return {...previous, coverage: fresh.coverage};
  return {...previous, coverage: fresh.coverage, rows: [...added, ...previous.rows].sort((a, b) => b.at - a.at)};
}
const coverageLabel: Record<string, string> = {pending: 'More mail is available', unavailable: 'Incomplete', 'no-updates': 'No Updates mapping', searched: 'Searched'};

// Gmail-style list labels: "Google <no-reply@…>" shows as "Google"; today shows the time, older mail the date.
function senderName(sender: string) {
  const name = sender.replace(/\s*<[^>]*>\s*$/, '').replace(/^"(.*)"$/, '$1').trim();
  return name || sender;
}
function rowDate(at: number) {
  const date = new Date(at), now = new Date();
  if (date.toDateString() === now.toDateString()) return date.toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'});
  return date.toLocaleDateString(undefined, date.getFullYear() === now.getFullYear() ? {month: 'short', day: 'numeric'} : {year: 'numeric', month: 'short', day: 'numeric'});
}

// Shown like Gmail: the sender's HTML in a frame with no scripts, forms or same-origin access.
// Its own policy blocks everything but inline styles and https/data images; links open outside the app.
// The same short scroll bar as the rest of Pacifica. No scripts run in here, so a scroll-driven animation moves it.
const emailScroll = "@property --y{syntax:'<percentage>';inherits:false;initial-value:0%}@keyframes y{to{--y:100%}}html{animation:y linear;animation-timeline:scroll(root)}" +
  "::-webkit-scrollbar{width:10px;height:10px}::-webkit-scrollbar-button{display:none}::-webkit-scrollbar-thumb{--y:inherit;min-height:36px;border:2px solid transparent;" +
  "background:linear-gradient(#8a8a8a,#8a8a8a) 50% var(--y)/6px 32px no-repeat padding-box}::-webkit-scrollbar-thumb:horizontal{background-size:32px 6px;background-position:50%}";
const emailFrame = "<!doctype html><html><head><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; font-src https: data:\"><meta name=\"referrer\" content=\"no-referrer\"><base target=\"_blank\"><style>html,body{margin:0;background:#fff;color:#202124;font:14px/1.5 Arial,Helvetica,sans-serif;word-wrap:break-word}body{padding:18px}img{max-width:100%;height:auto}table{max-width:100%}pre{white-space:pre-wrap}" + emailScroll + "</style></head><body>";
function emailDocument(html: string) {
  return emailFrame + html + '</body></html>';
}

function SkeletonRows() {
  return <div className={styles.skeleton} role="status" aria-label="Loading mail">
    {Array.from({length: 8}, (_, index) => <div key={index} className={styles.skeletonRow} aria-hidden="true"><i/><i/><i/></div>)}
  </div>;
}

export default function ConnectedMail({source, onSettings, cacheScope = '', visible = true}: {source?: string; onSettings: () => void; cacheScope?: string; visible?: boolean}) {
  const developerTools = useDeveloperTools();
  const [mailboxesOpen, setMailboxesOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [overview, setOverview] = useState<AccountOverview | null>(null);
  const [choices, setChoices] = useState<Preferences>(defaultPreferences);
  const [draft, setDraft] = useState<Search>(emptySearch);
  const [search, setSearch] = useState<Search>(emptySearch);
  const [page, setPage] = useState<Page | null>(null);
  const pageRef = useRef<Page | null>(null);
  useEffect(() => { pageRef.current = page; }, [page]);
  const fullAt = useRef(0);
  const [active, setActive] = useState(source || '');
  const [detail, setDetail] = useState<MailDetail | null>(null);
  const [target, setTarget] = useState('');
  const [loading, setLoading] = useState(false);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [listError, setListError] = useState('');
  const [detailError, setDetailError] = useState('');
  const [notice, setNotice] = useState('');
  const [reload, setReload] = useState(0);
  const saved = useRef<Promise<unknown>>(Promise.resolve());
  const listRequest = useRef<AbortController | null>(null);
  const lastOpened = useRef<HTMLButtonElement | null>(null);
  const detailHeading = useRef<HTMLHeadingElement | null>(null);
  const [ready, setReady] = useState(false);
  const pageQuery = useRef('');

  // Show the last inbox from this device at once; the live list replaces it when it arrives.
  useEffect(() => {
    const cached = readMailCache<Page>(cacheScope);
    if (!cached) return;
    pageQuery.current = cached.query;
    setPage(current => current || cached.page);
    // Highlight the mailbox that list belongs to until the saved preferences arrive.
    const saved = cached.choices as Preferences | undefined;
    if (saved && typeof saved.view === 'string' && Array.isArray(saved.selected)) setChoices(current => current === defaultPreferences ? saved : current);
  }, [cacheScope]);

  useEffect(() => {
    const controller = new AbortController();
    const load = () => void connectedOverview(controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setOverview(data); setChoices(data.preferences); setReady(true);
    }).catch(error => {if (!controller.signal.aborted) setListError(errorText(error));});
    load();
    window.addEventListener(connectionChanged, load);
    return () => {controller.abort(); window.removeEventListener(connectionChanged, load);};
  }, []);
  useEffect(() => { if (source) setActive(source); }, [source]);
  // Kept ready in the background: opening Email again refreshes the list in place (only new mail changes it).
  // Coming back to Email only asks for mail newer than the newest row on screen and adds it on top; a full re-read
  // happens at launch, after a mailbox action, on Retry, and at most every 10 minutes.
  const shown = useRef(visible);
  const quick = useRef(false);
  useEffect(() => { if (visible && !shown.current) {quick.current = true; setReload(value => value + 1);} shown.current = visible; }, [visible]);

  function select(value: Preferences) {
    setActive(''); setDetail(null); setReading(false); setDetailError('');
    setChoices(value); setNotice('');
    saved.current = saved.current.catch(() => undefined).then(() => connectedPost<Preferences>('accounts', {action: 'preferences', ...value}))
      .catch(error => setNotice(errorText(error)));
  }

  const storageReady = overview?.providers.storage;
  const loadMail = useCallback(async (cursor?: string) => {
    if (!storageReady) return;
    listRequest.current?.abort();
    const controller = new AbortController();
    listRequest.current = controller;
    setLoading(true); setListError('');
    const query = new URLSearchParams(cursor ? {cursor} : {
      view: choices.view, ...(choices.folder ? {folder: choices.folder} : {}),
      q: search.q, from: search.from, subject: search.subject, start: search.start, end: search.end, attachments: String(search.attachments),
    });
    if (!cursor) choices.selected.forEach(id => query.append('account', id));
    const key = query.toString();
    // Same mailbox as what's on screen: keep it up while refreshing. Different one: placeholders.
    if (!cursor && pageQuery.current !== key) { setPage(null); pageQuery.current = key; fullAt.current = 0; }
    const shownRows = pageRef.current?.rows || [];
    const since = !cursor && quick.current && shownRows.length && Date.now() - fullAt.current < newMailWindow ? newestAt(shownRows) : 0;
    quick.current = false;
    try {
      const data = await connectedRequest<Page>('mail?' + key + (since ? '&since=' + since : ''), {signal: controller.signal});
      if (controller.signal.aborted) return;
      if (since) {
        const merged = mergeNewMail(pageRef.current, data);
        if (merged && merged !== pageRef.current) { setPage(merged); writeMailCache(cacheScope, key, merged, choices); }
        return;
      }
      if (!cursor) { fullAt.current = Date.now(); writeMailCache(cacheScope, key, data, choices); }
      setPage(previous => cursor && previous ? {...data, rows: [...new Map([...previous.rows, ...data.rows].map(row => [rowKey(row), row])).values()]} : data);
    } catch (error) { if (!controller.signal.aborted) setListError(errorText(error)); }
    finally { if (!controller.signal.aborted) setLoading(false); }
  }, [cacheScope, choices, search, storageReady]);
  useEffect(() => {
    if (ready) void loadMail();
    return () => listRequest.current?.abort();
  }, [loadMail, ready, reload]);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    setReading(true); setDetailError(''); setDetail(null); setTarget('');
    void connectedRequest<MailDetail>('mail?source=' + encodeURIComponent(active), {signal: controller.signal}).then(data => {
      if (!controller.signal.aborted) setDetail(data);
    }).catch(error => {
      if (!controller.signal.aborted) setDetailError(errorText(error));
    }).finally(() => { if (!controller.signal.aborted) setReading(false); });
    return () => controller.abort();
  }, [active]);
  useEffect(() => { if (detail) detailHeading.current?.focus({preventScroll: true}); }, [detail]);
  useEffect(() => {
    if (!active || !visible) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || (event.target instanceof HTMLElement && event.target.closest('input,select,textarea'))) return;
      setActive(''); setDetail(null); setDetailError(''); setReading(false);
      requestAnimationFrame(() => lastOpened.current?.focus());
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [active, visible]);

  const accounts = (overview?.accounts || []).filter(account => account.enabled.mail);
  const chosen = choices.selected.length ? accounts.filter(account => choices.selected.includes(account.id)) : accounts;
  const scoped = chosen.length === 1 ? chosen[0] : undefined;
  const currentAccount = accounts.find(account => account.id === detail?.connection);
  const updates = chosen.map(account => ({
    account: account.email, source: account.provider === 'google' ? 'Gmail Updates' : account.folders.find(folder => folder.id === account.updates)?.name,
  }));
  const unavailable = page?.coverage.filter(item => item.status === 'unavailable').length || 0;
  const needsFolder = choices.view === 'updates' && updates.some(item => !item.source);
  const missingAllFolders = needsFolder && updates.every(item => !item.source);
  const moves = (currentAccount?.folders || []).filter(folder => folder.kind !== 'category' && (currentAccount?.provider !== 'google' ||
    folder.id === 'INBOX' || folder.id.startsWith('Label_')) && !['drafts', 'sent', 'trash', 'junk'].includes(folder.special || ''));

  async function write(action: MailAction) {
    if (!detail || busy) return;
    if (action === 'trash' && !window.confirm('Move this message from ' + detail.account + ' to Trash?')) return;
    setBusy(true); setDetailError(''); setNotice('');
    try {
      const {message} = await connectedPost<{message: MailRow | null}>('mail', {source: detail.source, action,
        ...(action === 'move' ? {folder: target} : {}), ...(action === 'trash' ? {confirm: true} : {})});
      if (message) setDetail(value => value?.source === detail.source ? {...value, ...message} : value);
      setNotice('Updated in ' + detail.account + '.'); setReload(value => value + 1);
    } catch (error) { setDetailError(errorText(error)); }
    finally {setBusy(false);}
  }

  const submit = (event: FormEvent) => {event.preventDefault(); setSearch({...draft});};
  function back() {
    setActive(''); setDetail(null); setDetailError(''); setReading(false);
    requestAnimationFrame(() => lastOpened.current?.focus());
  }

  return <section className={styles.mail} aria-label="Connected mail">
    <header className={styles.moduleHeader}><h1>Email</h1><div>
      <button type="button" className={styles.mobileMailboxes} aria-controls="pacifica-mailboxes" aria-expanded={mailboxesOpen} onClick={()=>setMailboxesOpen(open=>!open)}>Mailboxes</button>
      </div></header>
    <div className={styles.emailLayout}><aside id="pacifica-mailboxes" className={styles.mailboxes} data-open={mailboxesOpen} aria-label="Mailboxes">
      <h2>Mailboxes</h2>
      <nav aria-label="Mail folders">{[...folders.slice(0,2), ...primary, ...folders.slice(2)].map(view =>
        <button key={view} type="button" aria-pressed={choices.view===view} onClick={()=>{select({...choices,view,folder:undefined});setMailboxesOpen(false);}}><MailboxIcon view={view}/>{viewLabel[view]}</button>)}</nav>
      <h2>Accounts</h2><div className={styles.mailAccounts}>
        <button type="button" aria-pressed={!choices.selected.length} onClick={()=>select({...choices,selected:[],folder:undefined,view:choices.view==='folder'?'inbox':choices.view})}>All accounts</button>
        {accounts.map(account=><label key={account.id}><input type="checkbox" checked={choices.selected.includes(account.id)} onChange={event=>{
          const selected=event.target.checked?[...choices.selected,account.id]:choices.selected.filter(id=>id!==account.id);
          select({...choices,selected,folder:undefined,view:choices.view==='folder'?'inbox':choices.view});
        }}/><span>{account.email}<small>{providerNames[account.provider]}</small></span></label>)}
        {/* Adding or removing an account lives with the account list, like Mail (it replaced the "Manage accounts" link). */}
        <button type="button" className={styles.addAccount} onClick={onSettings}><Icon name="plus" size={16} inline/> Add account</button>
      </div>
      {scoped&&scoped.folders.some(folder=>!folder.special)&&<><h2>Folders &amp; labels</h2><nav aria-label="Account folders">{scoped.folders.filter(folder=>!folder.special).map(folder=>
        <button key={folder.id} type="button" aria-pressed={choices.view==='folder'&&choices.folder===folder.id} onClick={()=>{select({...choices,view:'folder',folder:folder.id});setMailboxesOpen(false);}}><MailboxIcon view="folder"/>{folder.path||folder.name}</button>)}</nav></>}
    </aside><div className={styles.mailContent}>
    <form onSubmit={submit} className={styles.search} role="search">
      <div className={styles.searchField}><svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>
        <input type="search" aria-label="Search mail" placeholder="Search" value={draft.q} onChange={event => setDraft(old => ({...old, q: event.target.value}))}/>
        {(draft.q||search.q)&&<button type="button" className={styles.searchClear} aria-label="Clear search" onClick={() => {setDraft(emptySearch); setSearch(emptySearch);}}><Icon name="close" size={18}/></button>}</div>
      <button type="button" className={styles.filterToggle} aria-pressed={filtersOpen} aria-controls="mail-search-filters" onClick={()=>setFiltersOpen(open=>!open)}>Filters</button>
      {filtersOpen&&<div id="mail-search-filters" className={styles.advanced}>
        <label>Sender<input value={draft.from} onChange={event => setDraft(old => ({...old, from: event.target.value}))}/></label>
        <label>Subject<input value={draft.subject} onChange={event => setDraft(old => ({...old, subject: event.target.value}))}/></label>
        <label>From date (UTC)<input type="date" value={draft.start} onChange={event => setDraft(old => ({...old, start: event.target.value}))}/></label>
        <label>Through date (UTC)<input type="date" value={draft.end} onChange={event => setDraft(old => ({...old, end: event.target.value}))}/></label>
        <label className={styles.check}><input type="checkbox" checked={draft.attachments} onChange={event => setDraft(old => ({...old, attachments: event.target.checked}))}/> Has attachment</label>
        <button type="submit" className={styles.applyFilters}>Search</button>
      </div>}
    </form>
    <div className={styles.mailScope}><b>{choices.view === 'folder' ? scoped?.folders.find(folder => folder.id === choices.folder)?.name || viewLabel.folder : viewLabel[choices.view]}</b>
      <span>{scoped?.email || (choices.selected.length ? chosen.length + ' selected accounts' : 'All accounts')}
        {search.start || search.end ? ' · ' + (search.start || 'Any earlier date') + ' to ' + (search.end || 'present') : ''}</span>
      {choices.view === 'all' && <small>Includes sent and archived mail. Drafts, spam and trash have their own views.</small>}
    </div>
    {developerTools && choices.view === 'updates' && updates.length > 0 && <details className={styles.coverage} open={missingAllFolders}>
      <summary>Updates sources ({updates.filter(item => item.source).length} of {updates.length})</summary>
      <ul>{updates.map(item => <li key={item.account}>{item.account} · {item.source || 'No mapping'}</li>)}</ul>
      {updates.some(item => !item.source) && <button type="button" onClick={onSettings}>Set up mapping</button>}
    </details>}
    {developerTools && page?.coverage.length ? <details className={styles.coverage}>
      <summary>Search coverage</summary><ul>{page.coverage.map(item => <li key={item.connection}>{item.account} · {coverageLabel[item.status] || item.status}
        {item.reason && <small>{item.reason}</small>}</li>)}</ul>
    </details> : null}
    {!developerTools && needsFolder && <p className={styles.notice}>
      {missingAllFolders ? 'Updates needs a folder.' : 'Some accounts need an Updates folder.'}{' '}
      <button type="button" onClick={onSettings}>Choose folder</button>
    </p>}
    {!listError && unavailable > 0 && <p className={styles.notice} role="status">
      {unavailable === page?.coverage.length ? 'Couldn’t load mail.' : 'Some accounts couldn’t be checked. Messages may be missing.'}{' '}
      <button type="button" disabled={loading} onClick={() => setReload(value => value + 1)}>Retry</button>
    </p>}
    {listError && <p role="alert" className={styles.error}>{listError}</p>}
    {notice && <p role="status" className={styles.notice}>{notice}</p>}
    <div className={styles.mailGrid} data-reading={Boolean(active)}>
      <div className={styles.messageList} aria-label="Messages" aria-busy={loading}>
        {!page && !listError && (loading || !ready) && <SkeletonRows/>}
        {!loading && !listError && !unavailable && !missingAllFolders && (page?.rows.length === 0 || ready && !accounts.length) && <p className={styles.empty}>{accounts.length ? 'No messages in this view.' : 'Connect a mail account to start.'}</p>}
        {page?.rows.map(row => <button key={rowKey(row)} type="button" aria-pressed={detail ? rowKey(detail) === rowKey(row) : active === row.source}
          onClick={event => {lastOpened.current = event.currentTarget; setActive(row.source);}} className={styles.message} data-unread={row.unread}
          title={row.account + (row.unread ? ' · Unread' : '')}>
          <b className={styles.sender}>{row.starred && <span className={styles.star} role="img" aria-label="Starred"><Icon name="starFill" size={14} inline/> </span>}{senderName(row.sender || row.account)}</b>
          <span className={styles.line}><strong>{row.subject || '(No subject)'}</strong>{row.preview && <span className={styles.snippet}> – {row.preview}</span>}</span>
          <span className={styles.meta}>{row.hasAttachments && <span role="img" aria-label="Has attachment"><Icon name="clip" size={14} inline/></span>}<time dateTime={new Date(row.at).toISOString()}>{rowDate(row.at)}</time>{row.unread && <span className={styles.srOnly}>Unread</span>}</span>
        </button>)}
        {page?.next && <button className={styles.moreButton} type="button" disabled={loading} onClick={() => void loadMail(page.next)}>{loading ? 'Loading…' : 'Load more'}</button>}
        {listError && <button className={styles.moreButton} type="button" onClick={() => setReload(value => value + 1)}>Retry</button>}
      </div>
      <article className={styles.reader} aria-label="Reading pane" aria-busy={reading}>
        <button className={styles.back} type="button" onClick={back}><Icon name="back" size={16} inline/> Back to messages</button>
        {reading && <p role="status">Opening message…</p>}
        {detailError && <p role="alert" className={styles.error}>{detailError}</p>}
        {detail && <><header className={styles.detailHeader}><p>{detail.account} · {providerNames[detail.provider]}</p>
          <h2 ref={detailHeading} tabIndex={-1}>{detail.subject || '(No subject)'}</h2>
          <div><b>{detail.sender}</b><time dateTime={new Date(detail.at).toISOString()}>{new Date(detail.at).toLocaleString()}</time></div>
          {detail.recipients.length > 0 && <p>To {detail.recipients.join(', ')}</p>}
          {detail.flag === 'complete' && <p>Follow-up complete</p>}
          {detail.link && <a href={detail.link} target="_blank" rel="noreferrer">Open in {providerNames[detail.provider]}</a>}</header>
          {currentAccount?.actions.length ? <div className={styles.buttons} aria-label={'Actions for ' + detail.account}>
            <button type="button" disabled={busy} onClick={() => void write(detail.starred ? 'unstar' : 'star')}>{detail.starred ? 'Remove star' : 'Star'}</button>
            <button type="button" disabled={busy} onClick={() => void write(detail.unread ? 'read' : 'unread')}>{detail.unread ? 'Mark read' : 'Mark unread'}</button>
            {currentAccount.actions.includes('archive') && <button type="button" disabled={busy} onClick={() => void write('archive')}>Archive</button>}
            {currentAccount.actions.includes('trash') && detail.excluded !== 'trash' && <button type="button" disabled={busy} onClick={() => void write('trash')}>Move to Trash</button>}
            {currentAccount.actions.includes('move') && moves.length > 0 && <><select aria-label="Move to" value={target} onChange={event => setTarget(event.target.value)}>
              <option value="">Move to…</option>{moves.map(folder => <option key={folder.id} value={folder.id}>{folder.path || folder.name}</option>)}</select>
              <button type="button" disabled={!target || busy} onClick={() => void write('move')}>Move</button></>}
          </div> : null}
          {detail.html ? <iframe className={styles.htmlBody} title={'Message: ' + (detail.subject || '(No subject)')}
            sandbox="allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer" srcDoc={emailDocument(detail.html)}/>
            : <div className={styles.body}>{detail.text ? <Linkified text={detail.text}/> : 'No text available.'}</div>}
          {detail.attachments.length > 0 && <section><h3>Attachments</h3><ul className={styles.attachments}>{detail.attachments.map(item =>
            <li key={item.id}><a href={item.download}>{item.name}</a></li>)}</ul></section>}
          {detail.related.length > 0 && <section><h3>Other messages in this thread</h3><ul className={styles.attachments}>{detail.related.map(row =>
            <li key={rowKey(row)}><button type="button" onClick={() => setActive(row.source)}>{row.sender} · {row.subject || '(No subject)'}</button></li>)}</ul></section>}
        </>}
      </article>
    </div></div></div>
  </section>;
}
