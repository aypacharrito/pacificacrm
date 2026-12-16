import {createHash} from 'node:crypto';
import {isConnectedConfigured, seal, unseal} from '../connected/store';
import type {Owner} from '../connected/types';
import {workspaceRedis, workspaceRedisConfig} from '../workspace-redis';
import {trimItems, trimSeen} from './detect';
import {defaultNetPreferences, emptyNetState, netKinds, type NetItem, type NetPreferences, type NetState, type NetStatus} from './types';

/* Two encrypted records per member of a workspace:
 *  - the run record (items, what was already read, the brief), written only by a run holding the run lock;
 *  - the control record (on/off, sources, the owner's Done/Dismiss decisions), written by the owner's actions.
 * A run applies the owner's decisions when it saves, so a run in progress never undoes a Done or a Dismiss, and the
 * owner never waits for a run. Email excerpts are inside, so both use the connected-accounts encryption key. */

const prefix = 'pacifica:cove-net:v1:';
const ownersKey = prefix + 'owners';
const baseKey = (owner: Owner) => prefix + createHash('sha256').update(JSON.stringify([owner.workspace, owner.member])).digest('base64url');
const day = 86_400_000;

export type NetDecision = {status: NetStatus; at: number};
export type NetControl = {enabled: boolean; enabledAt: number; preferences: NetPreferences; decisions: Record<string, NetDecision>};
const emptyControl = (): NetControl => ({enabled: false, enabledAt: 0, preferences: {...defaultNetPreferences}, decisions: {}});

export const netStorageReady = () => Boolean(workspaceRedisConfig().url) && isConnectedConfigured();

function cleanItem(raw: unknown): NetItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as NetItem;
  if (typeof value.id !== 'string' || typeof value.title !== 'string' || !(netKinds as readonly string[]).includes(value.kind) ||
      !['open', 'done', 'dismissed'].includes(value.status) || !Number.isFinite(value.at)) return null;
  return value;
}

export function cleanControl(raw: unknown): NetControl {
  const base = emptyControl();
  if (!raw || typeof raw !== 'object') return base;
  const value = raw as Partial<NetControl>;
  const decisions = value.decisions && typeof value.decisions === 'object' ? Object.entries(value.decisions)
    .filter(([id, decision]) => typeof id === 'string' && decision && ['open', 'done', 'dismissed'].includes(decision.status) && Number.isFinite(decision.at)) : [];
  return {
    enabled: value.enabled === true, enabledAt: Number(value.enabledAt) || 0,
    preferences: {...defaultNetPreferences, ...Object.fromEntries(Object.entries(value.preferences || {}).filter(([key, flag]) => key in defaultNetPreferences && typeof flag === 'boolean'))},
    decisions: Object.fromEntries(decisions.sort((a, b) => b[1].at - a[1].at).slice(0, 2000)),
  };
}

export function cleanState(raw: unknown): NetState {
  const base = emptyNetState();
  if (!raw || typeof raw !== 'object') return base;
  const value = raw as Partial<NetState>;
  return {
    ...base,
    items: Array.isArray(value.items) ? value.items.map(cleanItem).filter((item): item is NetItem => Boolean(item)) : [],
    seen: value.seen && typeof value.seen === 'object' ? Object.fromEntries(Object.entries(value.seen).filter(([, at]) => Number.isFinite(at))) : {},
    lastRunAt: Number(value.lastRunAt) || 0, lastError: typeof value.lastError === 'string' ? value.lastError.slice(0, 300) : '',
    stats: value.stats && typeof value.stats === 'object' ? value.stats : {}, brief: value.brief,
  };
}

/** The owner's latest decision wins over what a run computed (a run may auto-close; the owner may reopen). */
export function applyDecisions(state: NetState, control: NetControl) {
  for (const item of state.items) {
    const decision = control.decisions[item.id];
    if (decision && decision.at >= item.updatedAt) {
      item.status = decision.status; item.closedBy = decision.status === 'open' ? undefined : 'owner'; item.updatedAt = decision.at;
      item.reopened = decision.status === 'open';
      delete item.resolution;
    }
  }
  state.enabled = control.enabled; state.enabledAt = control.enabledAt; state.preferences = control.preferences;
  return state;
}

