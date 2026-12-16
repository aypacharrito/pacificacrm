import type {Event, Message} from '../connected/types';
import {emailKey, netId} from './detect';
import type {NetItem} from './types';

const day = 86_400_000;
export type MeetingCalendar = {key: string; from: number; to: number; events: Event[]};
export type MailEvidence = {message: Message; replies: Message[]};
type Intent = 'book' | 'confirm' | 'link' | 'reply';
const words = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const logistics = /\b(meet(?:ing)?|call|zoom|appointments?|invite|calendar|1 on 1|one on one|availability|schedule|time slot)\b/;
const separate = /\b(reschedul\w*|cancel\w*|declin\w*|rsvp|attend\w*|prepare|prep|agenda|after|follow up|recap|notes?|proposal|documents?|sign\w*|payment|contract|forms?|files?|attach\w*|quote|pricing|application|materials?|recording|minutes|invoice|bring|review|forward|thank\w*)\b/;

/** Only obsolete logistics from email. Never infer that the owner attended, replied, or accepted an invitation. */
export function schedulingIntent(item: NetItem): Intent | undefined {
  if (item.source !== 'email' || !['meeting', 'reply'].includes(item.kind) || item.reopened || item.closedBy === 'owner' || item.status === 'dismissed') return;
  const title = words(item.title), body = words([item.summary, item.evidence].join(' '));
  if (!logistics.test(title + ' ' + body) || separate.test(title) || /\b(send|share|provide|pay|submit|upload|deliver)\b/.test(title) || /\b(and|also|plus|then)\b/.test(title)) return;
  if (/\b(rsvp|reschedul\w*|cancel\w*|attendance|agenda|follow up|recap|documents?|forms?|invoices?|contracts?|proposals?|materials?|attachments?|paperwork|price|pricing|quote|payment)\b/.test(body)) return;
  if (/\b(link|url)\b/.test(title)) return /^(?:find|check|get|request|ask|locate|look for)\b/.test(title) ? 'link' : undefined;
  if (/\b(send|share|provide|forward|email|text)\b.{0,25}\b(link|invite|details|information)\b/.test(body)) return;
  if (/^confirm\b/.test(title)) return 'confirm';
  if (/^(?:book|schedule|arrange|set up|add|accept a time|coordinate|pick a time|choose a time)\b/.test(title)) return 'book';
  if (/^(?:reply|respond)\b/.test(title) && (item.kind === 'meeting' || logistics.test(title))) return 'reply';
}

function replied(mail: MailEvidence | undefined, after: number) {
  const source = mail?.message, sender = emailKey(source?.sender);
  return Boolean(source?.thread && sender && mail?.replies.some(reply => reply.sent && !reply.excluded &&
    reply.thread === source.thread && reply.at > Math.max(after, source.at) && reply.recipients.some(to => emailKey(to) === sender)));
}

