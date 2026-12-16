import {aiConfigured} from '../ai-provider';
import {workspaceDay} from '../connected/assistant';
import {inbox, readMail} from '../connected/service';
import {eventOverlap} from '../connected/normalize';
import type {Owner} from '../connected/types';
import type {MeetingCalendar} from './meetings';
import {reconcileSynced, syncedInputs, unseenCandidates} from './synced';
import {cleanOfficeItems} from '../office-schedule';
import {readStoredWorkspace} from '../workspace-storage';
import {recentCalls} from './calls';
import {autoClose, buildBrief, contactIndex, mailSkipReason, mergeItems, missedCalls, newLeads, quoteFollowUps, renewals, unansweredTexts, type NetCall, type NetLead} from './detect';
import {classifyMail, mailItem, type MailForNet} from './email';
import {readControl, readNet, withRunLock, writeRun} from './store';
import type {NetItem, NetState} from './types';

const day = 86_400_000;
const maxMailPerRun = 8;

export type NetRunResult = {status: 'off' | 'busy' | 'done' | 'partial'; added: number; closed: number; read: number; errors: string[]};

function bump(state: NetState, key: string, by = 1) { state.stats[key] = (state.stats[key] || 0) + by; }

type Inputs = Awaited<ReturnType<typeof syncedInputs>>;
async function mailCandidates(owner: Owner, state: NetState, now: number, inputs: Inputs, cacheOnly: boolean) {
  const after = Math.max(now - 3 * day, state.lastRunAt ? state.lastRunAt - day : state.enabledAt - 2 * day);
  const rows = unseenCandidates(owner, inputs, state.seen, after);
  const missing = inputs.filter(({grant}) => grant.enabled.mail && grant.granted.mail &&
    (!grant.mailSync || now - grant.mailSync > 30 * 60_000)).map(({grant}) => grant.id);
  if (cacheOnly || !missing.length) return {rows, errors: [] as string[]};
  // Keep the existing bounded fallback only for accounts without a current sync.
  const result = await inbox(owner, {view: 'inbox', after}, missing);
  const errors = result.coverage.filter(row => row.status === 'unavailable').map(row => `${row.account}: ${row.reason || 'unavailable'}`);
  const known = new Set(rows.map(row => row.connection + ':' + row.id));
  for (const row of result.rows) {
    const key = row.connection + ':' + row.id;
    if (!known.has(key) && !state.seen['mail:' + key]) rows.push(row);
  }
  return {rows, errors};
}

async function emailNet(owner: Owner, state: NetState, leads: NetLead[], context: {business: string; owner: string; timezone: string; instructions: string}, now: number, deadline: number, inputs: Inputs, cacheOnly: boolean) {
  const items: NetItem[] = [], errors: string[] = [];
  let read = 0, pending = false;
  const {rows, errors: coverage} = await mailCandidates(owner, state, now, inputs, cacheOnly);
  errors.push(...coverage);
  const contacts = contactIndex(leads);
  for (const row of rows.sort((a, b) => b.at - a.at)) {
    const key = 'mail:' + row.connection + ':' + row.id;
    const skip = mailSkipReason(row);
    if (skip) { state.seen[key] = now; bump(state, 'mailSkipped'); continue; }
    if (read >= maxMailPerRun || Date.now() > deadline - 12_000) { pending = true; break; }
    const tries = 'try:' + key;
    try {
      const detail = await readMail(owner, row.source);
      const mail: MailForNet = {id: row.id, source: row.source, sender: row.sender, subject: row.subject, at: row.at, account: row.account, hasAttachments: row.hasAttachments,
        text: [detail.text, detail.attachments.length ? 'Attachments: ' + detail.attachments.map(file => file.name).join(', ') : ''].filter(Boolean).join('\n')};
      read++;
      const verdict = await classifyMail(mail, {...context, now: new Date(now).toISOString()}, now);
      state.seen[key] = now; delete state.seen[tries];
      if (!verdict) { bump(state, 'mailUngrounded'); continue; }
      const entry = mailItem(mail, verdict, contacts.email(row.sender), now);
      if (entry) items.push(entry); else bump(state, 'mailIgnored');
    } catch (error) {
      // Try the same email again on the next run, up to three times, then move on.
      state.seen[tries] = (state.seen[tries] || 0) + 1;
      if (state.seen[tries] >= 3) { state.seen[key] = now; delete state.seen[tries]; }
      errors.push('An email could not be read: ' + (error instanceof Error ? error.message.slice(0, 120) : 'unknown error'));
      bump(state, 'mailErrors');
    }
  }
  bump(state, 'mailRead', read);
  return {items, errors, read, pending};
}