async function getSealed(key: string) {
  const raw = await workspaceRedis(['GET', key]);
  if (typeof raw !== 'string') return null;
  try { return unseal<unknown>(raw, key); } catch { return null; }
}

export async function readControl(owner: Owner) {
  return netStorageReady() ? cleanControl(await getSealed(baseKey(owner) + ':control')) : emptyControl();
}
export async function readNet(owner: Owner): Promise<NetState> {
  if (!netStorageReady()) return emptyNetState();
  const [state, control] = await Promise.all([getSealed(baseKey(owner) + ':state'), readControl(owner)]);
  return applyDecisions(cleanState(state), control);
}

/** Saves a run's result with the owner's current decisions applied. Only call while holding the run lock. */
export async function writeRun(owner: Owner, state: NetState) {
  const key = baseKey(owner) + ':state', now = Date.now();
  const control = await readControl(owner);
  applyDecisions(state, control);
  const next = {...state, items: trimItems(state.items, now), seen: trimSeen(state.seen, now)};
  await workspaceRedis(['SET', key, seal(next, key)]);
  return next;
}

export async function updateControl(owner: Owner, change: (control: NetControl) => void) {
  const key = baseKey(owner) + ':control', lock = key + ':lock', token = crypto.randomUUID();
  for (let attempt = 0; attempt < 8; attempt++) {
    if (await workspaceRedis(['SET', lock, token, 'NX', 'PX', 5000]) === 'OK') {
      try {
        const control = cleanControl(await getSealed(key));
        change(control);
        const cutoff = Date.now() - 45 * day;
        control.decisions = Object.fromEntries(Object.entries(control.decisions).filter(([, decision]) => decision.at > cutoff));
        await workspaceRedis(['SET', key, seal(control, key)]);
        const member = JSON.stringify([owner.workspace, owner.member]);
        await workspaceRedis(control.enabled ? ['SADD', ownersKey, member] : ['SREM', ownersKey, member]);
        return control;
      } finally {
        await workspaceRedis(['EVAL', 'if redis.call("GET",KEYS[1])==ARGV[1] then return redis.call("DEL",KEYS[1]) else return 0 end', 1, lock, token]).catch(() => undefined);
      }
    }
    await new Promise(resolve => setTimeout(resolve, 150 + attempt * 100));
  }
  throw new Error('Cove is saving another change. Try again in a moment.');
}

export async function netOwners(): Promise<Owner[]> {
  if (!netStorageReady()) return [];
  const rows = await workspaceRedis(['SMEMBERS', ownersKey]);
  return (Array.isArray(rows) ? rows : []).flatMap(row => {
    try {
      const [workspace, member] = JSON.parse(String(row));
      return typeof workspace === 'string' && typeof member === 'string' && workspace && member ? [{workspace, member}] : [];
    } catch { return []; }
  });
}

/** One run per member at a time, so the scheduler and "Check now" never read the same email twice. */
export async function withRunLock<T>(owner: Owner, seconds: number, work: () => Promise<T>): Promise<T | null> {
  const key = baseKey(owner) + ':run', token = crypto.randomUUID();
  if (await workspaceRedis(['SET', key, token, 'NX', 'EX', seconds]) !== 'OK') return null;
  try { return await work(); }
  finally { await workspaceRedis(['EVAL', 'if redis.call("GET",KEYS[1])==ARGV[1] then return redis.call("DEL",KEYS[1]) else return 0 end', 1, key, token]).catch(() => undefined); }
}

/** A ping that arrives while a run is busy leaves a flag, so the running pass checks once more before it stops. */
export async function markAgain(owner: Owner) { await workspaceRedis(['SET', baseKey(owner) + ':again', '1', 'EX', 300]); }
export async function takeAgain(owner: Owner) { return await workspaceRedis(['DEL', baseKey(owner) + ':again']) === 1; }
