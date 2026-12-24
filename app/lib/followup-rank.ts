import type {NetItem} from './cove-net/types';

/* What matters most on Cove's Follow-ups: how long each thing has waited, what kind of step it is and which one to start
 * with. Pure and deterministic, so the order never jumps around between refreshes. */

const day = 86_400_000;
export type Lane = 'replies' | 'calls' | 'deadlines' | 'carriers' | 'paperwork' | 'meetings' | 'tasks' | 'other';
export type Wait = 'urgent' | 'long' | 'week' | 'new' | 'open';
export type Rankable = {origin: 'task' | 'net' | 'calendar'; kind: string; when: number | null; allDay: boolean; urgent: boolean; title: string; item?: NetItem; also?: NetItem[]; task?: {createdAt: number; due: string}};

export function laneOf(row: Rankable): Lane {
  if (row.kind === 'meeting') return 'meetings';
  if (row.origin === 'task') return 'tasks';
  if (row.kind === 'renewal' || row.item?.kind === 'deadline') return 'deadlines';
  if (row.kind === 'call' || row.kind === 'lead' || row.kind === 'quote') return 'calls';
  if (row.item?.kind === 'reply' || row.kind === 'text') return 'replies';
  if (row.item?.kind === 'document') return 'paperwork';
  if (row.item?.kind === 'carrier') return 'carriers';
  return 'other';
}

/** Since when it has been waiting on the owner: the oldest message for a combined follow-up. Null for meetings. */
export function waitingSince(row: Rankable): number | null {
  if (row.item) return Math.min(row.item.at, ...(row.also || []).map(item => item.at));
  return row.task ? row.task.createdAt : null;
}
const midnight = (at: number) => { const date = new Date(at); date.setHours(0, 0, 0, 0); return date.getTime(); };
/** Whole calendar days, so something from last night is 1 day old this morning. */
export function daysWaiting(row: Rankable, now: number) {
  const since = waitingSince(row);
  return since === null ? 0 : Math.max(0, Math.round((midnight(now) - midnight(since)) / day));
}
/** Its own deadline (not "came in today"): 'late', 'today' or ''. */
export function dueState(row: Rankable, now: number): 'late' | 'today' | '' {
  const own = row.task ? Boolean(row.task.due) : Boolean(row.item?.dueAt);
  if (!own || row.when === null) return '';
  if (row.when < now && !(row.allDay && row.when >= midnight(now))) return 'late';
  return midnight(row.when) === midnight(now) ? 'today' : '';
}
export function waitOf(row: Rankable, now: number): Wait {
  if (row.urgent || dueState(row, now)) return 'urgent';
  if (row.origin !== 'net') return 'open';
  const days = daysWaiting(row, now);
  return days >= 7 ? 'long' : days >= 2 ? 'week' : 'new';
}

const laneWeight: Record<Lane, number> = {calls: 26, deadlines: 24, replies: 22, paperwork: 18, carriers: 16, tasks: 14, meetings: 8, other: 6};
/** Higher is sooner. Urgent and due first, then by the kind of step and how long someone has waited (two weeks at most). */
export function importance(row: Rankable, now: number) {
  if (row.origin === 'calendar') return !row.allDay && row.when !== null && row.when - now < 3_600_000 ? 300 : laneWeight.meetings;
  const due = dueState(row, now);
  return (row.urgent ? 200 : 0) + (due === 'late' ? 90 : due === 'today' ? 70 : 0) + laneWeight[laneOf(row)] + Math.min(daysWaiting(row, now), 14) * 2 + (row.item?.replyDraft ? 6 : 0);
}
export const byImportance = (now: number) => (a: Rankable, b: Rankable) =>
  importance(b, now) - importance(a, now) || (waitingSince(a) ?? a.when ?? 0) - (waitingSince(b) ?? b.when ?? 0) || a.title.localeCompare(b.title);

const plain = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
/** Two emails from the same sender that ask for the same thing are one follow-up. The newest leads; the rest ride along. */
export function groupRepeats(items: NetItem[]): Array<{item: NetItem; also: NetItem[]}> {
  const groups: NetItem[][] = [], byKey = new Map<string, NetItem[]>();
  for (const item of items) {
    const key = item.source === 'email' ? [item.status, item.kind === 'meeting', plain(item.title), plain(item.from), item.leadId ?? ''].join('\u0000') : '';
    const group = key ? byKey.get(key) : undefined;
    if (group) { group.push(item); continue; }
    const next = [item];
    groups.push(next);
    if (key) byKey.set(key, next);
  }
  const level = {urgent: 0, action: 1, fyi: 2};
  return groups.map(group => {
    const [item, ...also] = [...group].sort((a, b) => level[a.level] - level[b.level] || b.at - a.at);
    return {item, also};
  });
}
