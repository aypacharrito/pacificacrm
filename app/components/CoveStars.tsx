'use client';

import {Fragment, useCallback, useEffect, useRef, useState} from 'react';
import Icon from './Icon';
import {BrowserExtensionCard} from './CoveBrowser';
import {applyStarAction, cleanStars, starKindLabel, starKindPlural, starLibrary, starMeta, STAR_LIMITS, type Star, type StarKind} from '../lib/stars';

/* Stars in Cove: Skills, Tools, Automations and Rules. The list lives in Pacifica's secure storage when it's set up,
 * otherwise on this device (and the browser sends it with each request so Cove still follows it). */

type Library = typeof starLibrary;
export type StarsState = {
  stars: Star[]; library: Library; ready: boolean; loaded: boolean; canEdit: boolean; error: string; local: boolean;
  act: (body: Record<string, unknown>) => Promise<{ok: boolean; claimed?: boolean; star?: Star}>;
  clearError: () => void;
};

export const starKindIcon: Record<StarKind, string> = {skill: 'bulb', tool: 'gear', automation: 'bolt', rule: 'shield'};

export function useStars({workspaceId, canEdit: ownerHint}: {workspaceId: string; canEdit: boolean}): StarsState {
  const localKey = 'pacifica:stars:v1:' + workspaceId;
  const [stars, setStars] = useState<Star[]>(() => cleanStars([]));
  const [state, setState] = useState({ready: false, loaded: false, canEdit: ownerHint, error: '', local: false});
  const starsRef = useRef(stars); starsRef.current = stars;
  const readLocal = useCallback(() => { try { return cleanStars(JSON.parse(localStorage.getItem(localKey) || '[]')); } catch { return cleanStars([]); } }, [localKey]);
  useEffect(() => {
    let live = true;
    void fetch('/api/ai/stars', {credentials: 'same-origin', cache: 'no-store'}).then(async response => {
      const data = await response.json().catch(() => ({})) as {ready?: boolean; canEdit?: boolean; stars?: unknown; error?: string};
      if (!live) return;
      if (response.ok && data.ready) { setStars(cleanStars(data.stars)); setState({ready: true, loaded: true, canEdit: data.canEdit === true, error: '', local: false}); return; }
      // No secure storage yet (or offline): this device keeps the Stars.
      setStars(readLocal()); setState({ready: true, loaded: true, canEdit: response.ok ? data.canEdit !== false : ownerHint, error: response.ok || response.status === 503 ? '' : data.error || '', local: true});
    }).catch(() => { if (live) { setStars(readLocal()); setState({ready: true, loaded: true, canEdit: ownerHint, error: '', local: true}); } });
    return () => { live = false; };
  }, [readLocal, ownerHint]);
  const act = useCallback(async (body: Record<string, unknown>) => {
    if (state.local) {
      const outcome = applyStarAction(starsRef.current, body);
      if (outcome.error) { setState(current => ({...current, error: outcome.error!})); return {ok: false}; }
      const next = cleanStars(outcome.stars);
      starsRef.current = next; setStars(next);
      try { localStorage.setItem(localKey, JSON.stringify(next)); } catch { /* private mode: kept for this visit */ }
      return {ok: true, claimed: outcome.claimed, star: outcome.star};
    }
    try {
      const response = await fetch('/api/ai/stars', {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
      const data = await response.json().catch(() => ({})) as {stars?: unknown; error?: string; claimed?: boolean; star?: Star};
      if (data.stars) { const next = cleanStars(data.stars); starsRef.current = next; setStars(next); }
      if (!response.ok) { setState(current => ({...current, error: data.error || 'Pacifica could not save that Star.'})); return {ok: false}; }
      return {ok: true, claimed: data.claimed, star: data.star};
    } catch { setState(current => ({...current, error: 'Pacifica could not reach the server. Try again.'})); return {ok: false}; }
  }, [state.local, localKey]);
  const clearError = useCallback(() => setState(current => ({...current, error: ''})), []);
  return {stars, library: starLibrary, ...state, act, clearError};
}

type Tab = 'all' | StarKind;
const tabs: Array<[Tab, string]> = [['all', 'All'], ['skill', 'Skills'], ['tool', 'Tools'], ['automation', 'Automations'], ['rule', 'Rules']];
const dayLetters = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const placeholders: Record<Exclude<StarKind, 'tool'>, {name: string; instructions: string; trigger?: string}> = {
  skill: {name: 'Life insurance check-in', instructions: 'What Cove should do, step by step. For example: ask how their family is doing, remind them of their beneficiaries, offer a quick review call.', trigger: 'life check-in, beneficiaries'},
  automation: {name: 'Friday pipeline', instructions: 'What Cove should do each time. For example: list the quotes I sent this week that haven’t been answered and draft a follow-up for each.'},
  rule: {name: 'No texts on Sundays', instructions: 'The standing instruction. For example: never suggest texting clients on Sundays.'},
};

type Draft = {id?: string; kind: Exclude<StarKind, 'tool'>; name: string; summary: string; instructions: string; trigger: string; days: number[]; time: string; browser: boolean};
const emptyDraft = (kind: Draft['kind']): Draft => ({kind, name: '', summary: '', instructions: '', trigger: '', days: kind === 'automation' ? [1, 2, 3, 4, 5] : [], time: '09:00', browser: false});
const draftOf = (star: Star): Draft => ({id: star.id, kind: star.kind === 'tool' ? 'rule' : star.kind, name: star.name, summary: star.summary, instructions: star.instructions, trigger: star.trigger, days: star.schedule?.days ?? [1, 2, 3, 4, 5], time: star.schedule?.time ?? '09:00', browser: Boolean(star.browser)});

function Switch({star, state, label}: {star: Star; state: StarsState; label: string}) {
  return <button type="button" role="switch" className="star-switch" aria-checked={star.enabled} aria-label={(star.enabled ? 'Turn off ' : 'Turn on ') + label}
    disabled={!state.canEdit} onClick={event => { event.stopPropagation(); void state.act({action: 'toggle', id: star.id, enabled: !star.enabled}); }}><span/></button>;
}

/** Create or edit a Skill, Automation or Rule. */
function StarEditor({draft: initial, state, onDone, isNew}: {draft: Draft; state: StarsState; onDone: () => void; isNew: boolean}) {
  const [draft, setDraft] = useState(initial), [saving, setSaving] = useState(false);
  const set = (patch: Partial<Draft>) => setDraft(current => ({...current, ...patch}));
  const hint = placeholders[draft.kind];
  const box = useRef<HTMLFormElement | null>(null);
  useEffect(() => { box.current?.scrollIntoView?.({block: 'nearest', behavior: 'smooth'}); }, []);
  async function save() {
    setSaving(true);
    const outcome = await state.act({action: 'save', star: {id: draft.id, kind: draft.kind, name: draft.name, summary: draft.summary, instructions: draft.instructions, trigger: draft.trigger, browser: draft.kind !== 'rule' && draft.browser,
      ...(draft.kind === 'automation' ? {schedule: {days: draft.days, time: draft.time}} : {}), enabled: true}});
    setSaving(false);
    if (outcome.ok) onDone();
  }
  return <form ref={box} className="cove-inspector star-editor" aria-label={isNew ? 'New Star' : 'Edit ' + initial.name} onSubmit={event => { event.preventDefault(); void save(); }}>
    <header><span className="cove-kind"><Icon name="star"/>{isNew ? 'New Star' : starKindLabel[draft.kind]}</span></header>
    {isNew && <div className="cove-tabs star-kind-pick" role="group" aria-label="Kind of Star">{(['skill', 'automation', 'rule'] as const).map(kind =>
      <button key={kind} type="button" aria-pressed={draft.kind === kind} onClick={() => set({kind, days: kind === 'automation' && !draft.days.length ? [1, 2, 3, 4, 5] : draft.days})}>{starKindLabel[kind]}</button>)}</div>}
    <p className="star-editor-hint">{draft.kind === 'skill' ? 'A skill is know-how Cove uses when you ask for it by name or say one of its phrases.'
      : draft.kind === 'automation' ? 'An automation is a request Cove runs on a schedule while Pacifica is open. The answer lands on Follow-ups; nothing is sent without you.'
      : 'A rule is a standing instruction Cove follows on every request.'}</p>
    <label>Name<input required maxLength={STAR_LIMITS.name} value={draft.name} placeholder={hint.name} onChange={event => set({name: event.target.value})}/></label>
    <label>Short description<input maxLength={STAR_LIMITS.summary} value={draft.summary} placeholder="One line, shown on the card" onChange={event => set({summary: event.target.value})}/></label>
    <label>{draft.kind === 'automation' ? 'What Cove does each time' : draft.kind === 'skill' ? 'How Cove does it' : 'The rule'}<textarea required rows={4} maxLength={STAR_LIMITS.instructions} value={draft.instructions} placeholder={hint.instructions} onChange={event => set({instructions: event.target.value})}/></label>
    {draft.kind === 'skill' && <label>When to use it<input maxLength={STAR_LIMITS.trigger} value={draft.trigger} placeholder={hint.trigger} onChange={event => set({trigger: event.target.value})}/><small>Phrases separated by commas. Saying the skill’s name works too.</small></label>}
    {draft.kind === 'automation' && <div className="star-schedule"><span>Runs on</span>
      <div className="star-days" role="group" aria-label="Days">{dayLetters.map((letter, day) => <button key={day} type="button" aria-label={dayNames[day]} aria-pressed={draft.days.includes(day)}
        onClick={() => set({days: draft.days.includes(day) ? draft.days.filter(item => item !== day) : [...draft.days, day].sort()})}>{letter}</button>)}</div>
      <label className="star-time">at<input type="time" required value={draft.time} onChange={event => set({time: event.target.value})}/></label></div>}
    {draft.kind !== 'rule' && <label className="star-check"><input type="checkbox" checked={draft.browser} onChange={event => set({browser: event.target.checked})}/><span>Works in my Chrome tabs<small>{draft.kind === 'automation' ? 'Needs Pacifica for Chrome. Scheduled runs act only on sites you trust.' : 'Needs Pacifica for Chrome. Cove asks before acting on a site.'}</small></span></label>}
    {state.error && <p className="star-error" role="alert">{state.error}</p>}
    <div className="cove-inspector-actions">
      <button type="submit" className="is-primary" disabled={saving || !draft.name.trim() || !draft.instructions.trim() || (draft.kind === 'automation' && !draft.days.length)}>{saving ? 'Saving…' : isNew ? 'Add Star' : 'Save'}</button>
      <button type="button" onClick={() => { state.clearError(); onDone(); }}>Cancel</button>
      {!isNew && initial.id && <button type="button" className="cove-quiet" onClick={() => void state.act({action: 'remove', id: initial.id}).then(outcome => outcome.ok && onDone())}>Remove</button>}
    </div>
  </form>;
}

/** The Stars page in Cove: your Stars by kind, and the library to add more. */
export default function CoveStars({state, name, extensionVersion = null}: {state: StarsState; name: string; extensionVersion?: string | null}) {
  const [tab, setTab] = useState<Tab>('all');
  const [selected, setSelected] = useState('');
  const [creating, setCreating] = useState<Draft | null>(null);
  const shown = state.stars.filter(star => tab === 'all' || star.kind === tab);
  const added = new Set(state.stars.map(star => star.libraryId).filter(Boolean));
  const library = state.library.filter(item => !added.has(item.libraryId) && (tab === 'all' || item.kind === tab));
  const count = (kind: Tab) => kind === 'all' ? state.stars.filter(star => star.enabled).length : state.stars.filter(star => star.kind === kind && star.enabled).length;
  const active = shown.find(star => star.id === selected);
  const newKind: Draft['kind'] = tab === 'automation' || tab === 'rule' ? tab : 'skill';
  return <section className="cove-list cove-stars" aria-labelledby="cove-list-title">
    <header className="cove-list-head"><div><h1 id="cove-list-title">Stars</h1><p>Skills, Tools, Automations and Rules that shape how {name} works.</p></div>
      {state.canEdit && <button type="button" className="star-new" onClick={() => { setSelected(''); state.clearError(); setCreating(emptyDraft(newKind)); }}><Icon name="plus"/>New Star</button>}</header>
    <div className="cove-tabs" role="group" aria-label="Star filter">{tabs.map(([id, label]) => <button key={id} type="button" aria-pressed={tab === id} onClick={() => { setTab(id); setSelected(''); }}>{label}{id !== 'all' && count(id) > 0 && <span>{count(id)}</span>}</button>)}</div>
    {!state.canEdit && state.loaded && <p className="cove-empty">Only the workspace owner or a manager can change Stars.</p>}
    {state.local && state.loaded && <p className="cove-empty">Stars are saved on this device until Pacifica’s secure storage is set up.</p>}
    {state.error && !creating && !active && <p className="cove-empty" role="alert">{state.error} <button type="button" className="cove-quiet" onClick={state.clearError}>OK</button></p>}
    {(tab === 'all' || tab === 'tool') && <BrowserExtensionCard version={extensionVersion} compact={Boolean(extensionVersion)}/>}
    {creating && <StarEditor key={'new-' + creating.kind} draft={creating} state={state} isNew onDone={() => setCreating(null)}/>}
    {shown.length > 0 && <div className="cove-board star-board">{shown.map(star => <Fragment key={star.id}>
      <article className={`cove-card star-card kind-star-${star.kind}`} data-selected={star.id === selected} data-off={!star.enabled || undefined}>
        <span className="cove-card-head"><span className="star-card-top"><span className="cove-badge" aria-hidden="true"><Icon name={star.tool === 'browser' ? 'window' : star.tool === 'links' ? 'film' : starKindIcon[star.kind]}/></span><Switch star={star} state={state} label={star.name}/></span>
          <button type="button" className="star-open" aria-expanded={star.id === selected} onClick={() => { setCreating(null); state.clearError(); setSelected(current => current === star.id ? '' : star.id); }}><strong>{star.name}</strong></button>
          {star.summary && <p className="star-summary">{star.summary}</p>}</span>
        <small className="cove-card-meta" data-on={star.enabled || undefined}>{starKindLabel[star.kind]} · {starMeta(star)}</small>
      </article>
      {star.id === selected && active && (active.kind === 'tool'
        ? <article className="cove-inspector" aria-label={active.name}><header><span className="cove-kind"><Icon name="gear"/>Built-in tool</span><span>{active.enabled ? 'On' : 'Off'}</span></header><h3>{active.name}</h3><p>{active.summary}</p>
          <small>{active.enabled ? `${name} can use this. Turn it off and ${name} won’t, even if you ask.` : `${name} won’t use this until you turn it back on.`}</small></article>
        : state.canEdit ? <StarEditor key={active.id + active.updatedAt} draft={draftOf(active)} state={state} isNew={false} onDone={() => setSelected('')}/>
        : <article className="cove-inspector" aria-label={active.name}><header><span className="cove-kind"><Icon name={starKindIcon[active.kind]}/>{starKindLabel[active.kind]}</span><span>{starMeta(active)}</span></header><h3>{active.name}</h3><p className="cove-answer">{active.instructions}</p></article>)}
    </Fragment>)}</div>}
    {!shown.length && <div className="cove-empty cove-empty-big"><span aria-hidden="true"><Icon name="star"/></span><p>No {tab === 'all' ? 'Stars' : starKindPlural[tab as StarKind].toLowerCase()} yet. Add one from the library below or make your own.</p></div>}
    {state.canEdit && library.length > 0 && <>
      <h2 className="star-library-title">From the library</h2>
      <div className="cove-board star-board">{library.map(item => <article key={item.libraryId} className={`cove-card star-card is-library kind-star-${item.kind}`}>
        <span className="cove-card-head"><span className="star-card-top"><span className="cove-badge" aria-hidden="true"><Icon name={starKindIcon[item.kind]}/></span>
          <button type="button" className="star-add" aria-label={'Add ' + item.name} onClick={() => void state.act({action: 'add-library', libraryId: item.libraryId})}><Icon name="plus"/>Add</button></span>
          <strong>{item.name}</strong><p className="star-summary">{item.summary}</p></span>
        <small className="cove-card-meta">{starKindLabel[item.kind]}{item.kind === 'automation' || item.kind === 'skill' ? ' · ' + starMeta({...item, id: item.libraryId, enabled: true, source: 'library', createdAt: 0, updatedAt: 0}) : ''}</small>
      </article>)}</div>
    </>}
  </section>;
}

/** Under an answer: which Stars Cove used. */
export function UsedStars({stars}: {stars?: Array<{id: string; name: string; kind: string}>}) {
  if (!stars?.length) return null;
  return <p className="star-used" aria-label="Stars used"><Icon name="star"/>{stars.map(star => star.name).join(' · ')}</p>;
}

/** Cove proposed a Star from the request ("from now on…"): the owner adds it with one press. */
export function StarProposal({star, state}: {star: Star; state: StarsState}) {
  const [status, setStatus] = useState<'idle' | 'saving' | 'added' | 'dismissed'>('idle');
  if (status === 'dismissed') return null;
  return <article className="cove-inspector star-proposal" aria-label={'New Star: ' + star.name}>
    <header><span className="cove-kind"><Icon name={starKindIcon[star.kind]}/>New {starKindLabel[star.kind].toLowerCase()} Star</span><span>{starMeta(star)}</span></header>
    <h3>{star.name}</h3>
    {star.summary && <small>{star.summary}</small>}
    <p className="cove-answer">{star.instructions}</p>
    {state.error && status !== 'added' && <p className="star-error" role="alert">{state.error}</p>}
    <div className="cove-inspector-actions">{status === 'added' ? <span role="status">Added to Stars.</span> : state.canEdit ? <>
      <button type="button" className="is-primary" disabled={status === 'saving'} onClick={() => { setStatus('saving'); void state.act({action: 'save', star: {...star, id: undefined, source: 'cove'}}).then(outcome => setStatus(outcome.ok ? 'added' : 'idle')); }}>{status === 'saving' ? 'Adding…' : 'Add Star'}</button>
      <button type="button" className="cove-quiet" onClick={() => setStatus('dismissed')}>Not now</button></> : <small>Ask the workspace owner to add this Star.</small>}</div>
  </article>;
}
