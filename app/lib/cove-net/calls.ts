import {twilioAccountConfig, twilioApiRequest} from '../twilio-rest';
import {twilioPhoneForWorkspace} from '../twilio-workspaces';
import type {NetCall} from './detect';

/* Read-only: the last two days of calls to and from the workspace's business number, so the net can spot missed
 * calls nobody returned. It never places, ends or changes a call. */

type TwilioCallRow = {sid?: string; from?: string; to?: string; status?: string; direction?: string; start_time?: string | null; date_created?: string; duration?: string | null};

export async function recentCalls(workspaceId: string, email: string, now = Date.now()): Promise<{calls: NetCall[]; configured: boolean}> {
  const number = twilioPhoneForWorkspace(workspaceId, email);
  let config: ReturnType<typeof twilioAccountConfig>;
  try { config = twilioAccountConfig(); } catch { return {calls: [], configured: false}; }
  if (!number) return {calls: [], configured: false};
  const after = new Date(now - 2 * 86_400_000).toISOString().slice(0, 10);
  const base = `https://api.twilio.com/2010-04-01/Accounts/${config.accountSid}/Calls.json?PageSize=200&StartTime%3E=${after}`;
  const pages = await Promise.all([`${base}&To=${encodeURIComponent(number)}`, `${base}&From=${encodeURIComponent(number)}`].map(async url => {
    const result = await twilioApiRequest<{calls?: TwilioCallRow[]}>(url, {}, config.credentials);
    if (!result.response.ok) throw new Error('Twilio call history is unavailable.');
    return result.data.calls || [];
  }));
  const calls = pages.flat().flatMap(row => {
    const startedAt = Date.parse(row.start_time || row.date_created || '');
    if (!row.sid || !Number.isFinite(startedAt)) return [];
    return [{sid: row.sid, from: String(row.from || ''), to: String(row.to || ''), status: String(row.status || ''), direction: String(row.direction || ''),
      startedAt, durationSeconds: Number(row.duration) || 0}];
  });
  const unique = [...new Map(calls.map(call => [call.sid, call])).values()];
  // An inbound call rings Pacifica through a child leg. When nobody picks up, the caller hears the closing message and
  // the parent call still ends as "completed", so the child legs decide whether the call was actually answered.
  const parents = unique.filter(call => call.direction === 'inbound' && call.status === 'completed').sort((a, b) => b.startedAt - a.startedAt).slice(0, 15);
  await Promise.all(parents.map(async parent => {
    try {
      const result = await twilioApiRequest<{calls?: TwilioCallRow[]}>(`https://api.twilio.com/2010-04-01/Accounts/${config.accountSid}/Calls.json?PageSize=20&ParentCallSid=${encodeURIComponent(parent.sid)}`, {}, config.credentials);
      const legs = result.response.ok ? result.data.calls || [] : [];
      if (legs.length && !legs.some(leg => leg.status === 'completed' && Number(leg.duration) > 0)) parent.status = 'no-answer';
    } catch { /* unknown stays "completed": better to miss a reminder than to nag about an answered call */ }
  }));
  return {calls: unique, configured: true};
}
