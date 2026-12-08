'use client';

import {useEffect, useState} from 'react';
import type {CoveFileSearch} from '../lib/cove-actions';

type FileHit = {id: string; name: string; folder: string; kind: string; size: number; modified: number; cloud: boolean; snippet: string};
type FindResult = {ok: boolean; error?: string; source?: 'bedrock' | 'folders'; indexedAt?: number; complete?: boolean; results: FileHit[]};
type LocalFiles = {find: (input: CoveFileSearch) => Promise<FindResult>; open: (id: string) => Promise<{ok: boolean; error?: string}>; reveal: (id: string) => Promise<{ok: boolean; error?: string}>};

export const localFilesBridge = () => typeof window === 'undefined' ? undefined : (window as Window & {pacificaDesktop?: {localFiles?: LocalFiles}}).pacificaDesktop?.localFiles;

const size = (bytes: number) => bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : bytes ? `${Math.max(1, Math.round(bytes / 1024))} KB` : '';

/** Files Cove found on this PC. The search runs inside the Windows app; names stay on the computer. */
export default function CoveFiles({search, onResult}: {search: CoveFileSearch; onResult?: (text: string) => void}) {
  const [result, setResult] = useState<FindResult | null>(null);
  const [message, setMessage] = useState('');
  const bridge = localFilesBridge();
  useEffect(() => {
    if (!bridge) return;
    let active = true;
    bridge.find(search).then(found => {
      if (!active) return;
      setResult(found);
      onResult?.(found.ok ? found.results.length ? `I found ${found.results.length} possible file${found.results.length === 1 ? '' : 's'} on this PC. The best match is “${found.results[0].name}”.` : 'I didn’t find a matching file on this PC.' : found.error || 'File search failed.');
    }, () => active && setResult({ok: false, error: 'File search failed. Try again.', results: []}));
    return () => { active = false; };
    // A new search object starts a new search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);
  if (!bridge) return <section className="ai-control-panel cove-files" aria-label="Files on this PC"><h3>Find “{search.query}”</h3>
    <p>File search works in the Pacifica app for Windows, where your files are. Open Pacifica on your PC and ask again.</p></section>;
  async function open(id: string, reveal: boolean) {
    const outcome = await (reveal ? bridge!.reveal(id) : bridge!.open(id)).catch(() => ({ok: false, error: 'That file could not be opened.'}));
    setMessage(outcome.ok ? '' : outcome.error || 'That file could not be opened.');
  }
  return <section className="ai-control-panel cove-files" aria-label="Files on this PC">
    <h3>Files on this PC: “{search.query}”</h3>
    {!result && <p>Searching your files…</p>}
    {result && !result.ok && <p role="alert">{result.error}</p>}
    {result?.ok && !result.results.length && <p>No match. Try another word from the file name, or open Bedrock → All my files so it can index the text inside your PDFs.</p>}
    {result?.ok && result.results.length > 0 && <ul className="cove-files-list">{result.results.map(file => <li key={file.id}>
      <div><b>{file.name}</b><small>{[file.kind, size(file.size), file.modified ? new Date(file.modified * 1000).toLocaleDateString() : '', file.cloud ? 'OneDrive (not downloaded)' : ''].filter(Boolean).join(' · ')}</small>
        <small className="cove-files-folder">{file.folder}</small>{file.snippet && <q>{file.snippet}</q>}</div>
      <div><button type="button" onClick={() => void open(file.id, false)}>Open</button><button type="button" onClick={() => void open(file.id, true)}>Show in folder</button></div>
    </li>)}</ul>}
    {result?.ok && <small>{result.source === 'bedrock' ? `Searched Bedrock’s index of your files${result.indexedAt ? ` (updated ${new Date(result.indexedAt * 1000).toLocaleString()})` : ''} and recent files.` : `Searched file names in Desktop, Documents, Downloads and Pictures${result.complete === false ? ' (stopped early; Bedrock’s index searches everything)' : ''}.`}</small>}
    {message && <p role="alert">{message}</p>}
  </section>;
}
