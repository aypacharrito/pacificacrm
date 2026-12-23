'use client';

import {Fragment, useCallback, useEffect, useRef, useState} from 'react';
import Icon from './Icon';
import {watchCalendar} from './connected/client';
import {ago, netMailHref, type NetHandlers} from './CoveNet';
import type {PublicNet} from '../lib/cove-net/public';
import type {NetItem} from '../lib/cove-net/types';
import {describeDue, dueGroup, dueTime, localDay, newTaskId, trimTasks, type CoveTask} from '../lib/cove-tasks';

/* Cove's home, like Dot: no chat history and no suggestion buttons. Its own sidebar, and a Today-style list of
 * follow-ups for everything David handed Cove (tasks and requests), plus what came in (email, texts, calls,
 * leads, renewals, quotes from Cove's net) and his meetings. */

export type CoveView = 'followups' | 'tasks' | 'email' | 'meetings' | 'calls' | 'activity' | 'net' | 'research' | 'stars' | 'tools';
type Meeting = {id: string; connection?: string; calendar?: string; response?: string; linkChangedAt?: number; title: string; start: string; end: string; allDay?: boolean; meeting?: string; link?: string; location?: string; source: string; calendarName?: string; account?: string};

export type Followup = {
  key: string;
  origin: 'task' | 'net' | 'calendar';
  kind: 'task' | 'request' | 'email' | 'meeting' | 'text' | 'call' | 'lead' | 'renewal' | 'quote';
  title: string;
  detail: string;
  when: number | null;
  allDay: boolean;
  urgent: boolean;
  task?: CoveTask;
  item?: NetItem;
  meeting?: Meeting;
};

const viewKinds: Record<'tasks' | 'email' | 'meetings' | 'calls', Followup['kind'][]> = {
  tasks: ['task', 'request'], email: ['email'], meetings: ['meeting'], calls: ['text', 'call', 'lead', 'renewal', 'quote'],
};
const kindLabel: Record<Followup['kind'], string> = {task: 'Task', request: 'You asked', email: 'Email', meeting: 'Meeting', text: 'Text', call: 'Call', lead: 'New lead', renewal: 'Renewal', quote: 'Quote'};
const kindIcon: Record<Followup['kind'], string> = {task: 'check', request: 'spark', email: 'mail', meeting: 'calendar', text: 'chat', call: 'dial', lead: 'users', renewal: 'shield', quote: 'list'};
const json = async <T,>(response: Response) => await response.json().catch(() => ({})) as T;

