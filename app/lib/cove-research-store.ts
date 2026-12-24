import {createHash} from 'node:crypto';
import {seal, unseal} from './connected/store';
import type {Owner} from './connected/types';
import {netStorageReady} from './cove-net/store';
import {workspaceRedis} from './workspace-redis';
import {cleanEntry, cleanNote, entryOf, RESEARCH_LIMITS, type ResearchEntry, type ResearchNote} from './cove-links';

/* Cove's research for one member of a workspace: one small encrypted list (titles and topics, read with each request)
 * and one encrypted record per note (read only when it's used). Changes to the list take a short lock. */

const prefix = 'pacifica:cove-research:v1:';
const keyFor = (owner: Owner) => prefix + createHash('sha256').update(JSON.stringify([owner.workspace, owner.member])).digest('base64url');

export const researchStorageReady = netStorageReady;
/** The same link always has the same id, so sending it again updates its note. */
export const noteId = (url: string) => 'n' + createHash('sha256').update(url).digest('base64url').slice(0, 28);

/** Newest first. Over the limit the oldest go; anything still waiting for the PC stays. */
export function trimEntries(entries: ResearchEntry[]) {
  const seen = new Set<string>();
  const rows = entries.filter(entry => !seen.has(entry.id) && seen.add(entry.id)).sort((a, b) => b.updatedAt - a.updatedAt);
  const over = rows.length - RESEARCH_LIMITS.notes;
  if (over <= 0) return rows;
  const drop = new Set([...rows].reverse().filter(entry => entry.status !== 'waiting').slice(0, over).map(entry => entry.id));
  return rows.filter(entry => !drop.has(entry.id)).slice(0, RESEARCH_LIMITS.notes);
}

export async function readResearch(owner: Owner): Promise<ResearchEntry[]> {
  if (!researchStorageReady()) return [];
  const key = keyFor(owner), raw = await workspaceRedis(['GET', key]);
  if (typeof raw !== 'string') return [];
  const rows = unseal<unknown>(raw, key);
  return trimEntries((Array.isArray(rows) ? rows : []).map(cleanEntry).filter((entry): entry is ResearchEntry => Boolean(entry)));
}

export async function readNotes(owner: Owner, ids: string[]): Promise<ResearchNote[]> {
  if (!ids.length || !researchStorageReady()) return [];
  const keys = ids.map(id => keyFor(owner) + ':' + id), rows = await workspaceRedis(['MGET', ...keys]);
  return (Array.isArray(rows) ? rows : []).flatMap((raw, index) => {
    try { const note = typeof raw === 'string' ? cleanNote(unseal<unknown>(raw, keys[index])) : null; return note ? [note] : []; } catch { return []; }
  });
}

/** Changes the list under a lock; notes dropped from it are deleted. */
export async function changeResearch<R = undefined>(owner: Owner, change: (entries: ResearchEntry[]) => {entries: ResearchEntry[]; result?: R}): Promise<{entries: ResearchEntry[]; result?: R}> {
  const key = keyFor(owner), lock = key + ':lock', token = crypto.randomUUID();
  for (let attempt = 0; attempt < 8; attempt++) {
    if (await workspaceRedis(['SET', lock, token, 'NX', 'PX', 5000]) === 'OK') {
      try {
        const before = await readResearch(owner), outcome = change(before), entries = trimEntries(outcome.entries);
        if (outcome.entries !== before) await workspaceRedis(['SET', key, seal(entries, key)]);
        const kept = new Set(entries.map(entry => entry.id)), gone = before.filter(entry => !kept.has(entry.id)).map(entry => key + ':' + entry.id);
        if (gone.length) await workspaceRedis(['DEL', ...gone]);
        return {entries, result: outcome.result};
      } finally {
        await workspaceRedis(['EVAL', 'if redis.call("GET",KEYS[1])==ARGV[1] then return redis.call("DEL",KEYS[1]) else return 0 end', 1, lock, token]).catch(() => undefined);
      }
    }
    await new Promise(resolve => setTimeout(resolve, 150 + attempt * 100));
  }
  throw new Error('Cove is saving other research. Try again in a moment.');
}

/** Saves a finished note, then lists it. */
export async function saveResearch(owner: Owner, note: ResearchNote) {
  const key = keyFor(owner) + ':' + note.id;
  await workspaceRedis(['SET', key, seal(note, key)]);
  return (await changeResearch(owner, rows => ({entries: [entryOf(note), ...rows.filter(row => row.id !== note.id)]}))).entries;
}