function morningBrief(calendars: MeetingCalendar[], state: NetState, officeItems: unknown, timezone: string, now: number) {
  const {first, last, start, end, timezone: zone} = workspaceDay(new Date(now), timezone);
  const hour = Number(new Intl.DateTimeFormat('en-US', {timeZone: zone, hour: 'numeric', hourCycle: 'h23'}).format(now));
  if (hour < 7) return;
  const events = calendars.flatMap(calendar => calendar.events.filter(event => event.response !== 'declined' && eventOverlap(event, start, end, first, last)));
  const crm = cleanOfficeItems(officeItems).filter(item => item.status === 'open' &&
    (item.allDayDate ? item.allDayDate === first : Date.parse(item.dueAt) >= Date.parse(start) && Date.parse(item.dueAt) < Date.parse(end)))
    .map(item => ({title: item.title, start: item.allDayDate || item.dueAt, allDay: Boolean(item.allDayDate)}));
  state.brief = buildBrief(state.items, [...events, ...crm].sort((a, b) => a.start.localeCompare(b.start)), first, zone, now);
}

/** One pass of the net for one member: texts, calls, leads, renewals and quotes, then new email, then the brief. */
export async function runNet(owner: Owner, options: {deadline?: number; email?: string; changed?: 'calendar' | 'mail'} = {}): Promise<NetRunResult> {
  const deadline = options.deadline || Date.now() + 45_000;
  const control = await readControl(owner);
  if (!control.enabled) return {status: 'off', added: 0, closed: 0, read: 0, errors: []};
  const result = await withRunLock(owner, 75, async (): Promise<NetRunResult> => {
    const now = Date.now(), errors: string[] = [];
    const state = await readNet(owner);
    const preferences = control.preferences;
    const inputs = await syncedInputs(owner);
    const workspace = options.changed === 'calendar' && !preferences.brief ? null : await readStoredWorkspace(owner.workspace).catch(() => null);
    const leads = (workspace?.leads || []) as NetLead[];
    const profile = workspace?.profile;
    const timezone = profile?.automationTimezone || 'America/Los_Angeles';
    const today = workspaceDay(new Date(now), timezone).first;
    let calls: NetCall[] = [];
    if (!options.changed && preferences.calls) {
      try { calls = (await recentCalls(owner.workspace, options.email || '', now)).calls; }
      catch (error) { errors.push(error instanceof Error ? error.message : 'Call history is unavailable.'); }
    }
    const found: NetItem[] = options.changed ? [] : [
      ...(preferences.texts ? unansweredTexts(leads, now) : []),
      ...(preferences.leads ? newLeads(leads, now) : []),
      ...(preferences.renewals ? renewals(leads, today) : []),
      ...(preferences.quotes ? quoteFollowUps(leads, now) : []),
      ...(preferences.calls ? missedCalls(calls, leads, now) : []),
    ];
    let read = 0, pending = false;
    if (options.changed !== 'calendar' && preferences.email && aiConfigured()) {
      try {
        const mail = await emailNet(owner, state, leads, {business: profile?.businessName || '', owner: profile?.agentName || '', timezone, instructions: profile?.customAiInstructions || ''}, now, deadline, inputs, Boolean(options.changed));
        found.push(...mail.items); errors.push(...mail.errors); read = mail.read; pending = mail.pending;
      } catch (error) { errors.push('Email check failed: ' + (error instanceof Error ? error.message.slice(0, 160) : 'unknown error')); }
    }
    const added = found.length ? mergeItems(state, found, now) : 0;
    const meetings = reconcileSynced(owner, state, inputs, now);
    const closed = meetings.closed + (options.changed ? 0 : autoClose(state.items, leads, calls, now));
    // FYI items fade after a week so the list stays about what needs the owner.
    if (!options.changed) for (const item of state.items) if (item.status === 'open' && item.level === 'fyi' && now - item.createdAt > 7 * day) { item.status = 'dismissed'; item.closedBy = 'auto'; item.updatedAt = now; }
    if (preferences.brief) morningBrief(meetings.calendars, state, workspace?.officeItems, timezone, now);
    else delete state.brief;
    if (!options.changed) {
      state.lastRunAt = now;
      state.lastError = errors.slice(0, 3).join(' ').slice(0, 300);
    } else if (errors.length) state.lastError = errors.slice(0, 3).join(' ').slice(0, 300);
    bump(state, 'runs');
    await writeRun(owner, state);
    return {status: pending || Date.now() > deadline ? 'partial' : 'done', added, closed, read, errors};
  });
  return result || {status: 'busy', added: 0, closed: 0, read: 0, errors: []};
}
