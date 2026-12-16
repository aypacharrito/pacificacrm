import {randomUUID} from 'node:crypto';
import {after} from 'next/server';
import {workspaceRedis} from '../workspace-redis';
import {pathPart} from './normalize';
import {oauthOrigin, providerJson} from './oauth';
import {isConnectedConfigured, seal, unseal, type CalendarWatch, type SyncCache} from './store';
import type {Grant, Owner} from './types';

const day = 86_400_000;
const api = 'https://www.googleapis.com/calendar/v3/';
const channelKey = (id: string) => 'pacifica:connected:v1:calendar-watch:' + id;
type Record = NonNullable<SyncCache['calendars']>[number];
export type CalendarHint = {channel: string; calendar: string; version: string};
type Target = CalendarHint & {owner: Owner; id: string; resourceId: string; expires: number};

function callback() {
  const origin = oauthOrigin('google');
  if (process.env.PACIFICA_CONNECTED_SYNC_ENABLED !== 'true' || !origin?.startsWith('https://') ||
      (process.env.ONYX_URL && process.env.ONYX_URL !== origin)) return;
  return origin + '/api/connected/google/calendar-push';
}

async function stopWatch(grant: Grant, watch: CalendarWatch) {
  await workspaceRedis(['DEL', channelKey(watch.id)]).catch(() => undefined);
  if (!grant.credentials.access || watch.expires <= Date.now()) return;
  await providerJson(api + 'channels/stop', grant.credentials.access, {method: 'POST',
    body: JSON.stringify({id: watch.id, resourceId: watch.resourceId})}).catch(() => undefined);
}

export async function retireWatches(grant: Grant, cache: SyncCache) {
  if (grant.provider !== 'google') return;
  await Promise.all((cache.calendars || []).map(record => record.watch && stopWatch(grant, record.watch)));
}

/** Renew only the calendar already being synchronized. An unavailable watch never blocks the delta path. */
export async function maintainWatch(grant: Grant, record: Record, now: number) {
  if (grant.provider !== 'google' || !grant.credentials.access || (record.watchRetryAt || 0) > now) return;
  const address = callback(), previous = record.watch;
  if (!address || (previous?.version === grant.version && previous.expires > now + day)) return;
  const id = randomUUID(), key = channelKey(id);
  try {
    // The token proves the channel was created here. It contains no account or calendar identifiers.
    const token = seal('events', key + ':token');
    const result = await providerJson<{id?: string; resourceId?: string; expiration?: string}>(
      api + 'calendars/' + pathPart(record.id) + '/events/watch', grant.credentials.access, {
        method: 'POST', body: JSON.stringify({id, token, address, type: 'web_hook', params: {ttl: '604800'}}),
      });
    const expires = Number(result.expiration), resourceId = result.resourceId;
    if (result.id !== id || !resourceId || !Number.isFinite(expires) || expires <= now) throw Error('No calendar watch');
    const target: Target = {channel: id, owner: grant.owner, id: grant.id, calendar: record.id, version: grant.version, resourceId, expires};
    if (await workspaceRedis(['SET', key, seal(target, key), 'PX', expires - now]) !== 'OK') throw Error('Watch unavailable');
    record.watch = {id, resourceId, expires, version: grant.version};
    record.watchRetryAt = now + Math.min(day, Math.floor((expires - now) / 2));
    if (previous) await stopWatch(grant, previous);
    console.info('[connected sync] calendar watch active');
  } catch {
    record.watchRetryAt = now + 6 * 3_600_000;
    console.info('[connected sync] calendar watch deferred');
  }
}

async function deliver(target: Target) {
  const {owner, id, channel, calendar, version} = target;
  const {connectedAutomationAccess} = await import('../clerk-access');
  if (!await connectedAutomationAccess(owner.workspace, owner.member)) return;
  const {syncAccount} = await import('./service');
  await syncAccount(owner, id, false, {channel, calendar, version});
}

/** A notice is only a hint. The encrypted grant and saved provider cursor remain authoritative. */
export async function calendarPush(request: Request, dispatch: (target: Target) => void = target => {
  after(async () => { await deliver(target).catch(() => console.info('[connected sync] calendar delivery deferred')); });
}) {
  const h = request.headers, id = h.get('x-goog-channel-id') || '', token = h.get('x-goog-channel-token') || '';
  const state = h.get('x-goog-resource-state'), number = h.get('x-goog-message-number') || '';
  const status = (code: number) => new Response(null, {status: code});
  if (!isConnectedConfigured() || !callback() || !/^[a-f0-9-]{36}$/.test(id) ||
      !/^[A-Za-z0-9_-]{32,256}$/.test(token)) return status(401);
  const key = channelKey(id);
  try { if (unseal(token, key + ':token') !== 'events') return status(401); }
  catch { return status(401); }
  // The initialization notice can precede the events.watch response.
  if (state === 'sync') return status(204);
  if ((state !== 'exists' && state !== 'not_exists') || !/^[1-9][0-9]{0,19}$/.test(number)) return status(400);
  try {
    const raw = await workspaceRedis(['GET', key]);
    if (typeof raw !== 'string') return status(204);
    const target = unseal<Target>(raw, key);
    if (target.channel !== id || target.resourceId !== h.get('x-goog-resource-id')) return status(401);
    const ttl = target.expires - Date.now();
    if (ttl <= 0) return status(204);
    // Compare decimal strings without losing precision. A newer hint covers all prior cursor changes.
    const claim = "local n=redis.call('GET',KEYS[1]); if n and n>=ARGV[1] then return 0 end; redis.call('SET',KEYS[1],ARGV[1],'PX',ARGV[2]); return 1";
    if (await workspaceRedis(['EVAL', claim, 1, key + ':sequence', number.padStart(20, '0'), ttl]) === 1) dispatch(target);
    return status(204);
  } catch { return status(503); }
}