const generic = new Set('pacifica insurance agency group services company team office call meeting phone invite calendar google zoom teams video meet online chat appointment discussion introduction intro weekly monthly check follow quick group with from about and for the one virtual personal today tomorrow'.split(' '));
const timeOf = (value?: string) => Date.parse(value || '');
function matches(item: NetItem, intent: Intent, event: Event, mail?: MailEvidence) {
  const start = timeOf(event.start);
  if (event.busyOnly || event.allDay || event.tentative || event.privacy === 'private' || event.privacy === 'confidential' ||
    event.response === 'declined' || event.response === 'tentative' || !Number.isFinite(start) || start < item.at ||
    !Number.isFinite(timeOf(event.end)) || timeOf(event.end) <= start) return false;
  if (intent === 'link' && !event.meeting) return false;
  if (intent === 'confirm' && event.response !== 'accepted') return false;
  // Never treat a proposed alternate slot or a later recurring meeting as the original appointment.
  const proposed = timeOf(item.meeting?.startAt);
  const exact = Math.abs(start - proposed) < 60_000;
  if (Number.isFinite(proposed) && !exact) return false;
  if (!exact && start - item.at > 14 * day) return false;

  const title = ' ' + words(event.title) + ' ';
  const subject = words(mail?.message.subject || item.replySubject || '');
  const context = ' ' + words([item.title, item.meeting?.title, item.summary, item.evidence, subject].join(' ')) + ' ';
  const from = emailKey(mail?.message.sender || item.contact?.email);
  const forwarded = mail?.message.preview.match(/(?:^|\s)From:\s*[^<\n]{0,90}<([^<>\s]+@[^<>\s]+)>/i)?.[1]?.toLowerCase();
  const person = event.participants?.some(address => address === from || address === forwarded);
  const tokens = title.trim().split(' ').filter(token => token.length >= 3 && !generic.has(token) && /[a-z]/.test(token));
  const distinct = tokens.filter(token => context.includes(' ' + token + ' '));
  const namedOrg = distinct.some(token => ['group', 'insurance', 'agency', 'partners'].some(suffix =>
    title.includes(' ' + token + ' ' + suffix + ' ') && context.includes(' ' + token + ' ' + suffix + ' ')));
  const timed = exact || Math.abs(start - timeOf(item.dueAt)) < 60_000;
  // A legacy cache may lack attendees. Require a specific shared organization or a corroborated time and subject.
  return Boolean((person && (timed || distinct.length)) ||
    (namedOrg && (event.meeting || timed) && logistics.test(context)) ||
    (timed && distinct.some(token => token.length >= 5 && (' ' + subject + ' ').includes(' ' + token + ' '))));
}

export function reconcileMeetings(items: NetItem[], calendars: MeetingCalendar[], evidence: Map<string, MailEvidence>, now: number) {
  let closed = 0, reopened = 0;
  for (const item of items) {
    const intent = schedulingIntent(item);
    if (!intent || (item.status !== 'open' && (!item.resolution || item.resolution.reason === 'reply'))) continue;
    const mail = evidence.get(item.id);
    if ((intent === 'reply' || intent === 'confirm') && replied(mail, item.at)) {
      if (item.status === 'open') closed++;
      Object.assign(item, {status: 'done', closedBy: 'auto', updatedAt: now, resolution: {reason: 'reply'}});
      continue;
    }
    const prior = item.resolution;
    if (prior && prior.reason !== 'reply') {
      const calendar = calendars.find(row => row.key === prior.calendar);
      // A disconnected, incomplete or rolled-off calendar is not evidence of a cancellation.
      if (!calendar || !Number.isFinite(calendar.from) || !Number.isFinite(calendar.to) || timeOf(prior.start) < calendar.from || timeOf(prior.start) >= calendar.to) continue;
      const event = calendar.events.find(row => netId(calendar.key, row.id) === prior.event);
      if (event) {
        // The original email can age out. Only conflicting evidence reverses an established match.
        if (event.busyOnly || event.privacy === 'private' || event.privacy === 'confidential') continue;
        const conflict = event.response === 'declined' || event.response === 'tentative' || event.tentative ||
          (intent === 'link' && !event.meeting) || (intent === 'confirm' && (event.response !== 'accepted' || timeOf(prior.start) !== timeOf(event.start)));
        if (!conflict) { prior.start = event.start; continue; }
      }
      delete item.resolution; delete item.closedBy;
      item.status = 'open'; item.updatedAt = now; reopened++;
      continue;
    }
    const candidates = calendars.flatMap(calendar => calendar.events.filter(event => matches(item, intent, event, mail)).map(event => ({calendar, event})));
    if (candidates.length !== 1) continue;
    const {calendar, event} = candidates[0];
    item.resolution = {reason: intent === 'link' ? 'link' : 'scheduled', event: netId(calendar.key, event.id), calendar: calendar.key, start: event.start};
    item.status = 'done'; item.closedBy = 'auto'; item.updatedAt = now; closed++;
  }
  return {closed, reopened};
}
