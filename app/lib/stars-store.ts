import {createHash} from 'node:crypto';
import {seal, unseal} from './connected/store';
import {netStorageReady} from './cove-net/store';
import {workspaceRedis} from './workspace-redis';
import {cleanStars, type Star} from './stars';

/* The workspace's Stars, in one encrypted record shared by everyone in the workspace (rules and skills are the
 * business's, not one member's). Every change takes a short lock so two windows never overwrite each other. */

const prefix = 'pacifica:stars:v1:';
const keyFor = (workspace: string) => prefix + createHash('sha256').update(workspace).digest('base64url');

export const starsStorageReady = netStorageReady;

export async function readStars(workspace: string): Promise<Star[]> {
  if (!starsStorageReady()) return cleanStars([]);
  const key = keyFor(workspace), raw = await workspaceRedis(['GET', key]);
  if (typeof raw !== 'string') return cleanStars([]);
  try { return cleanStars(unseal<unknown>(raw, key)); } catch { return cleanStars([]); }
}

/** Applies a change under the lock. `change` may return the list unchanged (and a result) to say "nothing to do". */
export async function changeStars<R = undefined>(workspace: string, change: (stars: Star[]) => {stars: Star[]; result?: R}): Promise<{stars: Star[]; result?: R}> {
  const key = keyFor(workspace), lock = key + ':lock', token = crypto.randomUUID();
  for (let attempt = 0; attempt < 8; attempt++) {
    if (await workspaceRedis(['SET', lock, token, 'NX', 'PX', 5000]) === 'OK') {
      try {
        const before = await readStars(workspace);
        const {stars, result} = change(before);
        const next = cleanStars(stars);
        if (stars !== before) await workspaceRedis(['SET', key, seal(next, key)]);
        return {stars: next, result};
      } finally {
        await workspaceRedis(['EVAL', 'if redis.call("GET",KEYS[1])==ARGV[1] then return redis.call("DEL",KEYS[1]) else return 0 end', 1, lock, token]).catch(() => undefined);
      }
    }
    await new Promise(resolve => setTimeout(resolve, 150 + attempt * 100));
  }
  throw new Error('Stars are saving another change. Try again in a moment.');
}
