import {aiConfigured} from '../ai-provider';
import {workspaceDay} from '../connected/assistant';
import {calendarRange, inbox, readMail} from '../connected/service';
import {listGrants} from '../connected/store';
import type {MailRow, Owner} from '../connected/types';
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

async function mailCandidates(owner: Owner, state: NetState, now: number) {
  const grants = (await listGrants(owner)).filter(grant => grant.enabled.mail);
  if (!grants.length) return {rows: [] as MailRow[], errors: [] as string[]};
  // On the first run, look back two days so the net starts with what is already waiting.
  const after = Math.max(now - 3 * day, (state.lastRunAt ? state.lastRunAt - day : state.enabledAt - 2 * day));
  const result = await inbox(owner, {view: 'inbox', after}, []);
  const errors = result.coverage.filter(row => row.status === 'unavailable').map(row => `${row.account}: ${row.reason || 'unavailable'}`);
  return {rows: result.rows.filter(row => !state.seen['mail:' + row.connection + ':' + row.id]), errors};
}

async function emailNet(owner: Owner, state: NetState, leads: NetLead[], context: {business: string; owner: string; timezone: string; instructions: string}, now: number, deadline: number) {
  const items: NetItem[] = [], errors: string[] = [];
  let read = 0;
  const {rows, errors: coverage} = await mailCandidates(owner, state, now);
  errors.push(...coverage);
  const contacts = contactIndex(leads);
  for (const row of rows.sort((a, b) => b.at - a.at)) {
    const key = 'mail:' + row.connection + ':' + row.id;
    const skip = mailSkipReason(row);
    if (skip) { state.seen[key] = now; bump(state, 'mailSkipped'); continue; }
    if (read >= maxMailPerRun || Date.now() > deadline - 12_000) break;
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
  return {items, errors, read};
}

async function morningBrief(owner: Owner, state: NetState, officeItems: unknown, timezone: string, now: number) {
  const {first, last, start, end, timezone: zone} = workspaceDay(new Date(now), timezone);
  const hour = Number(new Intl.DateTimeFormat('en-US', {timeZone: zone, hour: 'numeric', hourCycle: 'h23'}).format(now));
  if (hour < 7 || state.brief?.date === first) return;
  const events = await calendarRange(owner, start, end, first, last).then(result => result.events, () => []);
  const crm = cleanOfficeItems(officeItems).filter(item => item.status === 'open' &&
    (item.allDayDate ? item.allDayDate === first : Date.parse(item.dueAt) >= Date.parse(start) && Date.parse(item.dueAt) < Date.parse(end)))
    .map(item => ({title: item.title, start: item.allDayDate || item.dueAt, allDay: Boolean(item.allDayDate)}));
  state.brief = buildBrief(state.items, [...events, ...crm].sort((a, b) => a.start.localeCompare(b.start)), first, zone, now);
}

/** One pass of the net for one member: texts, calls, leads, renewals and quotes, then new email, then the brief. */
export async function runNet(owner: Owner, options: {deadline?: number; email?: string} = {}): Promise<NetRunResult> {
  const deadline = options.deadline || Date.now() + 45_000;
  const control = await readControl(owner);
  if (!control.enabled) return {status: 'off', added: 0, closed: 0, read: 0, errors: []};
  const result = await withRunLock(owner, 75, async (): Promise<NetRunResult> => {
    const now = Date.now(), errors: string[] = [];
    const state = await readNet(owner);
    const preferences = control.preferences;
    const workspace = await readStoredWorkspace(owner.workspace).catch(() => null);
    const leads = (workspace?.leads || []) as NetLead[];
    const profile = workspace?.profile;
    const timezone = profile?.automationTimezone || 'America/Los_Angeles';
    const today = workspaceDay(new Date(now), timezone).first;
    let calls: NetCall[] = [];
    if (preferences.calls) {
      try { calls = (await recentCalls(owner.workspace, options.email || '', now)).calls; }
      catch (error) { errors.push(error instanceof Error ? error.message : 'Call history is unavailable.'); }
    }
    const found: NetItem[] = [
      ...(preferences.texts ? unansweredTexts(leads, now) : []),
      ...(preferences.leads ? newLeads(leads, now) : []),
      ...(preferences.renewals ? renewals(leads, today) : []),
      ...(preferences.quotes ? quoteFollowUps(leads, now) : []),
      ...(preferences.calls ? missedCalls(calls, leads, now) : []),
    ];
    let read = 0;
    if (preferences.email && aiConfigured()) {
      try {
        const mail = await emailNet(owner, state, leads, {business: profile?.businessName || '', owner: profile?.agentName || '', timezone, instructions: profile?.customAiInstructions || ''}, now, deadline);
        found.push(...mail.items); errors.push(...mail.errors); read = mail.read;
      } catch (error) { errors.push('Email check failed: ' + (error instanceof Error ? error.message.slice(0, 160) : 'unknown error')); }
    }
    const added = mergeItems(state, found, now);
    const closed = autoClose(state.items, leads, calls, now);
    // FYI items fade after a week so the list stays about what needs the owner.
    for (const item of state.items) if (item.status === 'open' && item.level === 'fyi' && now - item.createdAt > 7 * day) { item.status = 'dismissed'; item.closedBy = 'auto'; item.updatedAt = now; }
    if (preferences.brief) await morningBrief(owner, state, workspace?.officeItems, timezone, now).catch(() => undefined);
    state.lastRunAt = now;
    state.lastError = errors.slice(0, 3).join(' ').slice(0, 300);
    bump(state, 'runs');
    await writeRun(owner, state);
    return {status: Date.now() > deadline ? 'partial' : 'done', added, closed, read, errors};
  });
  return result || {status: 'busy', added: 0, closed: 0, read: 0, errors: []};
}
