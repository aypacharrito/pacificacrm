import {decodeSource, encodeSource, listGrants, loadCache, type SyncCache} from '../connected/store';
import type {Grant, MailRow, Message, Owner} from '../connected/types';
import {netId} from './detect';
import {invitationResolution} from './invitations';
import {reconcileMeetings, schedulingIntent, type MailEvidence, type MeetingCalendar} from './meetings';
import type {NetState} from './types';

type Cached = {grant: Grant; cache: SyncCache};

/** The account sync already collected this data. Never page the providers or read message bodies here. */
export async function syncedInputs(owner: Owner): Promise<Cached[]> {
  const grants = (await listGrants(owner)).filter(grant => grant.state !== 'reconnect' &&
    ((grant.enabled.calendar && grant.granted.calendar) || (grant.enabled.mail && grant.granted.mail)));
  return Promise.all(grants.map(async grant => ({grant, cache: await loadCache(owner, grant.id)})));
}

export function unseenCandidates(owner: Owner, inputs: Cached[], seen: NetState['seen'], after: number) {
  const rows: MailRow[] = [];
  for (const {grant, cache} of inputs) {
    if (!grant.enabled.mail || !grant.granted.mail) continue;
    for (const message of cache.mail) {
      if (message.at < after || message.sent || !message.inbox || message.excluded || seen['mail:' + grant.id + ':' + message.id]) continue;
      rows.push({...message, connection: grant.id, account: grant.email, provider: grant.provider,
        source: encodeSource(owner, 'mail', [grant.id, message.id])});
    }
  }
  return rows;
}

export function reconcileSynced(owner: Owner, state: NetState, inputs: Cached[], now: number) {
  const calendars: MeetingCalendar[] = [], evidence = new Map<string, MailEvidence>();
  const sources = new Map<string, {byId: Map<string, Message>; replies: Message[]; mail: Message[]}>();
  for (const {grant, cache} of inputs) {
    if (grant.enabled.mail && grant.granted.mail && state.preferences.email) {
      sources.set(grant.id, {byId: new Map(cache.mail.map(message => [message.id, message])),
        replies: cache.mail.filter(message => message.sent), mail: cache.mail});
    }
    if (!grant.enabled.calendar || !grant.granted.calendar) continue;
    for (const calendar of grant.calendars) {
      if (!(grant.calendarChoices[calendar.id]?.visible ?? calendar.primary) || calendar.busyOnly) continue;
      const record = cache.calendars?.find(row => row.id === calendar.id);
      if (!record?.checked || record.page || record.retryAt || now - record.checked > 3_600_000) continue;
      calendars.push({key: netId(grant.id, calendar.id), from: Date.parse(record.from), to: Date.parse(record.to),
        events: cache.events.filter(event => event.calendar === calendar.id)});
    }
  }
  if (!state.preferences.email) return {calendars, closed: 0, reopened: 0};
  let expired = 0;
  const items = state.items.filter(item => {
    if (item.source !== 'email' || !item.mailSource || (item.kind !== 'meeting' && item.kind !== 'reply')) return false;
    try {
      const [connection, id] = decodeSource(owner, 'mail', item.mailSource, 2);
      const source = sources.get(connection);
      if (!source) return false;
      const message = source.byId.get(id);
      if (item.kind === 'meeting' && item.status === 'open') {
        const resolution = invitationResolution(item, message, source.mail, now);
        if (resolution) {
          item.status = 'done'; item.closedBy = 'auto'; item.updatedAt = now; item.resolution = resolution;
          expired++; return false;
        }
      }
      if (!schedulingIntent(item)) return false;
      if (message) evidence.set(item.id, {message, replies: source.replies});
      return true;
    } catch { return false; }
  });
  const result = reconcileMeetings(items, calendars, evidence, now);
  return {calendars, closed: result.closed + expired, reopened: result.reopened};
}
