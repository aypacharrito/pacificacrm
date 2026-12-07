// The last inbox page per person, so Email opens with mail on screen while the fresh copy loads.
// Kept on this device only, scoped to workspace + member, capped, and wiped on log out.
const prefix = 'pacifica:mail-cache:';
const maxRows = 50;
const maxAge = 7 * 24 * 60 * 60 * 1000;

export type CachedPage<P> = {query: string; page: P; at: number; choices?: unknown};

function storage(): Storage | null {
  try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; }
}

export function readMailCache<P>(scope: string): CachedPage<P> | null {
  const store = storage();
  if (!store || !scope) return null;
  try {
    const value = JSON.parse(store.getItem(prefix + scope) || 'null') as CachedPage<P> | null;
    if (!value || typeof value.query !== 'string' || !value.page || Date.now() - value.at > maxAge) return null;
    return value;
  } catch { return null; }
}

export function writeMailCache<P extends {rows: unknown[]}>(scope: string, query: string, page: P, choices?: unknown) {
  const store = storage();
  if (!store || !scope) return;
  const value: CachedPage<P> = {query, page: {...page, rows: page.rows.slice(0, maxRows)}, at: Date.now(), choices};
  try { store.setItem(prefix + scope, JSON.stringify(value)); }
  catch { try { store.removeItem(prefix + scope); } catch { /* storage full or blocked */ } }
}

export function clearMailCache() {
  const store = storage();
  if (!store) return;
  try {
    for (let index = store.length - 1; index >= 0; index -= 1) {
      const key = store.key(index);
      if (key?.startsWith(prefix)) store.removeItem(key);
    }
  } catch { /* blocked storage */ }
}
