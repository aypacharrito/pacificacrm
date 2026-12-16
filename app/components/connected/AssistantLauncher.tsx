'use client';

import {useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode} from 'react';
import {useDialogFocus} from '../../hooks/use-dialog-focus';
import Icon from '../Icon';
import {ArchonLink} from '../../dashboard/archon/ActivityFeed';
import styles from './Assistant.module.css';
import CoveMark from './CoveMark';

export const defaultAssistantName = 'Cove';

// On a computer Cove opens as a floating window: drag it by its top bar, resize it from the corner, minimize it to a
// small bar in the corner, and keep working in Pacifica behind it. Phones keep the bottom sheet.
type Frame = {x: number; y: number; w: number; h: number};
// v2: Cove opens as a full-height window docked on the right (its own sidebar + follow-ups), like Dot. Double-click
// the top bar to dock it there again after moving it.
const FRAME_KEY = 'pacifica.cove.frame.v2';
const MIN = {w: 340, h: 360}, EDGE = 12;
function viewport() { return {w: window.innerWidth || 1280, h: window.innerHeight || 800}; }
function defaultFrame(): Frame {
  const view = viewport(), w = Math.min(Math.max(560, Math.round(view.w * .46)), 880, view.w - 2 * EDGE), h = view.h - 2 * EDGE;
  return {x: view.w - w - EDGE, y: EDGE, w, h};
}
export function fitFrame(frame: Frame, view = viewport()): Frame {
  const w = Math.round(Math.min(Math.max(frame.w, MIN.w), view.w - 2 * EDGE));
  const h = Math.round(Math.min(Math.max(frame.h, MIN.h), view.h - 2 * EDGE));
  return {w, h, x: Math.round(Math.min(Math.max(frame.x, EDGE), view.w - w - EDGE)), y: Math.round(Math.min(Math.max(frame.y, EDGE), view.h - h - EDGE))};
}
function savedFrame(): Frame | null {
  try {
    const value = JSON.parse(window.localStorage.getItem(FRAME_KEY) || 'null');
    return value && [value.x, value.y, value.w, value.h].every(Number.isFinite) ? fitFrame(value) : null;
  } catch { return null; }
}
function useFloating() {
  const [floating, setFloating] = useState(true);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(min-width: 761px)');
    const update = () => setFloating(query.matches);
    update(); query.addEventListener?.('change', update);
    return () => query.removeEventListener?.('change', update);
  }, []);
  return floating;
}

/* Where Cove sits on a computer: docked on the left beside Pacifica's sidebar (default; the page moves over and the
 * right edge resizes it), as its own full page, or popped out as a floating window. Phones keep the bottom sheet. */
export type CoveMode = 'dock' | 'page' | 'float';
const MODE_KEY = 'pacifica.cove.mode', DOCK_KEY = 'pacifica.cove.dock.width', GAP = 10;
export const COVE_MODE_EVENT = 'pacifica:cove-mode';
function savedMode(): CoveMode { try { const value = window.localStorage.getItem(MODE_KEY); return value === 'page' || value === 'float' ? value : 'dock'; } catch { return 'dock'; } }
function fitDock(width: number, view = viewport()) { return Math.round(Math.min(Math.max(width, MIN.w), Math.max(MIN.w, view.w * .7))); }
function savedDock() { try { const value = Number(window.localStorage.getItem(DOCK_KEY)); return Number.isFinite(value) && value > 0 ? fitDock(value) : fitDock(480); } catch { return 480; } }
/** Right edge of Pacifica's own sidebar, so the docked Cove starts just past it. */
function navEdge() {
  const nav = document.querySelector('.app-shell > .sidebar');
  const right = nav instanceof HTMLElement ? nav.getBoundingClientRect().right : 0;
  return Math.round(right > 0 ? right + GAP : EDGE);
}

export type AssistantActivity = 'idle' | 'working' | 'sending' | 'ready' | 'listening' | 'speaking' | 'error';
export const states: Record<AssistantActivity, string> = {
  idle: 'Ready', working: 'Thinking', sending: 'Sending', ready: 'Reply ready',
  listening: 'Listening', speaking: 'Speaking', error: 'Needs attention',
};

