import {createHash} from 'node:crypto';
import {cleanCommunications, type StoredCommunication} from '../communications';
import type {NetBrief, NetItem, NetKind, NetLevel, NetSource, NetState} from './types';

/* Pure, deterministic parts of the net: no network, no AI, no storage. Everything here is unit-tested. */

export const netId = (...parts: Array<string | number>) => createHash('sha256').update(parts.join('\u0000')).digest('base64url').slice(0, 24);
export const squash = (value: string) => value.normalize('NFKC').replace(/\s+/gu, ' ').trim();
export const phoneKey = (value: unknown) => String(value || '').replace(/\D/g, '').slice(-10);
export const emailKey = (value: unknown) => {
  const raw = String(value || '').trim().toLowerCase();
  const inBrackets = raw.match(/<([^<>\s]+@[^<>\s]+)>/);
  const address = inBrackets ? inBrackets[1] : raw.match(/[^\s<>"']+@[^\s<>"']+/)?.[0] || '';
  return address.replace(/^mailto:/, '').replace(/[.,;:]+$/, '');
};
export const senderName = (value: string) => squash(value.replace(/<[^>]*>/g, '').replace(/^"|"$/g, '')) || emailKey(value) || 'Unknown sender';

/** The model must quote the message. A quote that isn't really in it means the item isn't grounded and is dropped. */
export function grounded(evidence: unknown, text: string) {
  if (typeof evidence !== 'string') return false;
  const quote = squash(evidence).toLowerCase();
  return quote.length >= 5 && quote.length <= 400 && squash(text).toLowerCase().includes(quote);
}

const insuranceWords = /\b(policy|policies|underwrit\w*|binder|bound|renewal|renew\w*|non-?renew\w*|cancel\w*|lapse\w*|premium|quote\w*|claim\w*|endorsement|declaration\w*|dec page|carrier|coverage|insured|certificate|COI|DMV|SR-?22|appointment|appointed|license\w*|commission\w*|payment due|past due|reinstat\w*|inspection|loss run\w*|producer)\b/i;
const bulkSender = /(?:^|[<\s"])(?:no-?reply|do-?not-?reply|newsletter|news|marketing|promo\w*|offers?|deals?|digest|notifications?|mailer|info|hello|team|updates?)@/i;
const bulkWords = /\b(unsubscribe|view (?:this|it) in (?:your|a) browser|% off|sale ends|limited time|webinar|newsletter|you(?:'|’)re invited to our|black friday|cyber monday|promo code)\b/i;
const automatedWords = /\b(verification code|security code|one-?time (?:pass)?code|sign-?in attempt|password reset|reset your password|2-?step|two-?factor|login code)\b/i;
const promoFolders = /^(CATEGORY_PROMOTIONS|CATEGORY_SOCIAL|CATEGORY_FORUMS|SPAM|TRASH|DRAFT|SENT)$/i;

export type MailCandidate = {id: string; sender: string; subject: string; preview: string; folders: string[]; sent: boolean; inbox: boolean; excluded?: string; at: number};
/** Cheap first pass so the AI only reads mail a person could need to act on. Carrier and policy mail always passes. */
export function mailSkipReason(message: MailCandidate): string {
  if (message.sent) return 'sent';
  if (message.excluded) return message.excluded;
  if (!message.inbox) return 'not-inbox';
  const text = message.sender + ' ' + message.subject + ' ' + message.preview;
  if (automatedWords.test(message.subject + ' ' + message.preview)) return 'security-code';
  if (insuranceWords.test(message.subject + ' ' + message.preview)) return '';
  if (message.folders.some(folder => promoFolders.test(folder))) return 'promotions';
  if (bulkSender.test(message.sender) || bulkWords.test(text)) return 'bulk';
  return '';
}

export type NetLead = {
  id: number; name?: string; phone?: string; email?: string; stage?: string; outcome?: string; status?: string; deletedAt?: string;
  doNotCall?: boolean; importedAt?: string; source?: string; attempts?: number; lastAttemptAt?: string; lastConnectedAt?: string;
  communications?: unknown; policyExpirationDate?: string; renewalDate?: string; policyNumber?: string; product?: string;
  clientStatus?: string; lastCallStartedAt?: string;
};
const live = (leads: NetLead[]) => leads.filter(lead => lead && Number.isFinite(lead.id) && !lead.deletedAt);
export function contactIndex(leads: NetLead[]) {
  const byEmail = new Map<string, NetLead>(), byPhone = new Map<string, NetLead>();
  for (const lead of live(leads)) {
    const email = emailKey(lead.email), phone = phoneKey(lead.phone);
    if (email && !byEmail.has(email)) byEmail.set(email, lead);
    if (phone.length === 10 && !byPhone.has(phone)) byPhone.set(phone, lead);
  }
  return {email: (value: unknown) => byEmail.get(emailKey(value)), phone: (value: unknown) => byPhone.get(phoneKey(value))};
}

const urgentWords = /\b(urgent|asap|emergency|accident|crash|claim|towed|stolen|cancel+ed|cancel+ation|lapse|today|right now|help|call me|llámame|llamame|urgente|accidente|cancelar)\b/i;
const minute = 60_000, hour = 60 * minute, day = 24 * hour;
const messagesOf = (lead: NetLead) => cleanCommunications(lead.communications).filter(item => item.channel === 'sms' || item.channel === 'email')
  .sort((a, b) => Date.parse(a.sentAt) - Date.parse(b.sentAt));
const lastOutboundAt = (lead: NetLead) => Math.max(0, ...messagesOf(lead).filter(item => item.direction === 'outbound' && !/fail|undeliver|cancel/i.test(item.status)).map(item => Date.parse(item.sentAt) || 0),
  Date.parse(lead.lastAttemptAt || '') || 0);

function item(source: NetSource, kind: NetKind, level: NetLevel, id: string, fields: Partial<NetItem> & {title: string; summary: string; at: number}, now: number): NetItem {
  return {id, source, kind, level, evidence: '', from: '', status: 'open', createdAt: now, updatedAt: now, ...fields};
}
const who = (lead: NetLead) => squash(String(lead.name || '')) || String(lead.phone || lead.email || 'A contact');
const contactOf = (lead: NetLead) => ({name: who(lead), phone: String(lead.phone || ''), email: String(lead.email || '')});

/** Texts the owner hasn't answered: the newest message in the thread is from the customer. */
export function unansweredTexts(leads: NetLead[], now: number): NetItem[] {
  const result: NetItem[] = [];
  for (const lead of live(leads)) {
    const messages = messagesOf(lead).filter(item => item.channel === 'sms');
    const last = messages.at(-1);
    if (!last || last.direction !== 'inbound') continue;
    const at = Date.parse(last.sentAt);
    // Caught the moment it arrives (it closes itself once the owner answers); nothing older than 3 days.
    if (!Number.isFinite(at) || at > now + minute || now - at > 3 * day) continue;
    const body = squash(last.body).slice(0, 400);
    const inbound = messages.filter(message => message.direction === 'inbound' && Date.parse(message.sentAt) > lastOutboundAt(lead));
    result.push(item('sms', 'reply', urgentWords.test(inbound.map(m => m.body).join(' ')) ? 'urgent' : 'action', 'sms:' + netId(lead.id, last.providerId || last.id), {
      title: `Reply to ${who(lead)}’s text`, summary: inbound.length > 1 ? `${inbound.length} unanswered texts. Latest: “${body.slice(0, 160)}”` : `“${body.slice(0, 200)}”`,
      evidence: body, from: who(lead), at, leadId: lead.id, contact: contactOf(lead),
    }, now));
  }
  return result;
}

/** New leads nobody has contacted yet. Speed matters most in the first five minutes. */
export function newLeads(leads: NetLead[], now: number): NetItem[] {
  return live(leads).flatMap(lead => {
    const at = Date.parse(lead.importedAt || '');
    if (!Number.isFinite(at) || now - at > 6 * hour || at > now + minute) return [];
    if (lead.doNotCall || (lead.attempts || 0) > 0 || lastOutboundAt(lead) > 0 || /closed|sold|won|lost|dnc/i.test(`${lead.stage} ${lead.outcome}`)) return [];
    return [item('lead', 'new-lead', now - at < 2 * hour ? 'urgent' : 'action', 'lead:' + netId(lead.id, lead.importedAt || ''), {
      title: `New lead: ${who(lead)}`, summary: [lead.product, lead.source].filter(Boolean).join(' · ') || 'Call while the lead is fresh.',
      evidence: [lead.name, lead.phone, lead.product].filter(Boolean).join(' · '), from: String(lead.source || 'Lead'), at, leadId: lead.id, contact: contactOf(lead),
    }, now)];
  });
}

const dateOnly = (value: string) => /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : (() => {
  const match = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!match) return '';
  const year = match[3].length === 2 ? '20' + match[3] : match[3];
  return `${year}-${match[1].padStart(2, '0')}-${match[2].padStart(2, '0')}`;
})();
const renewalWindows = [60, 30, 15, 7, 0] as const;
/** Policies renewing in 60, 30, 15 and 7 days (one reminder per window), and on the day. */
export function renewals(leads: NetLead[], today: string): NetItem[] {
  const base = Date.parse(today + 'T00:00:00Z');
  return live(leads).flatMap(lead => {
    const date = dateOnly(String(lead.renewalDate || lead.policyExpirationDate || '').trim());
    const due = Date.parse(date + 'T00:00:00Z');
    if (!date || !Number.isFinite(due) || !Number.isFinite(base)) return [];
    const days = Math.round((due - base) / day);
    if (days < 0 || days > 60) return [];
    const window = [...renewalWindows].reverse().find(limit => days <= limit)!;
    const label = days === 0 ? 'renews today' : `renews in ${days} day${days === 1 ? '' : 's'}`;
    return [item('renewal', 'renewal', days <= 7 ? 'urgent' : days <= 30 ? 'action' : 'fyi', 'renewal:' + netId(lead.id, date, window), {
      title: `${who(lead)}’s policy ${label}`, summary: [lead.product, lead.policyNumber ? 'Policy ' + lead.policyNumber : '', 'Review the renewal and reach out before it lapses.'].filter(Boolean).join(' · '),
      evidence: `Renewal date: ${date}`, from: 'Renewals', at: base, dueAt: date, leadId: lead.id, contact: contactOf(lead),
    }, base)];
  });
}

/** Quotes sent two or more days ago with no answer from the customer. */
export function quoteFollowUps(leads: NetLead[], now: number): NetItem[] {
  return live(leads).flatMap(lead => {
    if (lead.doNotCall || !/quot/i.test(`${lead.stage} ${lead.outcome} ${lead.status}`) || /sold|won|closed|bound|lost/i.test(`${lead.stage} ${lead.outcome}`)) return [];
    const messages = messagesOf(lead);
    const lastOut = lastOutboundAt(lead);
    const lastIn = Math.max(0, ...messages.filter(m => m.direction === 'inbound').map(m => Date.parse(m.sentAt) || 0));
    if (!lastOut || lastIn > lastOut || now - lastOut < 2 * day || now - lastOut > 21 * day) return [];
    const days = Math.floor((now - lastOut) / day);
    return [item('quote', 'quote-follow-up', days >= 5 ? 'action' : 'fyi', 'quote:' + netId(lead.id, lastOut), {
      title: `Follow up on ${who(lead)}’s quote`, summary: `No reply in ${days} days since your last message.${lead.product ? ' ' + lead.product + '.' : ''}`,
      evidence: `Stage: ${lead.stage || lead.outcome}`, from: 'Quotes', at: lastOut, leadId: lead.id, contact: contactOf(lead),
    }, now)];
  });
}

export type NetCall = {sid: string; from: string; to: string; status: string; direction: string; startedAt: number; durationSeconds: number};
/** Missed inbound calls without a call or text back since. */
export function missedCalls(calls: NetCall[], leads: NetLead[], now: number): NetItem[] {
  const contacts = contactIndex(leads);
  const answeredLater = (phone: string, after: number) => calls.some(call => call.startedAt > after && phoneKey(call.to) === phone && call.direction.startsWith('outbound')) ||
    calls.some(call => call.startedAt > after && phoneKey(call.from) === phone && call.direction === 'inbound' && call.status === 'completed' && call.durationSeconds > 0);
  const newest = new Map<string, NetCall>();
  for (const call of calls) {
    if (call.direction !== 'inbound' || !['no-answer', 'busy', 'failed', 'canceled'].includes(call.status)) continue;
    if (now - call.startedAt > 2 * day || call.startedAt > now + minute) continue;
    const phone = phoneKey(call.from);
    if (phone.length !== 10) continue;
    const previous = newest.get(phone);
    if (!previous || previous.startedAt < call.startedAt) newest.set(phone, call);
  }
  return [...newest.values()].flatMap(call => {
    const phone = phoneKey(call.from), lead = contacts.phone(phone);
    if (answeredLater(phone, call.startedAt) || (lead && lastOutboundAt(lead) > call.startedAt)) return [];
    const tries = calls.filter(other => phoneKey(other.from) === phone && other.direction === 'inbound' && other.startedAt > call.startedAt - day && other.startedAt <= call.startedAt).length;
    const name = lead ? who(lead) : call.from;
    return [item('call', 'callback', tries > 1 || lead ? 'urgent' : 'action', 'call:' + netId(call.sid), {
      title: `Call back ${name}`, summary: `${tries > 1 ? tries + ' missed calls' : 'Missed call'}${lead ? '' : ' from a number that isn’t in your contacts'}.`,
      evidence: `Missed call from ${call.from}`, from: name, at: call.startedAt, leadId: lead?.id, contact: lead ? contactOf(lead) : {name: '', phone: call.from, email: ''},
    }, now)];
  });
}

/** Texts from numbers that aren't contacts yet are stored on auto-created contacts; flag those for review. */
export function lastInbound(lead: NetLead): StoredCommunication | undefined {
  return messagesOf(lead).filter(item => item.direction === 'inbound').at(-1);
}

/** Closes items the owner already handled outside Cove (replied, called back, contact removed). */
export function autoClose(items: NetItem[], leads: NetLead[], calls: NetCall[], now: number) {
  const byId = new Map(live(leads).map(lead => [lead.id, lead]));
  let closed = 0;
  for (const entry of items) {
    if (entry.status !== 'open') continue;
    const lead = entry.leadId === undefined ? undefined : byId.get(entry.leadId);
    let done = false;
    if (entry.leadId !== undefined && !lead && entry.source !== 'email') done = true;
    else if (lead && ['sms', 'lead', 'quote'].includes(entry.source)) done = lastOutboundAt(lead) > entry.at || (entry.source === 'quote' && (lastInbound(lead) ? Date.parse(lastInbound(lead)!.sentAt) > entry.at : false));
    else if (entry.source === 'call') {
      const phone = phoneKey(entry.contact?.phone);
      done = (lead ? lastOutboundAt(lead) > entry.at : false) || calls.some(call => call.startedAt > entry.at && call.direction.startsWith('outbound') && phoneKey(call.to) === phone);
    } else if (entry.source === 'renewal' && entry.dueAt) done = Date.parse(entry.dueAt + 'T00:00:00Z') + 7 * day < now;
    if (done) { entry.status = 'done'; entry.closedBy = 'auto'; entry.updatedAt = now; closed++; }
  }
  return closed;
}

const order: Record<NetLevel, number> = {urgent: 0, action: 1, fyi: 2};
export const sortItems = (items: NetItem[]) => [...items].sort((a, b) => order[a.level] - order[b.level] || b.at - a.at);

/** Adds new items, keeps the owner's Done/Dismiss decisions, and drops a superseded window (e.g. 30-day renewal → 15-day). */
export function mergeItems(state: NetState, incoming: NetItem[], now: number) {
  let added = 0;
  const known = new Set(state.items.map(entry => entry.id));
  for (const next of incoming) {
    if (known.has(next.id)) continue;
    if (next.source === 'renewal' || next.source === 'sms' || next.source === 'quote' || next.source === 'call') {
      // One open item per contact and source: the newest replaces the older open one.
      for (const old of state.items) if (old.status === 'open' && old.source === next.source && old.leadId !== undefined && old.leadId === next.leadId &&
        (next.source !== 'call' || phoneKey(old.contact?.phone) === phoneKey(next.contact?.phone))) {
        old.status = 'done'; old.closedBy = 'auto'; old.updatedAt = now;
      }
    }
    state.items.push(next); known.add(next.id); added++;
  }
  state.items = trimItems(state.items, now);
  return added;
}

export function trimItems(items: NetItem[], now: number) {
  const open = items.filter(entry => entry.status === 'open');
  const closed = items.filter(entry => entry.status !== 'open' && now - entry.updatedAt < 30 * day).sort((a, b) => b.updatedAt - a.updatedAt);
  return [...sortItems(open).slice(0, 250), ...closed.slice(0, 250)];
}

export function trimSeen(seen: Record<string, number>, now: number, keep = 4000) {
  const rows = Object.entries(seen).filter(([, at]) => now - at < 45 * day).sort((a, b) => b[1] - a[1]).slice(0, keep);
  return Object.fromEntries(rows);
}

export type BriefEvent = {title: string; start: string; allDay?: boolean};
/** The morning brief: plain text, built from the net and today's calendar. No AI needed. */
export function buildBrief(items: NetItem[], events: BriefEvent[], date: string, timezone: string, now: number): NetBrief {
  const open = sortItems(items.filter(entry => entry.status === 'open'));
  const urgent = open.filter(entry => entry.level === 'urgent');
  const time = (value: string) => new Date(value).toLocaleTimeString('en-US', {timeZone: timezone, hour: 'numeric', minute: '2-digit'});
  const lines = [
    open.length ? `${open.length} thing${open.length === 1 ? '' : 's'} need${open.length === 1 ? 's' : ''} you${urgent.length ? `, ${urgent.length} urgent` : ''}.` : 'Nothing is waiting on you right now.',
    ...open.slice(0, 5).map(entry => `• ${entry.title}`),
    events.length ? `Calendar: ${events.slice(0, 6).map(event => (event.allDay ? 'All day' : time(event.start)) + ' ' + event.title).join('; ')}.` : 'No calendar events today.',
  ];
  return {date, text: lines.join('\n'), urgent: urgent.length, open: open.length, createdAt: now};
}
