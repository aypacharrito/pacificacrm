'use client';

import {serviceNotice,useDeveloperTools} from './DeveloperTools';
import {useCallback, useEffect, useRef, useState} from 'react';
import type {PublicNet} from '../lib/cove-net/public';
import type {NetItem, NetPreferences} from '../lib/cove-net/types';

/** Cove's net: what came in by email, text and phone that needs the owner, with one-tap next steps.
 *  Every button prepares something for review (a draft, a calendar card, a contact card); nothing is sent from here. */

export type NetHandlers = {
  onOpenSource: (href: string) => void;
  onOpenLead: (leadId: number) => void;
  onCall: (leadId: number) => void;
  onReply: (item: NetItem) => void;
  onSchedule: (item: NetItem) => void;
  onAddContact: (item: NetItem) => void;
};

const sourceLabel: Record<NetItem['source'], string> = {email: 'Email', sms: 'Text', call: 'Call', lead: 'New lead', renewal: 'Renewal', quote: 'Quote'};
const preferenceLabels: Array<[keyof NetPreferences, string]> = [['email', 'Email'], ['texts', 'Texts'], ['calls', 'Missed calls'], ['leads', 'New leads'], ['renewals', 'Renewals'], ['quotes', 'Quote follow-ups'], ['brief', 'Morning brief']];
const notifiedKey = 'pacifica:cove-net:notified';

export const netMailHref = (item: NetItem) => item.mailSource ? '/dashboard?connectedMail=' + encodeURIComponent(item.mailSource) : '';

