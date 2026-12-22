'use client';

import {useCallback, useEffect, useRef, useState} from 'react';
import type {ArchonFeed} from '../../lib/archon-activity';

class PrivateRequestError extends Error {
  constructor(readonly status: number, message: string) {super(message);}
}

export async function privateRequest<T>(action?: Record<string, unknown>, query = '', signal?: AbortSignal): Promise<T> {
  const res = await fetch('/api/ai/archon' + query, {method: action ? 'POST' : 'GET', credentials: 'same-origin',
    cache: 'no-store', signal, ...(action && {headers: {'Content-Type': 'application/json'}, body: JSON.stringify(action)})});
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new PrivateRequestError(res.redirected ? 401 : res.status, data?.error || 'Cove could not load the private workspace.');
  return data as T;
}

export function useArchonFeed() {
  const [feed, setFeed] = useState<ArchonFeed | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const controller = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    try {
      const result = await privateRequest<ArchonFeed>(undefined, '', current.signal);
      if (!current.signal.aborted) { setFeed(result); setError(''); }
    } catch (e) {
      if (!current.signal.aborted) {
        if (e instanceof PrivateRequestError && [401,403,404].includes(e.status)) setFeed(null);
        setError(e instanceof Error ? e.message : 'Activity unavailable.');
      }
    } finally {
      if (!current.signal.aborted) setLoading(false);
    }
  }, []);
  const refresh = useCallback(() => {setLoading(true); return load();}, [load]);
  useEffect(() => {
    const first = window.setTimeout(() => void load(), 0);
    function whenVisible() { if (!document.hidden) void load(); }
    const timer = window.setInterval(whenVisible, 60_000);
    document.addEventListener('visibilitychange', whenVisible);
    return () => { clearTimeout(first); controller.current?.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', whenVisible); };
  }, [load]);
  return {feed, error, loading, refresh};
}

export function feedStatus(feed: ArchonFeed | null) {
  if (!feed) return 'Checking for updates…';
  if (!feed.paired) return 'Computer disconnected';
  if (!feed.receivedAt) return 'Waiting for the first update';
  return Date.now() - feed.receivedAt > 420_000 ? 'Updates delayed' : 'Receiving updates';
}

export function ArchonLink() {
  const {feed, error} = useArchonFeed();
  const latest = feed?.report && [...feed.report.events, ...feed.report.jobs].sort((a,b) => b.at - a.at)[0];
  return <a href="/dashboard/archon" className="cove-private-link">
    <span>Private Pacifica</span><small>{error ? 'Activity unavailable' : [feedStatus(feed), latest?.title].filter(Boolean).join(' · ')}</small>
  </a>;
}