export default function AssistantLauncher({name = defaultAssistantName, keepMounted = false, launcherHidden = false, open, activity, blocked, away, onOpen, onClose, onRename, onIntent, privateWorkspace, children}: {
  name?: string; open: boolean; activity: AssistantActivity; blocked: boolean; away: boolean;
  keepMounted?: boolean; launcherHidden?: boolean; privateWorkspace?: boolean; onIntent?: () => void; onOpen: () => void; onClose: () => void; onRename?: (name: string) => Promise<void>; children: ReactNode;
}) {
  const [visited, setVisited] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [renameError, setRenameError] = useState('');
  const renameButton = useRef<HTMLButtonElement | null>(null);
  const dialog = useRef<HTMLElement | null>(null);
  const button = useRef<HTMLButtonElement | null>(null);
  const floating = useFloating();
  const [frame, setFrame] = useState<Frame | null>(null);
  const [minimized, setMinimized] = useState(false);
  const [mode, setModeState] = useState<CoveMode>('dock');
  const [dockWidth, setDockWidth] = useState(480);
  const [edge, setEdge] = useState(EDGE);
  useEffect(() => { setModeState(savedMode()); setDockWidth(savedDock()); }, []);
  const setMode = useCallback((next: CoveMode) => { setModeState(next); setMinimized(false); try { window.localStorage.setItem(MODE_KEY, next); } catch {} }, []);
  const placed = floating && mode !== 'float';
  const windowMode = mode;
  // The main sidebar's "Cove" entry (and anything else) can open Cove in a given mode.
  useEffect(() => {
    const onMode = (event: Event) => { const next = (event as CustomEvent<CoveMode>).detail; if (next === 'dock' || next === 'page' || next === 'float') setMode(next); setVisited(true); onOpen(); };
    window.addEventListener(COVE_MODE_EVENT, onMode);
    return () => window.removeEventListener(COVE_MODE_EVENT, onMode);
  }, [onOpen, setMode]);
  // Docked or full page: measure Pacifica's sidebar, and tell the page how much room Cove takes (html[data-cove]).
  useEffect(() => {
    const root = document.documentElement;
    if (!open || blocked || !placed) { delete root.dataset.cove; root.style.removeProperty('--cove-push'); return; }
    const measure = () => { const left = navEdge(); setEdge(left); setDockWidth(width => fitDock(width)); };
    measure();
    root.dataset.cove = mode;
    window.addEventListener('resize', measure);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    const nav = document.querySelector('.app-shell > .sidebar');
    if (observer && nav) observer.observe(nav);
    return () => { window.removeEventListener('resize', measure); observer?.disconnect(); delete root.dataset.cove; root.style.removeProperty('--cove-push'); };
  }, [open, blocked, placed, mode]);
  useEffect(() => {
    if (open && !blocked && placed && mode === 'dock') document.documentElement.style.setProperty('--cove-push', dockWidth + GAP + 'px');
  }, [open, blocked, placed, mode, dockWidth]);
  const returnFocus = useRef<HTMLElement | null>(null);
  const content = useRef<HTMLDivElement | null>(null);
  const close = useCallback(() => {
    onClose();
    setMinimized(false);
    requestAnimationFrame(() => {
      if (document.activeElement === document.body || dialog.current?.contains(document.activeElement)) {
        const back = returnFocus.current?.isConnected ? returnFocus.current : button.current;
        back?.focus({preventScroll:true});
      }
    });
  }, [onClose]);
  // Phones: a modal sheet that holds focus. Computers: a window that leaves the page usable behind it.
  useDialogFocus(dialog, open && !blocked && !floating, close);
  useEffect(() => {
    if (!open || blocked || !floating) return;
    const panel = dialog.current;
    returnFocus.current = document.activeElement instanceof HTMLElement && !panel?.contains(document.activeElement) ? document.activeElement : null;
    setFrame(current => current || savedFrame() || defaultFrame());
    if (panel && !panel.contains(document.activeElement)) {
      (['textarea', 'input', 'button'].map(tag => content.current?.querySelector<HTMLElement>(`${tag}:not([disabled])`)).find(Boolean) || panel).focus({preventScroll: true});
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // Escape closes Cove unless you are working in something else on the page (a field, or another dialog).
      const active = document.activeElement;
      if (active && !panel?.contains(active) && active.closest('input,textarea,select,[contenteditable=true],[role=dialog],[aria-modal=true]')) return;
      event.preventDefault(); event.stopImmediatePropagation(); close();
    };
    const onResize = () => setFrame(current => current && fitFrame(current));
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
    return () => { document.removeEventListener('keydown', onKey, true); window.removeEventListener('resize', onResize); };
  }, [open, blocked, floating, close]);
  const saveFrame = (next: Frame) => { try { window.localStorage.setItem(FRAME_KEY, JSON.stringify(next)); } catch {} };
  // Drag by the top bar (or the minimized bar); resize from the corner grip.
  function track(event: ReactPointerEvent<HTMLElement>, mode: 'move' | 'resize') {
    if (!floating || event.button !== 0) return;
    if (windowMode === 'dock') { if (event.currentTarget.dataset.coveGrip !== undefined) dockResize(event); return; }
    if (windowMode !== 'float' || !frame) return;
    if (mode === 'move' && (event.target as HTMLElement).closest('button,input,textarea,form,a')) return;
    const start = {x: event.clientX, y: event.clientY, frame}, target = event.currentTarget;
    let moved = false, latest = frame;
    try { target.setPointerCapture(event.pointerId); } catch {}
    const move = (next: PointerEvent) => {
      const dx = next.clientX - start.x, dy = next.clientY - start.y;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      moved = true;
      latest = fitFrame(mode === 'move' ? {...start.frame, x: start.frame.x + dx, y: start.frame.y + dy} : {...start.frame, w: start.frame.w + dx, h: start.frame.h + dy});
      setFrame(latest);
    };
    const end = () => {
      target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', end); target.removeEventListener('pointercancel', end);
      if (moved) saveFrame(latest);
      else if (mode === 'move' && minimized) setMinimized(false);
    };
    target.addEventListener('pointermove', move); target.addEventListener('pointerup', end); target.addEventListener('pointercancel', end);
  }
  function dockResize(event: ReactPointerEvent<HTMLElement>) {
    const start = event.clientX, from = dockWidth, target = event.currentTarget;
    let latest = from;
    try { target.setPointerCapture(event.pointerId); } catch {}
    const move = (next: PointerEvent) => { latest = fitDock(from + next.clientX - start); setDockWidth(latest); };
    const end = () => {
      target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', end); target.removeEventListener('pointercancel', end);
      try { window.localStorage.setItem(DOCK_KEY, String(latest)); } catch {}
    };
    target.addEventListener('pointermove', move); target.addEventListener('pointerup', end); target.addEventListener('pointercancel', end);
  }
  const windowStyle: CSSProperties | undefined = placed
    ? {left: edge, top: EDGE, bottom: EDGE, right: mode === 'page' ? EDGE : 'auto', width: mode === 'page' ? 'auto' : dockWidth, height: 'auto', maxHeight: 'none', transform: 'none'}
    : floating && frame ? (minimized
    ? {right: 24, bottom: 24, left: 'auto', top: 'auto', width: 300, height: 'auto', transform: 'none'}
    : {left: frame.x, top: frame.y, width: frame.w, height: frame.h, maxHeight: 'none', transform: 'none'}) : undefined;
  useEffect(() => {
    if (open) setVisited(true);
    if (open && blocked) onClose();
  }, [open, blocked, onClose]);
  function show() {
    setVisited(true);
    onOpen();
  }
  async function saveName(next: string) {
    if (!onRename || renaming) return;
    setRenaming(true);
    setRenameError('');
    try {
      await onRename(next);
      setEditing(false);
      requestAnimationFrame(() => renameButton.current?.focus({preventScroll: true}));
    } catch (error) {
      setRenameError(error instanceof Error ? error.message : 'The assistant name could not be saved.');
    } finally {
      setRenaming(false);
    }
  }

  return <>
    <div className={styles.launcher} data-away={away} hidden={open || blocked || launcherHidden}>
      <button ref={button} type="button" className={styles.orb} title={name} data-state={activity} aria-label={'Open ' + name + '. ' + states[activity]}
        aria-haspopup="dialog" aria-controls="pacifica-assistant" onPointerEnter={onIntent} onFocus={onIntent} onPointerDown={onIntent} onClick={show}>
        <CoveMark className={styles.core} size={48} activity={activity}/>
      </button>
    </div>
    {!floating && <div className={styles.scrim} data-blocked={blocked} aria-hidden="true" hidden={!open || blocked} onClick={close}/>}
    <section ref={dialog} id="pacifica-assistant" role="dialog" aria-modal={!floating} aria-labelledby="assistant-label" tabIndex={-1}
      className={styles.panel} data-away={away} data-blocked={blocked} data-floating={floating} data-mode={floating ? mode : undefined} data-minimized={floating && mode === 'float' && minimized}
      style={windowStyle} inert={!open || blocked} hidden={!open || blocked}>
      <div className={styles.bar} onPointerDown={event => track(event, 'move')}
        onDoubleClick={event => { if (!floating || mode !== 'float' || (event.target as HTMLElement).closest('button')) return; const next = defaultFrame(); setFrame(next); saveFrame(next); }}>
        <div className={styles.identity}><CoveMark className={styles.core} size={24} open activity={activity}/><h2 id="assistant-label">{name}</h2><span role="status" data-state={activity}>{states[activity]}</span></div>
        <div className={styles.barActions}>
          {onRename && <button ref={renameButton} type="button" aria-label="Rename assistant" title="Rename assistant" aria-expanded={editing} aria-controls={editing ? 'assistant-name-form' : undefined}
            onClick={() => { setDraftName(name); setRenameError(''); setEditing(value => !value); }}><Icon name="edit"/></button>}
          {floating && mode !== 'dock' && <button type="button" aria-label={'Dock ' + name + ' on the left'} title="Dock on the left" onClick={() => setMode('dock')}>
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5"/><path d="M6.5 3v10" stroke="currentColor" strokeWidth="1.5"/></svg></button>}
          {floating && mode !== 'page' && <button type="button" aria-label={'Open ' + name + ' as a full page'} title="Full page" onClick={() => setMode('page')}>
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5 9 7M2.5 13.5 7 9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg></button>}
          {floating && mode !== 'float' && <button type="button" aria-label={'Pop out ' + name} title="Pop out" onClick={() => setMode('float')}>
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><rect x="2.5" y="5.5" width="8" height="8" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5"/><path d="M8 2.5h5.5V8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg></button>}
          {floating && mode === 'float' && <button type="button" aria-label={minimized ? 'Expand ' + name : 'Minimize ' + name} title={minimized ? 'Expand' : 'Minimize'}
            aria-expanded={!minimized} onClick={() => setMinimized(value => !value)}>
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">{minimized
              ? <path d="M4 10l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
              : <path d="M3.5 8h9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>}</svg>
          </button>}
          <button type="button" aria-label={'Close ' + name} title={'Close ' + name} onClick={close}><Icon name="close"/></button>
        </div>
      </div>
      <div ref={content} className={styles.content}>
        {editing && onRename && <form id="assistant-name-form" className={styles.nameForm} onSubmit={event => {
          event.preventDefault();
          void saveName(draftName.trim());
        }}>
          <label>Assistant name <input value={draftName} maxLength={60} required disabled={renaming}
            onChange={event => setDraftName(event.target.value)}/></label>
          <button type="submit" disabled={renaming}>{renaming ? 'Saving…' : 'Save name'}</button>
          <button type="button" disabled={renaming} onClick={() => void saveName('')}>Reset to Cove</button>
          {renameError && <small role="alert">{renameError}</small>}
        </form>}
        {open && !blocked && privateWorkspace && <ArchonLink/>}
        {(visited || open || keepMounted) && children}
      </div>
      {floating && mode === 'float' && !minimized && <div className={styles.grip} data-cove-grip="" aria-hidden="true" onPointerDown={event => track(event, 'resize')}/>}
      {floating && mode === 'dock' && <div className={styles.edgeGrip} data-cove-grip="" role="separator" aria-orientation="vertical" aria-label={'Resize ' + name}
        onPointerDown={event => track(event, 'resize')} onDoubleClick={() => { setDockWidth(480); try { window.localStorage.setItem(DOCK_KEY, '480'); } catch {} }}/>}
    </section>
  </>;
}
