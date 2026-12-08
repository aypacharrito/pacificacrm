import {createHash} from 'node:crypto';
import {seal, unseal} from './connected/store';
import type {Owner} from './connected/types';
import {netStorageReady} from './cove-net/store';
import {workspaceRedis} from './workspace-redis';
import {cleanTask, trimTasks, type CoveTask} from './cove-tasks';

/* Cove's follow-ups for one member of a workspace, in one encrypted record (requests can quote email text).
 * Every change takes a short lock, so the desktop window and the phone never overwrite each other. */

const prefix = 'pacifica:cove-tasks:v1:';
const keyFor = (owner: Owner) => prefix + createHash('sha256').update(JSON.stringify([owner.workspace, owner.member])).digest('base64url');

export const tasksStorageReady = netStorageReady;

export function cleanTasks(raw: unknown, now = Date.now()): CoveTask[] {
  const rows = Array.isArray(raw) ? raw : [];
  const seen = new Set<string>();
  return trimTasks(rows.map(row => cleanTask(row, now)).filter((task): task is CoveTask => {
    if (!task || seen.has(task.id)) return false;
    seen.add(task.id); return true;
  }), now);
}

export async function readTasks(owner: Owner): Promise<CoveTask[]> {
  if (!tasksStorageReady()) return [];
  const key = keyFor(owner), raw = await workspaceRedis(['GET', key]);
  if (typeof raw !== 'string') return [];
  try { return cleanTasks(unseal<unknown>(raw, key)); } catch { return []; }
}

export async function changeTasks(owner: Owner, change: (tasks: CoveTask[]) => CoveTask[]): Promise<CoveTask[]> {
  const key = keyFor(owner), lock = key + ':lock', token = crypto.randomUUID();
  for (let attempt = 0; attempt < 8; attempt++) {
    if (await workspaceRedis(['SET', lock, token, 'NX', 'PX', 5000]) === 'OK') {
      try {
        const next = cleanTasks(change(await readTasks(owner)));
        await workspaceRedis(['SET', key, seal(next, key)]);
        return next;
      } finally {
        await workspaceRedis(['EVAL', 'if redis.call("GET",KEYS[1])==ARGV[1] then return redis.call("DEL",KEYS[1]) else return 0 end', 1, lock, token]).catch(() => undefined);
      }
    }
    await new Promise(resolve => setTimeout(resolve, 150 + attempt * 100));
  }
  throw new Error('Cove is saving another change. Try again in a moment.');
}