/** Loads and saves Cove's follow-ups. Uses Pacifica's secure storage when it is set up, otherwise this device. */
export function useCoveFollowups({visible, workspaceId, calendar}: {visible: boolean; workspaceId: string; calendar: boolean}) {
  const localKey = 'pacifica:cove-tasks:' + workspaceId;
  const [tasks, setTasks] = useState<CoveTask[]>([]);
  const [net, setNet] = useState<PublicNet | null>(null);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [error, setError] = useState('');
  const remote = useRef<boolean | null>(null);
  // Tasks added before the first load answers: kept and saved once we know where they belong.
  const early = useRef<CoveTask[]>([]);
  const firstLoad = useRef<Promise<void> | null>(null);
  const tasksRef = useRef(tasks);
  useEffect(() => { tasksRef.current = tasks; }, [tasks]);

  const keepLocal = useCallback((rows: CoveTask[]) => { try { localStorage.setItem(localKey, JSON.stringify(rows)); } catch {} }, [localKey]);
  const readLocal = useCallback(() => {
    try { const rows = JSON.parse(localStorage.getItem(localKey) || '[]'); return Array.isArray(rows) ? rows as CoveTask[] : []; } catch { return []; }
  }, [localKey]);

  const loadTasks = useCallback(async () => {
    try {
      const response = await fetch('/api/ai/tasks', {cache: 'no-store', credentials: 'same-origin'});
      const data = await json<{ready?: boolean; tasks?: CoveTask[]}>(response);
      if (response.ok && data.ready === true && Array.isArray(data.tasks)) {
        // First time on the server: move anything this device kept before secure storage was set up.
        const first = remote.current === null;
        const local = first ? readLocal() : [];
        remote.current = true;
        const missing = [...early.current, ...local].filter((task, index, rows) => rows.findIndex(row => row.id === task.id) === index && !data.tasks!.some(row => row.id === task.id));
        early.current = [];
        tasksRef.current = trimTasks([...missing, ...data.tasks]); setTasks(tasksRef.current);
        for (const task of missing) void post({action: 'save', task});
        if (first && local.length) try { localStorage.removeItem(localKey); } catch {}
        return;
      }
    } catch { /* offline: use this device */ }
    remote.current = false;
    const local = readLocal(), added = early.current.filter(task => !local.some(row => row.id === task.id));
    early.current = [];
    tasksRef.current = trimTasks([...added, ...local]); setTasks(tasksRef.current);
    if (added.length) keepLocal(tasksRef.current);
    // post is stable in effect; listing it would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readLocal, localKey, keepLocal]);

  const loadNet = useCallback(async () => {
    try {
      const response = await fetch('/api/ai/net', {cache: 'no-store', credentials: 'same-origin'});
      const data = await json<PublicNet>(response);
      if (response.ok && Array.isArray(data.items)) setNet(data);
    } catch { /* the net is optional */ }
  }, []);

  const lastCalendar = useRef({date: '', revision: ''});
  const calendarRequest = useRef<AbortController | null>(null);
  const loadMeetings = useCallback(async (force = true) => {
    if (!calendar || (!force && calendarRequest.current)) return;
    calendarRequest.current?.abort();
    const controller = new AbortController(); calendarRequest.current = controller;
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const end = new Date(start); end.setDate(end.getDate() + 3);
    try {
      const date = localDay(start);
      const query = new URLSearchParams({start: start.toISOString(), end: end.toISOString(), first: date, last: localDay(end)});
      const last = lastCalendar.current;
      if (!force && last.date === date && last.revision) query.set('since', last.revision);
      const response = await fetch('/api/connected/calendars?' + query, {cache: 'no-store', credentials: 'same-origin', signal: controller.signal});
      const data = await json<{events?: Meeting[]; revision?: string; errors?: string[]}>(response);
      if (!controller.signal.aborted && response.ok && Array.isArray(data.events)) {
        lastCalendar.current = {date, revision: data.errors?.length ? '' : data.revision || ''};
        setMeetings(data.events.filter(event => event && event.response !== 'declined' && typeof event.title === 'string' && typeof event.start === 'string'));
        if (!force) void loadNet();
      }
    } catch { /* keep the last good calendar while offline */ }
    finally { if (calendarRequest.current === controller) calendarRequest.current = null; }
  }, [calendar, loadNet]);

  useEffect(() => {
    if (!visible) return;
    firstLoad.current = loadTasks();
    const initial = window.setTimeout(() => { void loadNet(); void loadMeetings(); }, 0);
    const refresh = () => { if (!document.hidden) { void loadTasks(); void loadNet(); } };
    const timer = window.setInterval(refresh, 120_000);
    const stop = watchCalendar(force => { void loadMeetings(force); if (force) void loadNet(); });
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearTimeout(initial); window.clearInterval(timer); stop(); calendarRequest.current?.abort();
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [visible, workspaceId, loadTasks, loadNet, loadMeetings]);

  const apply = useCallback((next: CoveTask[]) => {
    const rows = trimTasks(next);
    tasksRef.current = rows; setTasks(rows);
    if (remote.current !== true) keepLocal(rows);
  }, [keepLocal]);

  async function post(body: Record<string, unknown>) {
    if (remote.current === null && firstLoad.current) await firstLoad.current;
    if (remote.current !== true) { keepLocal(tasksRef.current); return; }
    try {
      const response = await fetch('/api/ai/tasks', {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
      const data = await json<{tasks?: CoveTask[]; error?: string; ready?: boolean}>(response);
      if (response.ok && Array.isArray(data.tasks)) { tasksRef.current = data.tasks; setTasks(data.tasks); setError(''); }
      else if (data.ready === false) { remote.current = false; keepLocal(tasksRef.current); }
      else setError(data.error || 'Cove could not save that follow-up.');
    } catch { setError('Cove could not save that follow-up. It will show again after a reload if it was saved.'); }
  }

  function save(task: CoveTask) {
    const now = Date.now(), row = {...task, updatedAt: now};
    apply([row, ...tasksRef.current.filter(item => item.id !== task.id)]);
    // Not loaded yet: the first load saves it where it belongs (server or this device).
    if (remote.current === null) { early.current = [row, ...early.current.filter(item => item.id !== row.id)]; return Promise.resolve(); }
    return post({action: 'save', task: row});
  }
  function add(fields: Partial<CoveTask> & {title: string}) {
    const now = Date.now();
    const task: CoveTask = {id: newTaskId(), detail: '', kind: 'task', status: 'open', due: '', answer: '', sources: [], createdAt: now, updatedAt: now, ...fields};
    void save(task);
    return task;
  }
  function setStatus(id: string, status: CoveTask['status']) {
    apply(tasksRef.current.map(task => task.id === id ? {...task, status, updatedAt: Date.now()} : task));
    void post({action: 'status', id, status});
  }
  function setDue(id: string, due: string) {
    apply(tasksRef.current.map(task => task.id === id ? {...task, due, status: 'open' as const, updatedAt: Date.now()} : task));
    void post({action: 'due', id, due});
  }
  async function netStatus(id: string, status: 'open' | 'done' | 'dismissed') {
    setNet(current => current ? {...current, items: current.items.filter(item => item.id !== id)} : current);
    try {
      const response = await fetch('/api/ai/net', {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({action: 'status', id, status})});
      const data = await json<PublicNet>(response);
      if (response.ok && Array.isArray(data.items)) setNet(data); else { setError(data.error || 'Cove could not save that.'); void loadNet(); }
    } catch { setError('Cove could not save that.'); void loadNet(); }
  }
  return {tasks, net, meetings, error, clearError: () => setError(''), add, save, setStatus, setDue, netStatus, reload: () => { void loadTasks(); void loadNet(); void loadMeetings(); }};
}
export type CoveFollowupsState = ReturnType<typeof useCoveFollowups>;

const netKind = (item: NetItem): Followup['kind'] => item.source === 'sms' ? 'text' : item.source === 'email' ? (item.kind === 'meeting' ? 'meeting' : 'email') : item.source;

/** Everything open, as one list with a time for each row when it has one. */
export function followupsFrom(state: Pick<CoveFollowupsState, 'tasks' | 'net' | 'meetings'>, now = Date.now()): Followup[] {
  const rows: Followup[] = [];
  for (const task of state.tasks) if (task.status === 'open') rows.push({
    key: 'task:' + task.id, origin: 'task', kind: task.kind === 'email' ? 'email' : task.kind === 'meeting' ? 'meeting' : task.kind === 'call' ? 'call' : task.kind === 'text' ? 'text' : task.kind,
    title: task.title, detail: task.kind === 'request' ? task.answer.split('\n')[0].slice(0, 220) : task.detail, when: task.due ? dueTime(task.due) : null, allDay: !task.due.includes('T'), urgent: false, task,
  });
  for (const item of state.net?.items || []) {
    const due = item.dueAt ? Date.parse(item.dueAt.length === 10 ? item.dueAt + 'T23:59:00' : item.dueAt) : NaN;
    // Things that came in and need an answer belong to today; ones with a deadline go on that day.
    rows.push({key: 'net:' + item.id, origin: 'net', kind: netKind(item), title: item.title, detail: [item.summary, item.from].filter(Boolean).join(' · '),
      when: Number.isFinite(due) ? due : item.level === 'fyi' ? null : Math.max(item.at, new Date(now).setHours(0, 0, 0, 0)), allDay: !Number.isFinite(due), urgent: item.level === 'urgent', item});
  }
  for (const meeting of state.meetings) {
    const start = Date.parse(meeting.start), end = Date.parse(meeting.end || meeting.start);
    if (!Number.isFinite(start) || (Number.isFinite(end) && end < now && !meeting.allDay)) continue;
    rows.push({key: 'cal:' + JSON.stringify([meeting.connection, meeting.calendar, meeting.id]), origin: 'calendar', kind: 'meeting', title: meeting.title || '(No title)',
      detail: [meeting.location, meeting.calendarName].filter(Boolean).join(' · '), when: meeting.allDay ? start + 86_399_000 : start, allDay: Boolean(meeting.allDay), urgent: false, meeting});
  }
  return rows.sort((a, b) => Number(b.urgent) - Number(a.urgent) || (a.when ?? Infinity) - (b.when ?? Infinity) || a.title.localeCompare(b.title));
}

export function CoveSidebar({view, onView, counts, working, name}: {view: CoveView; onView: (view: CoveView) => void; counts: Partial<Record<CoveView, number>>; working: number; name: string}) {
  const rows: Array<[CoveView, string, string]> = [
    ['followups', 'Follow-ups', 'bell'], ['tasks', 'Tasks', 'check'], ['email', 'Email', 'mail'], ['meetings', 'Meetings', 'calendar'],
    ['calls', 'Texts & calls', 'chat'], ['activity', 'Activity', 'list'],
  ];
  const item = ([key, label, icon]: [CoveView, string, string]) => <li key={key}>
    <button type="button" aria-current={view === key ? 'page' : undefined} title={label} onClick={() => onView(key)}>
      <Icon name={icon}/><span>{label}</span>
      {key === 'activity' && working > 0 ? <em className="cove-side-live" aria-label={working + ' in progress'}/> : counts[key] ? <small>{counts[key]}</small> : null}
    </button>
  </li>;
  return <nav className="cove-side" aria-label={name + ' sections'}>
    <ul>{rows.map(item)}</ul>
    <ul className="cove-side-foot">{([['research', 'Research', 'film'], ['stars', 'Stars', 'star'], ['net', `What ${name} watches`, 'shield'], ['tools', 'Shortcuts', 'gear']] as Array<[CoveView, string, string]>).map(item)}</ul>
  </nav>;
}

type ListProps = {
  view: CoveView; state: CoveFollowupsState; handlers: NetHandlers; language: string; working: string[];
  onOpenSource: (href: string) => void; onAsk: (task: CoveTask) => void;
};

type Tab = 'today' | 'later' | 'done' | 'dismissed';
const tabFor = (row: Followup, now: number): Tab => {
  if (row.task?.status === 'done' || row.item?.status === 'done') return 'done';
  if (row.task?.status === 'dismissed' || row.item?.status === 'dismissed') return 'dismissed';
  if (row.item?.level === 'fyi') return 'later';
  const group = dueGroup(row.when, now, row.allDay);
  return group === 'Tomorrow' || group === 'Upcoming' ? 'later' : 'today';
};

/** Finished and removed follow-ups (30 days), for the Done and Removed tabs. */
function closedFrom(state: Pick<CoveFollowupsState, 'tasks' | 'net'>): Followup[] {
  const rows: Followup[] = state.tasks.filter(task => task.status !== 'open').map(task => ({
    key: 'task:' + task.id, origin: 'task' as const, kind: task.kind, title: task.title,
    detail: task.kind === 'request' ? task.answer.split('\n')[0].slice(0, 220) : task.detail, when: task.updatedAt, allDay: false, urgent: false, task}));
  for (const item of state.net?.closed || []) rows.push({key: 'net:' + item.id, origin: 'net', kind: netKind(item), title: item.title,
    detail: [item.summary, item.from].filter(Boolean).join(' · '), when: item.updatedAt, allDay: false, urgent: false, item});
  return rows.sort((a, b) => (b.when ?? 0) - (a.when ?? 0));
}

const meetingTime = (meeting: Meeting, language: string) => {
  const start = new Date(meeting.start), today = localDay(new Date()) === localDay(start);
  if (meeting.allDay) return today ? 'All day today' : start.toLocaleDateString(language, {weekday: 'short', month: 'short', day: 'numeric'});
  return (today ? 'today at ' : start.toLocaleDateString(language, {weekday: 'short'}) + ' at ') + start.toLocaleTimeString(language, {hour: 'numeric', minute: '2-digit'});
};
function resolutionText(item: NetItem, language: string) {
  const reason = item.resolution;
  if (!reason) return '';
  if (reason.reason === 'reply') return 'Reply found in Sent';
  const time = new Date(reason.start).toLocaleString(language, {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'});
  if (reason.reason === 'elapsed') return 'Invitation time passed · ' + time;
  if (reason.reason === 'invited') return 'Later invitation found · ' + time;
  return (reason.reason === 'link' ? 'Join link available' : 'On your calendar') + ' · ' + time;
}
const timeOf = (row: Followup, language: string) => row.item?.resolution ? resolutionText(row.item, language)
  : row.meeting ? meetingTime(row.meeting, language)
  : row.task && row.task.status !== 'open' ? ago(row.task.updatedAt) : row.task?.due ? describeDue(row.task.due, language) : row.item ? ago(row.item.at) : 'No date';

/** The selected card's details and every next step, like the inspector on Today. */
function Inspector({row, state, handlers, language, onOpenSource, onAsk}: {row: Followup} & Omit<ListProps, 'view' | 'working'>) {
  const {task, item, meeting} = row;
  const closed = (task && task.status !== 'open') || (item && item.status !== 'open');
  const tomorrow = () => { const next = new Date(); next.setDate(next.getDate() + 1); if (task) state.setDue(task.id, localDay(next) + (task.due.includes('T') ? task.due.slice(10) : '')); };
  const openEvent = () => meeting && onOpenSource('/dashboard?connectedEvent=' + encodeURIComponent(meeting.source));
  const box = useRef<HTMLElement | null>(null);
  useEffect(() => { box.current?.scrollIntoView?.({block: 'nearest', behavior: 'smooth'}); }, []);
  return <article ref={box} className="cove-inspector" aria-label={row.title}>
    <header><span className="cove-kind"><Icon name={kindIcon[row.kind]}/>{kindLabel[row.kind]}</span><time>{timeOf(row, language)}</time></header>
    <h3>{row.title}</h3>
    {task?.detail && task.kind !== 'request' && <p>{task.detail}</p>}
    {task?.answer && <p className="cove-answer">{task.answer}</p>}
    {item?.resolution && <p>Moved to Done · {resolutionText(item, language)}</p>}
    {item?.summary && <p>{item.summary}</p>}
    {item?.from && <small>{item.from}</small>}
    {item?.evidence && <blockquote>“{item.evidence}”</blockquote>}
    {meeting && <p>{[meeting.location, meeting.calendarName, meeting.account].filter(Boolean).join(' · ')}</p>}
    {Boolean(task?.sources.length) && <ul className="ai-source-list">{task!.sources.map(source => <li key={source.href}>
      <a href={source.href} onClick={event => { if (event.button === 0 && !event.metaKey && !event.ctrlKey) { event.preventDefault(); onOpenSource(source.href); } }}>{source.label}</a>{source.detail && <small>{source.detail}</small>}</li>)}</ul>}
    <div className="cove-inspector-actions">
      {closed ? <button type="button" onClick={() => task ? state.setStatus(task.id, 'open') : void state.netStatus(item!.id, 'open')}>Reopen</button> : <>
        {meeting?.meeting && /^https:\/\//.test(meeting.meeting) && <a className="is-primary" href={meeting.meeting} target="_blank" rel="noreferrer">Join</a>}
        {meeting && <button type="button" onClick={openEvent}>Open in Calendar</button>}
        {item && netMailHref(item) && <button type="button" onClick={() => handlers.onOpenSource(netMailHref(item))}>Open email</button>}
        {item && (item.kind === 'reply' || item.replyDraft || item.kind === 'quote-follow-up' || item.kind === 'renewal') && <button type="button" className="is-primary" onClick={() => handlers.onReply(item)}>{item.replyDraft ? 'Review reply' : 'Draft reply'}</button>}
        {item && (item.meeting || item.kind === 'meeting' || item.kind === 'callback') && <button type="button" onClick={() => handlers.onSchedule(item)}>{item.meeting?.video ? 'Add Meet' : 'Add to calendar'}</button>}
        {item?.leadId !== undefined && <button type="button" onClick={() => handlers.onCall(item.leadId!)}>Call</button>}
        {item?.leadId !== undefined && <button type="button" onClick={() => handlers.onOpenLead(item.leadId!)}>Open contact</button>}
        {item && item.leadId === undefined && item.contact && (item.contact.phone || item.contact.email) && <button type="button" onClick={() => handlers.onAddContact(item)}>Add contact</button>}
        {task && task.kind !== 'request' && <button type="button" className="is-primary" onClick={() => onAsk(task)}>Ask Cove to do it</button>}
        {task?.leadId !== undefined && <button type="button" onClick={() => handlers.onOpenLead(task.leadId!)}>Open contact</button>}
        {(task || item) && <button type="button" onClick={() => task ? state.setStatus(task.id, 'done') : void state.netStatus(item!.id, 'done')}>Done</button>}
        {task && <button type="button" onClick={tomorrow}>Tomorrow</button>}
        {(task || item) && <button type="button" className="cove-quiet" onClick={() => task ? state.setStatus(task.id, 'dismissed') : void state.netStatus(item!.id, 'dismissed')}>Remove</button>}
      </>}
    </div>
  </article>;
}

function Working({working}: {working: string[]}) {
  return <>{working.map((text, index) => <div key={index} className="cove-working" role="status"><span className="cove-spinner" aria-hidden="true"/><b>{text}</b></div>)}</>;
}

/** The same Follow-ups board as Today (Today · Later · Done · Removed), for everything that isn't a client follow-up. */
export function CoveFollowupList({view, state, handlers, language, working, onOpenSource, onAsk}: ListProps) {
  const [tab, setTab] = useState<Tab>('today');
  const [selected, setSelected] = useState('');
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 60_000); return () => window.clearInterval(timer); }, []);
  const date = new Date(now).toLocaleDateString(language, {weekday: 'long', month: 'long', day: 'numeric'});
  if (view === 'activity') {
    const scheduled = state.tasks.filter(task => task.status === 'open' && task.due && dueTime(task.due) > now).sort((a, b) => dueTime(a.due) - dueTime(b.due));
    return <section className="cove-list" aria-labelledby="cove-list-title">
      <header className="cove-list-head"><div><p className="cove-eyebrow">{date}</p><h1 id="cove-list-title">Activity</h1><p className="cove-summary">{working.length ? working.length + ' in progress' : 'What’s running now and what’s coming up.'}</p></div></header>
      <h2>In progress</h2>
      {working.length ? <Working working={working}/> : <p className="cove-empty">Nothing running right now.</p>}
      <h2>Scheduled</h2>
      {scheduled.length ? <ul className="cove-schedule">{scheduled.map(task => <li key={task.id}><Icon name={kindIcon[task.kind]}/><b>{task.title}</b><time>{describeDue(task.due, language)}</time></li>)}</ul>
        : <p className="cove-empty">No reminders ahead. Say “remind me to… Friday at 10”.</p>}
    </section>;
  }
  const kinds = view === 'tasks' || view === 'email' || view === 'meetings' || view === 'calls' ? viewKinds[view] : null;
  const all = [...followupsFrom(state, now), ...closedFrom(state)].filter(row => !kinds || kinds.includes(row.kind));
  const byTab = (id: Tab) => all.filter(row => tabFor(row, now) === id);
  const shown = byTab(tab).slice(0, 60);
  const title = view === 'tasks' ? 'Tasks' : view === 'email' ? 'Email' : view === 'meetings' ? 'Meetings' : view === 'calls' ? 'Texts & calls' : 'Follow-ups';
  const active = shown.find(row => row.key === selected);
  const recent = tab === 'today' && (view === 'meetings' || view === 'followups') ?
    byTab('done').filter(row => row.item?.resolution && now - row.item.updatedAt < 86_400_000) : [];
  const empty = tab === 'done' ? 'Finished follow-ups show here for 30 days.' : tab === 'dismissed' ? 'Removed follow-ups stay here for reference.'
    : tab === 'later' ? 'Nothing set for later.' : view === 'email' ? (state.net?.enabled ? 'No email needs you.' : 'Enable email in “What Cove watches”.')
    : view === 'meetings' ? 'No more meetings today.' : view === 'calls' ? 'No texts, calls or leads waiting on you.'
    : 'You’re all caught up.';
  const tabs: Array<[Tab, string]> = [['today', 'Today'], ['later', 'Later'], ['done', 'Done'], ['dismissed', 'Removed']];
  const today = byTab('today'), meetingsToday = today.filter(row => row.kind === 'meeting').length;
  const summary = !today.length ? 'You’re all caught up.' : today.length + (today.length === 1 ? ' thing needs' : ' things need') + ' you today'
    + (meetingsToday && view !== 'meetings' ? ' · ' + meetingsToday + (meetingsToday === 1 ? ' meeting' : ' meetings') : '');
  const brief = view === 'followups' && tab === 'today' ? state.net?.brief?.text.trim() || '' : '';
  const [briefFirst, ...briefRest] = brief.split('\n');
  const close = (row: Followup) => row.task ? state.setStatus(row.task.id, 'done') : row.item ? void state.netStatus(row.item.id, 'done') : undefined;
  return <section className="cove-list" aria-labelledby="cove-list-title">
    <header className="cove-list-head">
      <div><p className="cove-eyebrow">{date}</p><h1 id="cove-list-title">{title}</h1><p className="cove-summary">{summary}</p></div>
      <div className="cove-tabs" role="group" aria-label="Follow-up filter">{tabs.map(([id, label]) => {
        const count = id === 'today' ? today.length : 0;
        return <button key={id} type="button" aria-pressed={tab === id} onClick={() => { setTab(id); setSelected(''); }}>{label}{count > 0 && <span>{count}</span>}</button>;
      })}</div>
    </header>
    {brief && <details className="cove-brief"><summary><span className="cove-brief-mark" aria-hidden="true"><Icon name="spark"/></span><b>{briefFirst}</b>{briefRest.length > 0 && <em>Brief</em>}</summary>
      {briefRest.length > 0 && <p>{briefRest.join('\n')}</p>}</details>}
    {state.error && <p className="cove-empty" role="alert">{state.error} <button type="button" className="cove-quiet" onClick={state.clearError}>OK</button></p>}
    {recent.length > 0 && <p role="status" className="cove-note">
      {recent.length === 1 ? 'Moved to Done · ' + recent[0].title + ' · ' + resolutionText(recent[0].item!, language)
        : recent.length + ' scheduling reminders moved to Done.'}{' '}
      <button type="button" className="cove-quiet" onClick={() => { setTab('done'); setSelected(recent[0].key); }}>View</button>
    </p>}
    {tab === 'today' && <Working working={working}/>}
    {shown.length > 0 && <div className="cove-rows">{shown.map(row => {
      const open = tab === 'today' || tab === 'later', checkable = open && Boolean(row.task || row.item);
      return <Fragment key={row.key}><div className="cove-row" data-selected={row.key === selected || undefined}>
        {checkable ? <button type="button" className="cove-check" aria-label={'Mark “' + row.title + '” done'} title="Done" onClick={() => { if (selected === row.key) setSelected(''); close(row); }}><Icon name="check"/></button>
          : <span className="cove-check is-static" aria-hidden="true"/>}
        <button type="button" className={`cove-card kind-${row.kind}`}
          data-selected={row.key === selected} data-urgent={row.urgent || undefined} aria-expanded={row.key === selected} onClick={() => setSelected(current => current === row.key ? '' : row.key)}>
          <span className="cove-badge" aria-hidden="true"><Icon name={kindIcon[row.kind]}/></span>
          <span className="cove-card-text"><strong>{row.title}</strong>
            <small className="cove-card-meta" data-due={(tab === 'today' && row.when !== null && dueGroup(row.when, now, row.allDay) === 'Overdue') || row.urgent || undefined}>{kindLabel[row.kind]} · {timeOf(row, language)}
              {row.meeting?.meeting && (row.meeting.linkChangedAt && now - row.meeting.linkChangedAt < 86_400_000 ? ' · Join link updated' : ' · Join link available')}
              {row.meeting?.response === 'needsAction' && ' · RSVP pending'}</small></span>
          <span className="cove-chevron" aria-hidden="true"><Icon name="chevron"/></span>
        </button>
      </div>
      {row.key === selected && active && <Inspector row={active} state={state} handlers={handlers} language={language} onOpenSource={onOpenSource} onAsk={onAsk}/>}</Fragment>;
    })}</div>}
    {!shown.length && !(tab === 'today' && working.length) && <div className="cove-empty cove-empty-big"><span aria-hidden="true"><Icon name="spark"/></span><b>{tab === 'today' && view === 'followups' ? 'Nothing needs you' : 'Nothing here'}</b><p>{empty}</p></div>}
  </section>;
}

export function countsFor(state: Pick<CoveFollowupsState, 'tasks' | 'net' | 'meetings'>): Partial<Record<CoveView, number>> {
  const now = Date.now(), all = followupsFrom(state, now).filter(row => tabFor(row, now) === 'today');
  const count = (kinds: Followup['kind'][]) => all.filter(row => kinds.includes(row.kind)).length;
  return {followups: all.length, tasks: count(viewKinds.tasks), email: count(viewKinds.email), meetings: count(viewKinds.meetings), calls: count(viewKinds.calls)};
}