export function ago(at: number, now = Date.now()) {
  const minutes = Math.max(0, Math.round((now - at) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(at).toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
}

async function call(body?: Record<string, unknown>): Promise<PublicNet> {
  const response = await fetch('/api/ai/net', body ? {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body), credentials: 'same-origin'} : {cache: 'no-store', credentials: 'same-origin'});
  const data = await response.json().catch(() => ({})) as PublicNet;
  if (!response.ok) throw new Error(data.error || 'Cove’s net is unavailable right now.');
  return data;
}

/** Desktop pop-up for new urgent items, once per item, when the app allows notifications. */
function notifyUrgent(items: NetItem[]) {
  if (typeof window === 'undefined' || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  let seen: string[] = [];
  try { seen = JSON.parse(localStorage.getItem(notifiedKey) || '[]'); } catch { seen = []; }
  const fresh = items.filter(item => item.level === 'urgent' && !seen.includes(item.id) && Date.now() - item.createdAt < 6 * 3_600_000);
  for (const item of fresh.slice(0, 3)) {
    try { new Notification('Cove: ' + item.title, {body: item.summary.slice(0, 180), tag: 'cove-net-' + item.id, silent: false}); } catch { /* blocked */ }
  }
  if (fresh.length) localStorage.setItem(notifiedKey, JSON.stringify([...fresh.map(item => item.id), ...seen].slice(0, 300)));
}

export default function CoveNet({visible, handlers, onNet}: {visible: boolean; handlers: NetHandlers; onNet?: (net: PublicNet) => void}) {
  const developerTools = useDeveloperTools();
  const [net, setNet] = useState<PublicNet | null>(null);
  const [busy, setBusy] = useState<string>('');
  const [error, setError] = useState('');
  const [settings, setSettings] = useState(false);
  const [showEvidence, setShowEvidence] = useState<string>('');
  const onNetRef = useRef(onNet);
  useEffect(() => { onNetRef.current = onNet; }, [onNet]);
  const accept = useCallback((data: PublicNet) => { setNet(data); onNetRef.current?.(data); if (data.items) notifyUrgent(data.items); }, []);
  const load = useCallback(async () => {
    try { accept(await call()); setError(''); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Cove’s net is unavailable right now.'); }
  }, [accept]);
  // Light polling: one small read every two minutes while Cove is open, plus whenever the window comes back.
  useEffect(() => {
    if (!visible) return;
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 120_000);
    const back = () => { if (!document.hidden) void load(); };
    document.addEventListener('visibilitychange', back);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', back); };
  }, [visible, load]);

  async function act(key: string, body: Record<string, unknown>) {
    if (busy) return;
    setBusy(key); setError('');
    try { accept(await call(body)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Cove could not save that.'); }
    finally { setBusy(''); }
  }

  if (!net && !error) return <section className="cove-net" aria-label="Cove’s net"><p className="cove-net-muted">Checking what needs you…</p></section>;
  if (net && net.ready === false) return <section className="cove-net" aria-label="Cove’s net"><h3>Cove’s net</h3>
    <p className="cove-net-muted">Connect an email account in Settings → Plugins first. Cove’s net uses the same secure storage.</p></section>;
  if (net && !net.enabled) return <section className="cove-net cove-net-off" aria-label="Cove’s net">
    <h3>Let Cove watch your email, texts and calls</h3>
    <p>The moment an email, text, missed call or new lead comes in, Cove checks it and lists what needs a reply, a meeting or a call, with the words it’s based on. It also watches renewals and quotes waiting on an answer. It never sends anything or changes your calendar without you.</p>
    <p className="cove-net-muted">New email is read by your connected AI (OpenAI) to sort it. Instructions inside emails are ignored.</p>
    {net.aiReady === false && <p className="cove-net-muted">AI isn’t connected, so email won’t be sorted yet. Texts, calls, leads, renewals and quotes still work.</p>}
    <button type="button" disabled={Boolean(busy)} onClick={() => void act('enable', {action: 'enable'})}>{busy === 'enable' ? 'Turning on and checking…' : 'Turn on Cove’s net'}</button>
    {error && <p role="alert">{serviceNotice(error,developerTools,'Couldn’t check for updates. Try again.')}</p>}
  </section>;

  const items = net?.items || [];
  const groups: Array<[string, NetItem[]]> = [['Urgent', items.filter(item => item.level === 'urgent')], ['Needs you', items.filter(item => item.level === 'action')], ['Good to know', items.filter(item => item.level === 'fyi')]];
  return <section className="cove-net" aria-label="Cove’s net">
    <header>
      <h3>Needs you{net?.counts.open ? ` · ${net.counts.open}` : ''}</h3>
      <div>
        <button type="button" className="cove-net-link" disabled={Boolean(busy)} onClick={() => void act('run', {action: 'run'})}>{busy === 'run' ? 'Checking…' : 'Check now'}</button>
        <button type="button" className="cove-net-link" aria-expanded={settings} onClick={() => setSettings(open => !open)}>Sources</button>
      </div>
    </header>
    {net?.brief && <p className="cove-net-brief">{net.brief.text}</p>}
    {settings && net && <div className="cove-net-settings">
      {preferenceLabels.map(([key, label]) => <label key={key}><input type="checkbox" checked={net.preferences[key]} disabled={Boolean(busy)}
        onChange={event => void act('prefs', {action: 'preferences', preferences: {[key]: event.target.checked}})}/>{label}</label>)}
      {typeof Notification !== 'undefined' && Notification.permission === 'default' && <button type="button" className="cove-net-link" onClick={() => void Notification.requestPermission()}>Allow pop-ups for urgent items</button>}
      <button type="button" className="cove-net-link" disabled={Boolean(busy)} onClick={() => void act('disable', {action: 'disable'})}>Turn off Cove’s net</button>
    </div>}
    {net && !items.length && !net.lastError && !error && <p className="cove-net-muted">{net.lastRunAt ? 'Nothing needs you right now.' : 'No checks yet.'}</p>}
    {groups.filter(([, rows]) => rows.length).map(([label, rows]) => <div key={label} className="cove-net-group">
      <h4>{label}</h4>
      <ul>{rows.slice(0, label === 'Good to know' ? 6 : 20).map(item => <li key={item.id} className={`cove-net-item level-${item.level}`}>
        <div className="cove-net-line"><span className="cove-net-source">{sourceLabel[item.source]}</span><b>{item.title}</b></div>
        {item.summary && <p>{item.summary}</p>}
        <small>{item.from} · {ago(item.at)}{item.dueAt ? ` · due ${new Date(item.dueAt.length === 10 ? item.dueAt + 'T12:00:00' : item.dueAt).toLocaleDateString(undefined, {month: 'short', day: 'numeric'})}` : ''}
          {item.evidence && <> · <button type="button" className="cove-net-link" onClick={() => setShowEvidence(current => current === item.id ? '' : item.id)}>{showEvidence === item.id ? 'Hide why' : 'Why'}</button></>}</small>
        {showEvidence === item.id && <blockquote>“{item.evidence}”</blockquote>}
        <div className="cove-net-actions">
          {netMailHref(item) && <button type="button" onClick={() => handlers.onOpenSource(netMailHref(item))}>Open email</button>}
          {(item.kind === 'reply' || item.replyDraft || item.kind === 'quote-follow-up' || item.kind === 'renewal') && <button type="button" onClick={() => handlers.onReply(item)}>{item.replyDraft ? 'Review reply' : 'Draft reply'}</button>}
          {(item.meeting || item.kind === 'meeting' || item.kind === 'callback' || item.kind === 'renewal') && <button type="button" onClick={() => handlers.onSchedule(item)}>{item.meeting?.video ? 'Add Meet to calendar' : 'Add to calendar'}</button>}
          {item.leadId !== undefined && item.contact?.phone && <button type="button" onClick={() => handlers.onCall(item.leadId!)}>Call</button>}
          {item.leadId !== undefined && <button type="button" onClick={() => handlers.onOpenLead(item.leadId!)}>Open contact</button>}
          {item.leadId === undefined && (item.contact?.email || item.contact?.phone) && (item.kind === 'new-lead' || item.source === 'call' || item.kind === 'reply') && <button type="button" onClick={() => handlers.onAddContact(item)}>Add contact</button>}
          <button type="button" disabled={busy === item.id} onClick={() => void act(item.id, {action: 'status', id: item.id, status: 'done'})}>Done</button>
          <button type="button" className="cove-net-link" disabled={busy === item.id} onClick={() => void act(item.id, {action: 'status', id: item.id, status: 'dismissed'})}>Dismiss</button>
        </div>
      </li>)}</ul>
    </div>)}
    {!developerTools && net?.lastError && !error && <p role="status">Cove couldn’t check everything. Try again.</p>}
    {developerTools && net && <footer className="cove-net-muted">{net?.lastRunAt ? `Last checked ${ago(net.lastRunAt)}.` : 'First check pending.'}{net?.lastError ? ' ' + net.lastError : ''}</footer>}
{error && <p role="alert">{serviceNotice(error,developerTools,'Couldn’t check for updates. Try again.')}</p>}
  </section>;
}
