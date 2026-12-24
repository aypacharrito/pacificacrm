'use client';

import {Fragment, useCallback, useEffect, useRef, useState} from 'react';
import Icon from './Icon';
import {ago} from './CoveNet';
import {BedrockConnect, bedrockDesktop} from './CoveBedrock';
import type {CoveTask} from '../lib/cove-tasks';
import {describeNote, linkLabel, type ResearchEntry, type ResearchNote} from '../lib/cove-links';
import {keepNote, learnLink, nextWaiting, saveToBedrock, type LinkOutcome, type LinksBridge, type Post} from '../lib/cove-link-flow';

/* Research: what Cove learned from the links David sent. The notes live in Pacifica's secure storage; the videos and
 * transcripts stay on his PC in Videos\Cove Videos, and each note also goes into Bedrock when it's connected. */

export const linksBridge = () => typeof window === 'undefined' ? undefined : (window as Window & {pacificaDesktop?: {links?: LinksBridge}}).pacificaDesktop?.links;

const post: Post = async body => {
  try {
    const response = await fetch('/api/ai/research', {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    const data = await response.json().catch(() => ({})) as Record<string, unknown> & {error?: string};
    return response.ok ? data : {error: data.error || 'Cove couldn’t learn from that link right now. Try again.'};
  } catch { return {error: 'Pacifica could not reach the server. Try again.'}; }
};

export function useResearch({visible, enabled, language, onLearned}: {visible: boolean; enabled: boolean; language: string; onLearned: (task: CoveTask) => void}) {
  const [entries, setEntries] = useState<ResearchEntry[]>([]);
  const [state, setState] = useState({loaded: false, ready: true, error: '', bedrock: ''});
  const [background, setBackground] = useState('');
  const latest = useRef(entries), busy = useRef(false), bedrockPaused = useRef(false), inputs = useRef({language, onLearned});
  useEffect(() => { inputs.current = {language, onLearned}; });
  const show = useCallback((rows: ResearchEntry[]) => { latest.current = rows; setEntries(rows); }, []);
  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/ai/research', {credentials: 'same-origin', cache: 'no-store'});
      const data = await response.json().catch(() => ({})) as {ready?: boolean; entries?: ResearchEntry[]; error?: string};
      if (response.ok && Array.isArray(data.entries)) { show(data.entries); setState(current => ({...current, loaded: true, ready: data.ready !== false, error: ''})); }
      else setState(current => ({...current, loaded: true, error: data.error || ''}));
    } catch { setState(current => ({...current, loaded: true})); /* offline: keep what's shown */ }
  }, [show]);
  const act = useCallback(async (body: Record<string, unknown>) => {
    const data = await post(body);
    if (Array.isArray(data.entries)) show(data.entries as ResearchEntry[]);
    setState(current => ({...current, error: data.error || ''}));
    return !data.error;
  }, [show]);
  const bedrockResult = useCallback((problem: string) => {
    // A refusal (for example a grant without permission to add) won't change by itself: say so once, stop until reopened.
    if (problem && problem !== 'off') bedrockPaused.current = true;
    setState(current => ({...current, bedrock: problem === 'off' ? '' : problem}));
  }, []);

  /** Links David just sent, one after another. */
  const learn = useCallback(async (links: string[], question: string, onStep: (index: number) => void) => {
    const outcomes: LinkOutcome[] = [];
    busy.current = true;
    try {
      for (const [index, url] of links.entries()) {
        onStep(index);
        const outcome = await learnLink({url, question, language: inputs.current.language, bridge: linksBridge(), post}).catch((): LinkOutcome => ({url, answer: '', star: null, saved: false, waiting: false, error: 'Cove couldn’t open that link.', problem: '', transcript: '', files: []}));
        outcomes.push(outcome);
        if (outcome.error === 'Stopped.') break;
        bedrockResult(await keepNote({outcome, bridge: linksBridge(), bedrock: bedrockDesktop(), post}));
      }
    } finally { busy.current = false; void load(); }
    return outcomes;
  }, [bedrockResult, load]);

  // On the PC, Cove works through links sent from the phone or the website, then sends any note Bedrock doesn't have yet.
  const tick = useCallback(async () => {
    if (busy.current || document.hidden && !linksBridge()) return;
    await load();
    const bridge = linksBridge();
    if (!bridge || busy.current) return;
    busy.current = true;
    try {
      const next = nextWaiting(latest.current);
      if (next && (await post({action: 'claim', id: next.id})).claimed === true) {
        setBackground(next.title);
        const outcome = await learnLink({url: next.url, question: next.question, language: inputs.current.language, bridge, post}).catch((): LinkOutcome => ({url: next.url, answer: '', star: null, saved: false, waiting: false, error: 'Cove couldn’t open that link.', problem: '', transcript: '', files: []}));
        if (outcome.note) bedrockResult(await keepNote({outcome, bridge, bedrock: bedrockDesktop(), post}));
        else await post({action: 'failed', id: next.id, error: outcome.error});
        const now = Date.now();
        inputs.current.onLearned({id: 'l' + next.id.slice(1, 17) + now.toString(36), title: (outcome.note ? 'Learned: ' : 'Couldn’t learn from ') + (outcome.note?.title || next.title), detail: '', kind: 'request', status: 'open', due: '',
          answer: outcome.note ? describeNote(outcome.note, outcome.answer) : outcome.error, sources: [{label: next.title, detail: linkLabel(next.url), href: next.url}], createdAt: now, updatedAt: now});
      } else if (!bedrockPaused.current) {
        const row = latest.current.find(entry => entry.status === 'ready' && !entry.bedrock);
        const connected = row && await bedrockDesktop()?.status().catch(() => null);
        if (row && connected && connected.installed && connected.connected) {
          const note = await fetchNote(row.id);
          if (note) {
            // The text file beside the video already holds the transcript.
            const transcript = (note.files[0] ? await bridge.readNote(note.files[0]).catch(() => '') : '').split(/\n## (?:Transcript|Text)\n\n/)[1] || '';
            const problem = await saveToBedrock(bedrockDesktop(), note, transcript.trim());
            if (!problem) await post({action: 'bedrock', id: note.id});
            bedrockResult(problem);
          }
        }
      }
    } finally { busy.current = false; setBackground(''); void load(); }
  }, [bedrockResult, load]);
  useEffect(() => {
    if (!enabled) return;
    const first = window.setTimeout(() => void tick(), 4000), timer = window.setInterval(() => void tick(), 180_000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [enabled, tick]);
  useEffect(() => { if (visible && enabled) void load(); }, [visible, enabled, load]);
  // Bedrock was just connected: send it the notes it's missing right away.
  const resumeBedrock = useCallback(() => { bedrockPaused.current = false; setState(current => ({...current, bedrock: ''})); void tick(); }, [tick]);
  return {entries, ...state, background, learn, act, reload: load, resumeBedrock};
}
export type ResearchState = ReturnType<typeof useResearch>;

async function fetchNote(id: string): Promise<ResearchNote | null> {
  try {
    const response = await fetch('/api/ai/research?id=' + encodeURIComponent(id), {credentials: 'same-origin', cache: 'no-store'});
    return response.ok ? (await response.json() as {note?: ResearchNote}).note || null : null;
  } catch { return null; }
}

/** Play and Show in folder for videos Cove saved on this PC. */
export function VideoActions({files}: {files: string[]}) {
  const [message, setMessage] = useState('');
  const bridge = linksBridge();
  if (!files.length || !bridge) return null;
  const run = async (work: Promise<{ok: boolean; error?: string}>) => { const outcome = await work.catch(() => ({ok: false, error: ''})); setMessage(outcome.ok ? '' : outcome.error || 'That video could not be opened.'); };
  return <>{files.map((file, index) => <Fragment key={file}>
    <button type="button" onClick={() => void run(bridge.open(file))}>{files.length > 1 ? `Play video ${index + 1}` : 'Play video'}</button>
    {index === 0 && <button type="button" onClick={() => void run(bridge.reveal(file))}>Show in folder</button>}</Fragment>)}
    {message && <small role="alert">{message}</small>}</>;
}

const statusText = (entry: ResearchEntry) => entry.status === 'waiting' ? 'Waiting for your PC' : entry.status === 'failed' ? 'Couldn’t learn from it' : entry.kind === 'video' ? 'Video' : 'Page';

function Detail({entry, state}: {entry: ResearchEntry; state: ResearchState}) {
  const [note, setNote] = useState<ResearchNote | null>(null), [missing, setMissing] = useState(false), [removing, setRemoving] = useState(false);
  const ready = entry.status === 'ready';
  useEffect(() => {
    if (!ready) return;
    let live = true;
    void fetchNote(entry.id).then(found => { if (live) { setNote(found); setMissing(!found); } });
    return () => { live = false; };
  }, [entry.id, entry.updatedAt, ready]);
  const list = (title: string, items: string[]) => items.length > 0 && <><h4>{title}</h4><ul className="research-points">{items.map(item => <li key={item}>{item}</li>)}</ul></>;
  return <article className="cove-inspector research-detail" aria-label={entry.title}>
    <header><span className="cove-kind"><Icon name={entry.kind === 'video' ? 'film' : 'file'}/>{statusText(entry)}</span><time>{ago(entry.updatedAt)}</time></header>
    <h3>{entry.title}</h3>
    <small>{[entry.by, linkLabel(entry.url)].filter(Boolean).join(' · ')}</small>
    {entry.status === 'waiting' && <p>Cove saves and learns from this when Pacifica is open on your PC.</p>}
    {entry.status === 'failed' && <p>{entry.error || 'That link couldn’t be opened.'}</p>}
    {ready && !note && <p role={missing ? 'alert' : 'status'}>{missing ? 'These notes couldn’t be loaded. Try again.' : 'Opening the notes…'}</p>}
    {note && <><p>{note.summary}</p>{list('What it says', note.takeaways)}{list('How you could use it', note.ideas)}{note.caution && <><h4>Careful</h4><p>{note.caution}</p></>}</>}
    {ready && <small>{entry.bedrock ? 'Also in Bedrock, waiting for your review.' : 'Not in Bedrock yet.'}</small>}
    <div className="cove-inspector-actions">
      <VideoActions files={entry.files}/>
      <a href={entry.url} target="_blank" rel="noopener noreferrer">Open link</a>
      {entry.status === 'failed' && <button type="button" className="is-primary" onClick={() => void state.act({action: 'retry', id: entry.id})}>Try again</button>}
      {removing ? <><button type="button" onClick={() => void state.act({action: 'remove', id: entry.id})}>Remove these notes</button><button type="button" className="cove-quiet" onClick={() => setRemoving(false)}>Keep</button></>
        : <button type="button" className="cove-quiet" onClick={() => setRemoving(true)}>Remove</button>}
    </div>
    {removing && entry.files.length > 0 && <small>The video stays in Cove Videos on your PC.</small>}
  </article>;
}

/** The Research page in Cove: everything it learned from links, newest first. */
export default function CoveResearch({state, name, enabled}: {state: ResearchState; name: string; enabled: boolean}) {
  const [search, setSearch] = useState(''), [selected, setSelected] = useState('');
  const [offer, setOffer] = useState<'no' | 'yes' | 'open'>('no');
  useEffect(() => { let live = true; void bedrockDesktop()?.status().then(status => { if (live && status.installed && !status.connected) setOffer('yes'); }).catch(() => undefined); return () => { live = false; }; }, []);
  const bridge = linksBridge(), wanted = search.trim().toLowerCase();
  const shown = state.entries.filter(entry => !wanted || [entry.title, entry.by, entry.hint, entry.url, ...entry.topics].some(value => value.toLowerCase().includes(wanted)));
  return <section className="cove-list cove-research" aria-labelledby="cove-list-title">
    <header className="cove-list-head"><div><h1 id="cove-list-title">Research</h1><p>Send any video or page link. {name} keeps what’s useful here and uses it in later answers.</p></div>
      {bridge && <button type="button" className="star-new" onClick={() => void bridge.openFolder()}><Icon name="film"/>Cove Videos</button>}</header>
    {!enabled && <p className="cove-empty">Learning from links is off in Stars.</p>}
    {!state.ready && <p className="cove-empty">Research is kept once Pacifica’s secure storage is set up.</p>}
    {state.error && <p className="cove-empty" role="alert">{state.error}</p>}
    {state.bedrock && <p className="cove-empty" role="status">Bedrock didn’t take the notes: {state.bedrock}</p>}
    {offer === 'yes' && <p className="cove-empty research-offer">Connect Bedrock once and Cove saves these notes there too. <button type="button" className="cove-quiet" onClick={() => setOffer('open')}>Connect Bedrock</button></p>}
    {offer === 'open' && bedrockDesktop() && <BedrockConnect bridge={bedrockDesktop()!} onConnected={() => { setOffer('no'); state.resumeBedrock(); }}/>}
    {state.background && <div className="cove-working" role="status"><span className="cove-spinner" aria-hidden="true"/><b>{state.background}</b></div>}
    {state.entries.length > 4 && <input type="search" className="research-search" aria-label="Search research" placeholder="Search research" value={search} onChange={event => setSearch(event.target.value)}/>}
    {shown.length > 0 && <div className="cove-board star-board">{shown.map(entry => <Fragment key={entry.id}>
      <article className="cove-card star-card research-card" data-selected={entry.id === selected} data-off={entry.status !== 'ready' || undefined}>
        <span className="cove-card-head"><span className="star-card-top"><span className="cove-badge" aria-hidden="true"><Icon name={entry.kind === 'video' ? 'film' : 'file'}/></span></span>
          <button type="button" className="star-open" aria-expanded={entry.id === selected} onClick={() => setSelected(current => current === entry.id ? '' : entry.id)}><strong>{entry.title}</strong></button>
          <p className="star-summary">{entry.status === 'failed' ? entry.error : entry.status === 'waiting' ? 'Cove learns from it when Pacifica is open on your PC.' : entry.hint || linkLabel(entry.url)}</p></span>
        <small className="cove-card-meta">{statusText(entry)} · {ago(entry.updatedAt)}</small>
      </article>
      {entry.id === selected && <Detail entry={entry} state={state}/>}
    </Fragment>)}</div>}
    {!shown.length && state.loaded && <div className="cove-empty cove-empty-big"><span aria-hidden="true"><Icon name="film"/></span><p>{wanted ? 'Nothing matches that.' : 'Nothing here yet. Paste a reel, a YouTube video or an article below.'}</p></div>}
  </section>;
}
