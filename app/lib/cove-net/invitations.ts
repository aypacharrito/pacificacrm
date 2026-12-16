import type {Message} from '../connected/types';
import {emailKey} from './detect';
import type {NetItem} from './types';

type Slot = {name: string; start: number; end: number; cancelled: boolean};
const offsets: Record<string, number> = {PST: 8, PDT: 7, MST: 7, MDT: 6, CST: 6, CDT: 5, EST: 5, EDT: 4, UTC: 0, GMT: 0};
const days = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const solo = /\b(1 on 1|one on one)\b/;

/** Only single, explicitly dated invitations. Never interpret a task deadline or the age of an email as the meeting end. */
export function invitationSlot(subject: string): Slot | undefined {
  const parts = /^(?:(?:updated )?invitation(?: from an unknown sender)?|cancel(?:l)?ed event(?: with note)?): (.+?) @ (Sun|Mon|Tue|Wed|Thu|Fri|Sat) ([a-z]{3}) (\d{1,2}), (\d{4}) (\d{1,2})(?::([0-5]\d))?(am|pm) [-–] (\d{1,2})(?::([0-5]\d))?(am|pm) \(([a-z]{3})\)(?: \([^()]+\))?$/i.exec(subject.trim().replace(/\s+/g, ' '));
  if (!parts) return;
  const [, name, weekday, mon, date, year, sh, sm, sp, eh, em, ep, zone] = parts;
  const offset = offsets[zone.toUpperCase()], month = months.indexOf(mon.toLowerCase());
  if (offset === undefined || month < 0 || +sh < 1 || +sh > 12 || +eh < 1 || +eh > 12) return;
  const midnight = new Date(Date.UTC(+year, month, +date));
  if (midnight.getUTCMonth() !== month || days[midnight.getUTCDay()] !== weekday.toLowerCase()) return;
  const time = (hour: string, minute: string, ampm: string) => midnight.getTime() +
    (offset + Number(hour) % 12 + (ampm.toLowerCase() === 'pm' ? 12 : 0)) * 3600000 + Number(minute || 0) * 60000;
  const start = time(sh, sm, sp), end = time(eh, em, ep);
  if (end <= start) return;
  return {name: normalize(name), start, end, cancelled: /^cancel/i.test(subject)};
}

const independent = /\b(agenda|documents?|sign|send|review|files?|forms?|materials?|contract|plans?|payment|quote|proposal|prepare|bring|attachment|recap|follow up|recording|after the meeting)\b/;

/** For an older source, use the verbatim invite quote only with an independently matching stored start. */
function quotedSlot(item: NetItem) {
  const direct = invitationSlot(item.evidence);
  if (direct && direct.start === Date.parse(item.meeting?.startAt || '')) return direct;
  const quoted = /^(.*?) (Sun|Mon|Tue|Wed|Thu|Fri|Sat)[a-z]* ([a-z]{3} \d{1,2}, \d{4}) [⋅·] (.+?) (Pacific|Mountain|Central|Eastern) Time\b/i.exec(item.evidence);
  if (!quoted || !item.meeting?.startAt || !/\binvit(?:ed|ation)\b/i.test(item.summary)) return;
  const [, name, weekday, date, range, zone] = quoted;
  for (const season of ['S', 'D']) {
    const slot = invitationSlot('Invitation: ' + name + ' @ ' + weekday + ' ' + date + ' ' + range + ' (' + zone[0] + season + 'T)');
    if (slot && slot.start === Date.parse(item.meeting.startAt)) return slot;
  }
}

export function invitationResolution(item: NetItem, message: Message | undefined, mailbox: Message[], now: number) {
  if (item.status !== 'open' || item.reopened || item.closedBy === 'owner' || item.source !== 'email' || item.kind !== 'meeting' ||
      message?.sent || message?.excluded) return;
  const title = normalize(item.title), text = normalize([item.title, item.summary, item.evidence].join(' '));
  if (independent.test(text) || /\b(and|also|then|plus)\b/.test(title)) return;
  if (!/\b(meeting|invitation|invite|rsvp|call|1 on 1|one on one)\b/.test(title)) return;
  const own = message ? invitationSlot(message.subject) : quotedSlot(item);
  if (own && !own.cancelled && own.end <= now && own.start > item.at && /^(reply|respond|rsvp|attend|accept|decline|confirm)\b/.test(title)) {
    return {reason: 'elapsed' as const, start: new Date(own.start).toISOString()};
  }
  // A new one-on-one can supersede several proposed slots or a cancellation. Match within this one
  // mailbox, using the sender, meeting type and named organization. A separate group invitation cannot qualify.
  if (!/^(schedule|reschedule|book|arrange|set up)\b/.test(title) || !solo.test(text) ||
    (title.startsWith('reschedule') && !own?.cancelled)) return;
  const sender = emailKey(message?.sender || item.contact?.email);
  if (!sender) return;
  const later = mailbox.flatMap(row => {
    if (row.at <= Math.max(item.at, message?.at || 0) || row.sent || row.excluded || emailKey(row.sender) !== sender) return [];
    const slot = invitationSlot(row.subject);
    if (!slot || !solo.test(slot.name) || slot.start === own?.start) return [];
    const org = slot.name.match(/\b([a-z0-9]{3,} (?:group|partners|insurance|agency))\b/)?.[0];
    if (!org || !(' ' + text + ' ').includes(' ' + org + ' ')) return [];
    return [{...slot, at: row.at}];
  }).sort((a, b) => a.at - b.at);
  const active = new Map<number, Slot>();
  for (const slot of later) {
    if (slot.cancelled) active.delete(slot.start);
    else if (slot.start > slot.at) active.set(slot.start, slot);
  }
  const [replacement] = active.values();
  if (active.size === 1 && replacement.end <= now) return {reason: 'invited' as const, start: new Date(replacement.start).toISOString()};
}
