// The last data a tab showed, per person, so Calendar and Messages open with content while fresh data loads.
// Same rules as the Email inbox cache: this device only, scoped to workspace + member, a week old at most,
// and wiped on Log out.
const prefix = 'pacifica:view-cache:';
const maxAge = 7 * 24 * 60 * 60 * 1000;

type Entry<T> = {at: number; value: T};

function storage(): Storage | null {
  try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; }
}

export function readViewCache<T>(kind: string, scope: string): T | null {
  const store = storage();
  if (!store || !scope) return null;
  try {
    const entry = JSON.parse(store.getItem(prefix + kind + ':' + scope) || 'null') as Entry<T> | null;
    if (!entry || typeof entry.at !== 'number' || Date.now() - entry.at > maxAge || entry.value == null) return null;
    return entry.value;
  } catch { return null; }
}

export function writeViewCache<T>(kind: string, scope: string, value: T) {
  const store = storage();
  if (!store || !scope) return;
  const key = prefix + kind + ':' + scope;
  try { store.setItem(key, JSON.stringify({at: Date.now(), value} satisfies Entry<T>)); }
  catch { try { store.removeItem(key); } catch { /* storage full or blocked */ } }
}

export function clearViewCache() {
  const store = storage();
  if (!store) return;
  try {
    for (let index = store.length - 1; index >= 0; index -= 1) {
      const key = store.key(index);
      if (key?.startsWith(prefix)) store.removeItem(key);
    }
  } catch { /* blocked storage */ }
}
