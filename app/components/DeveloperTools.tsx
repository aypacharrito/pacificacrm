'use client';

import {createContext, useContext, useSyncExternalStore} from 'react';
import styles from './DeveloperTools.module.css';

export const DeveloperToolsContext = createContext(false);
export const useDeveloperTools = () => useContext(DeveloperToolsContext);

// Format service notices only. Never rewrite customer messages or account data.
export function serviceNotice(text: string, developerTools: boolean, fallback: string) {
  if (developerTools) return text;
  const technical = /\b(?:[A-Z]+_(?:API_KEY|MODEL|TOKEN|SECRET|CLIENT_ID)|API key|API credits|server key|STORAGE_[A-Z_]+|OPENAI_[A-Z_]+|invalid_grant|Provider authorization|OAuth|unexpected calendar redirect|too many calendar redirects|OpenAI project|OpenAI could not bill|Token refresh failed|invalid grant|HTTP \d{3}|Cloudflare|webhook secret|not configured|Pacifica created a safe local draft)\b/i;
  return technical.test(text) ? fallback : text;
}

const changed = 'pacifica:developer-tools-changed';
const temporary = new Map<string, boolean>();
function subscribe(notify: () => void) {
  window.addEventListener('storage', notify);
  window.addEventListener(changed, notify);
  return () => {
    window.removeEventListener('storage', notify);
    window.removeEventListener(changed, notify);
  };
}

// The dashboard grants access. A browser preference can only narrow that grant.
// Never put this setting in the profile shared with the rest of the workspace.
export function useDeveloperPreference(allowed: boolean, workspace: string, member: string) {
  const key = 'pacifica:developer-tools:' + JSON.stringify([workspace, member]);
  const read = () => {
    if (!allowed) return false;
    if (temporary.has(key)) return temporary.get(key)!;
    try { return window.localStorage.getItem(key) === 'on'; }
    catch { return false; }
  };
  const enabled = useSyncExternalStore(subscribe, read, () => false);
  function toggle() {
    if (!allowed) return;
    const next = !read();
    try {
      if (next) window.localStorage.setItem(key, 'on');
      else window.localStorage.removeItem(key);
      temporary.delete(key);
    } catch { temporary.set(key, next); }
    window.dispatchEvent(new window.Event(changed));
  }
  return {enabled, toggle};
}

export function DeveloperSwitch({onToggle}: {onToggle: () => void}) {
  const enabled = useDeveloperTools();
  return <button type="button" className={styles.control} role="switch" aria-checked={enabled}
    title="Show technical details on this device" onClick={onToggle}>
    <b>Developer tools</b><span className={styles.track} aria-hidden="true"/>
  </button>;
}
