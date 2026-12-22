'use client';

import Icon from '../../components/Icon';
import {useEffect, useRef, useState} from 'react';
import ConnectedAccounts from '../../components/connected/ConnectedAccounts';
import type {Comparison, ComparisonKind} from '../../lib/cove-comparison';
import {feedStatus, privateRequest, useArchonFeed} from './ActivityFeed';
import styles from './archon.module.css';

const modules = [['prime','Command'],['trading','Trading'],['stores','Stores'],['arbitrage','Arbitrage'],['marketing','Marketing Studio'],
  ['stenos','Stenos'],['code','Code Forge'],['lab','Research Lab'],['reverse','Reverse Engineering']] as const;

function timestamp(at: number) { return new Date(at).toLocaleString(undefined, {dateStyle:'short', timeStyle:'short'}); }

type LocalHost = {pairArchon?: (code: string) => Promise<boolean>;
  researchArchon?: (text: string) => Promise<{text: string; quote: string; model: string}>;
  localWriting?: {device: () => Promise<{model: string} | null>}};
const desktop = () => (window as Window & {pacificaDesktop?: LocalHost}).pacificaDesktop;

export default function PrivateWorkspace({workspaceUrl, initialRun}: {workspaceUrl: string | null; initialRun?: string}) {
  const {feed, error: feedError, loading, refresh} = useArchonFeed();
  const [tab, setTab] = useState(initialRun ? 'Compare with Dot' : 'Activity');
  const [filter, setFilter] = useState('All');
  const [code, setCode] = useState<{code: string; expiresAt: number} | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [problem, setProblem] = useState('');
  const [trial, setTrial] = useState<Comparison | null>(null);
  const [dot, setDot] = useState('');
  const [selectedModule, setSelectedModule] = useState('prime');
  const [source, setSource] = useState('');
  const [localAvailable, setLocalAvailable] = useState(false);
  const [note, setNote] = useState<{text: string; quote: string; model: string} | null>(null);
  useEffect(() => {
    let current = true;
    const host = desktop();
    if (host?.researchArchon) host.localWriting?.device().then(device => { if (current) setLocalAvailable(Boolean(device)); }).catch(() => {});
    return () => { current = false; };
  }, []);
  const lock = useRef(false);
  const copyField = useRef<HTMLTextAreaElement>(null);
  const expiry = code?.expiresAt;
  useEffect(() => {
    if (!expiry) return;
    const timer = setTimeout(() => setCode(null), Math.max(expiry - Date.now(), 0));
    return () => clearTimeout(timer);
  }, [expiry]);
  useEffect(() => {
    const id = initialRun;
    if (!id) return;
    const control = new AbortController();
    privateRequest<Comparison>(undefined, '?run=' + encodeURIComponent(id), control.signal).then(run => {
      if (!control.signal.aborted) { setTrial(run); setDot(run.dot); }
    }).catch(e => { if (!control.signal.aborted) setProblem(e.message); });
    return () => control.abort();
  }, [initialRun]);

  async function perform(task: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setProblem(''); setNotice('');
    try { await task(); }
    catch (e) { setProblem(e instanceof Error ? e.message : 'Try again.'); }
    finally { lock.current = false; setBusy(false); }
  }
  async function compare(kind: ComparisonKind) {
    const run = await privateRequest<Comparison>({action: 'compare', kind});
    setTrial(run); setDot('');
    const url = new URL(window.location.href); url.searchParams.set('run', run.id);
    window.history.replaceState(window.history.state, '', url);
  }
  async function pair() {
    const result = await privateRequest<{code: string; expiresAt: number}>({action: 'pair'});
    const host = desktop();
    if (host?.pairArchon) {
      await host.pairArchon(result.code);
      setNotice('Computer paired. Waiting for its first update.'); await refresh();
    } else { setCode(result); }
  }
  const events = feed?.report;
  const rows = [...(filter !== 'Tasks' ? events?.events || [] : []).map(r => ({...r, source: 'Activity'})),
    ...(filter !== 'Updates' ? events?.jobs || [] : []).map(r => ({...r, source: 'Task'}))].sort((a,b) => b.at - a.at || a.id.localeCompare(b.id));
  const tabs = ['Activity', 'Compare with Dot', 'Accounts', 'Research', ...(workspaceUrl ? ['Tools'] : [])];
  return <main className={styles.workspace}>
    <a className={styles.back} href="/dashboard"><Icon name="back" size={16} inline/> Pacifica</a>
    <header className={styles.header}><h1>Pacifica</h1><p>Private workspace in Cove</p></header>
    <nav aria-label="Private workspace views" className={styles.nav}>{tabs.map(item =>
      <button type="button" key={item} aria-current={tab === item ? 'page' : undefined} onClick={() => {
        setTab(item); setNotice(''); setProblem('');
      }}>{item}</button>)}</nav>
    {tab === 'Activity' && <section aria-label="Pacifica activity">
      <div className={styles.heading}><div><h2>Recent activity</h2>
        <p role="status">{feedError || feedStatus(feed)}{feed?.receivedAt ? ' · Last received ' + timestamp(feed.receivedAt) : ''}</p></div>
        <button disabled={loading} onClick={() => void refresh()}>{loading ? 'Checking…' : 'Refresh'}</button></div>
      {feed?.report && <><label className={styles.field}>Show <select value={filter} onChange={e => setFilter(e.target.value)}>
        <option>All</option><option>Tasks</option><option>Updates</option></select></label>
        {(!events?.sources.events || !events.sources.jobs) && <p role="status">{[!events?.sources.events && 'Activity history', !events?.sources.jobs && 'Task history'].filter(Boolean).join(' and ')} unavailable on this computer.</p>}
        {rows.length ? <ul className={styles.list}>{rows.map(r => <li key={r.source + r.id}>
          <div><strong>{r.title}</strong><small>{r.source} · {r.state.replaceAll('_', ' ')} · {timestamp(r.at)}</small></div>
          {r.detail && <p>{r.detail}</p>}</li>)}</ul> : <p>No entries in this view.</p>}
      </>}
      <details className={styles.settings} open={feed?.paired === false || undefined}><summary>Computer connection</summary>
        <p>Pair the Windows PC that runs the Pacifica companion. Cove syncs recent activity and task status while the PC is awake, including after you close Pacifica. Sync resumes at Windows sign-in.</p>
        {feed && <button disabled={busy || Boolean(code)} onClick={() => void perform(pair)}>{feed.paired ? 'Pair a replacement PC' : 'Connect this PC'}</button>}
        {code && <div className={styles.pairing}><p>Open the Windows companion with Python and paste this one-time code before {new Date(code.expiresAt).toLocaleTimeString()}.</p>
          <a href="/downloads/pacifica-cove.py" download>Download Windows companion</a>
          <label>Connection code <input readOnly value={code.code} onFocus={e => e.target.select()}/></label></div>}
        {feed?.paired && <button disabled={busy} onClick={() => void perform(async () => {
          await privateRequest({action:'disconnect'}); setCode(null); await refresh(); setNotice('Computer disconnected.');
        })}>Disconnect computer</button>}
      </details>
    </section>}
    {tab === 'Accounts' && <section aria-label="Private connected accounts"><ConnectedAccounts/></section>}
    {tab === 'Research' && <section className={styles.trial}><h2>Local research notes</h2>
      {localAvailable ? <><label>Source excerpt<textarea value={source} maxLength={2400} rows={5} disabled={busy}
        onChange={e => {setSource(e.target.value); setNote(null);}}/></label>
        <button disabled={busy || !source.trim()} onClick={() => void perform(async () => {
          const run = desktop()?.researchArchon;
          if (!run) throw Error('Local research is unavailable.');
          setNote(await run(source));
        })}>Summarize on this PC</button>
        {note && <article><h3>Source note</h3><p>{note.text}</p><blockquote>{note.quote}</blockquote><small>{note.model} · processed on this computer</small></article>}</>
      : <p>Local research requires Pacifica for Windows with a configured local model. You can read Pacifica activity here on any signed-in device.</p>}
    </section>}
    {tab === 'Compare with Dot' && <section>
      <h2>Same-account comparison</h2><p>Capture Cove’s results, then give Dot the same question. Each run keeps its account list, time window and results for 30 days.</p>
      <div className={styles.actions}><button disabled={busy} onClick={() => void perform(() => compare('mail'))}>Check starred mail</button>
        <button disabled={busy} onClick={() => void perform(() => compare('calendar'))}>Check today’s calendar</button></div>
      {trial && <div className={styles.trial}><h3>{trial.kind === 'mail' ? 'Starred mail' : 'Calendar'} · {timestamp(trial.at)}</h3>
        <label>Question for Dot<textarea ref={copyField} readOnly value={trial.prompt} rows={5}/></label>
        <button onClick={() => void perform(async () => {
          try { await navigator.clipboard.writeText(trial.prompt); setNotice('Question copied.'); }
          catch { copyField.current?.focus(); copyField.current?.select(); setNotice('Question selected for copying.'); }
        })}>Copy question</button>
        <h3>Cove</h3><p>{trial.rows.length} results · {(trial.elapsedMs / 1000).toFixed(1)} seconds</p>
        {trial.warnings.map((w,i) => <p key={i} role="status">{w}</p>)}
        <ul className={styles.list}>{trial.rows.map((r,i) => <li key={i}><a href={r.href}>{r.label}</a><small>{r.account} · {r.when}</small></li>)}</ul>
        <label>Dot’s answer<textarea value={dot} maxLength={6000} rows={4} onChange={e => setDot(e.target.value)}/></label>
        <button disabled={busy || dot === trial.dot} onClick={() => void perform(async () => {
          await privateRequest({action:'dot', id:trial.id, text:dot}); setTrial({...trial,dot:dot.trim()}); setDot(dot.trim()); setNotice('Dot’s answer saved with this run.');
        })}>Save Dot’s answer</button></div>}
    </section>}
    {tab === 'Tools' && workspaceUrl && <section><h2>Pacifica tools</h2>
      <label>Open module <select value={selectedModule} onChange={e => setSelectedModule(e.target.value)}>{modules.map(([key,name]) =>
        <option value={key} key={key}>{name}</option>)}</select></label>
      <iframe title="Private Pacifica tools" className={styles.frame} src={workspaceUrl + '#' + selectedModule}
        sandbox={new URL(workspaceUrl).origin === location.origin ? "allow-scripts allow-forms" : "allow-scripts allow-forms allow-same-origin"} referrerPolicy="no-referrer"/>
      <a href={workspaceUrl + '#' + selectedModule} target="_blank" rel="noreferrer">Open protected tools in a new tab</a>
    </section>}
    {busy && <p role="status">Working…</p>}{notice && <p role="status">{notice}</p>}{problem && <p role="alert">{problem}</p>}
  </main>;
}
