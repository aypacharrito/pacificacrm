import {cleanOfficeItems} from '../office-schedule';
import {readStoredWorkspace} from '../workspace-storage';
import {removeCrmDuplicates} from './legacy';
import {calendarLink, calendarRange, inbox, mailLink, selectedPreferences} from './service';
import type {Owner} from './types';
import {netStorageReady, readNet} from '../cove-net/store';

export type ConnectedSource = {label: string; detail: string; href: string};
type Intent = 'today' | 'calendar' | 'meetings' | 'starred' | 'carrier';
const changing = /\b(book|schedule a|send|invite|move|delete|cancel|create|reschedule|add)\b/;
const calendarWords = /\b(calendar|calendario|schedule|agenda|appointments?|citas?|meetings?|reuniones?|events?|plans?)\b|\bwhat do i have\b|\bwhats on\b|\banything (?:on|planned|scheduled)\b|\bam i (?:free|busy)\b/;
const dayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const spanishDays = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const plain = (question: string) => question.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '');

export function connectedIntent(question: string): Intent | undefined {
  const text = plain(question);
  // "Are all my meetings on my Google Calendar?": meetings set up over email that aren't on the calendar yet.
  if (/\b(meetings?|appointments?|calls?|reuniones|citas)\b/.test(text) && /\bcalendar|calendario\b/.test(text) &&
      (/\b(are|is|did|were|have) (?:all|every|any) (?:of )?my\b/.test(text) || /\b(missing|not on|arent on|isnt on|left off|not in)\b/.test(text)) &&
      !changing.test(text)) return 'meetings';
  if ((/\b(today|hoy)\b/.test(text) && calendarWords.test(text) ||
       /\b(?:whats|what is|how does|hows|how is)\s+my day\b|\bmy day (?:look|looking)\b|\bwhats on (?:for )?today\b|\bcomo (?:se ve|esta) mi dia\b/.test(text)) &&
      !changing.test(text)) return 'today';
  if (calendarWords.test(text) && calendarWindowWord(text) && !changing.test(text)) return 'calendar';
  if (/\b(starred|flagged|destacados|marcados)\b/.test(text) && /\b(mail|email|emails|messages|correo|correos)\b/.test(text) &&
      !/\b(send|archive|trash|delete|unstar|move|mark)\b/.test(text)) return 'starred';
  if (/\b(carrier|carriers|aseguradora|aseguradoras)\b/.test(text) && /\b(follow.?ups?|rate books?|seguimiento)\b/.test(text) &&
      !/\b(send|archive|trash|delete|move)\b/.test(text)) return 'carrier';
}

function calendarWindowWord(text: string) {
  return /\b(tomorrow|manana|yesterday|ayer|this week|next week|this weekend|esta semana|la proxima semana|proxima semana|semana que viene|week)\b/.test(text) ||
    [...dayNames, ...spanishDays].some(name => new RegExp('\\b' + name + '\\b').test(text));
}

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** The days a calendar question covers, as workspace-local YYYY-MM-DD (first inclusive, last exclusive). */
export function calendarDays(question: string, today: string): {first: string; last: string; label: string} {
  const text = plain(question), base = Date.parse(today + 'T00:00:00Z'), dow = new Date(base).getUTCDay();
  const span = (offset: number, days: number, label: string) => ({first: isoDay(base + offset * 86_400_000), last: isoDay(base + (offset + days) * 86_400_000), label});
  if (/\b(tomorrow|manana)\b/.test(text) && !/\bmanana\b.*\b(?:de|en) la\b/.test(text)) return span(1, 1, 'tomorrow');
  if (/\b(yesterday|ayer)\b/.test(text)) return span(-1, 1, 'yesterday');
  if (/\b(next week|la proxima semana|proxima semana|semana que viene)\b/.test(text)) { const monday = (8 - dow) % 7 || 7; return span(monday, 7, 'next week'); }
  if (/\b(this weekend|el fin de semana|este fin de semana)\b/.test(text)) { const saturday = (6 - dow + 7) % 7; return span(dow === 0 ? 0 : saturday, dow === 0 ? 1 : 2, 'this weekend'); }
  if (/\b(this week|esta semana|week)\b/.test(text)) return span(0, dow === 0 ? 1 : 8 - dow, 'this week');
  const named = [dayNames, spanishDays].map(names => names.findIndex(name => new RegExp('\\b' + name + '\\b').test(text))).find(index => index >= 0);
  if (named !== undefined && named >= 0) {
    const until = (named - dow + 7) % 7, ahead = until === 0 && /\bnext\b/.test(text) ? 7 : until;
    return span(ahead, 1, dayNames[named][0].toUpperCase() + dayNames[named].slice(1));
  }
  return span(0, 1, 'today');
}

function zonedDate(date: Date, timezone: string, withTime: boolean) {
  return new Map<string, string>(new Intl.DateTimeFormat('en', {timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    ...(withTime ? {hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'} : {})}).formatToParts(date).map(part => [part.type, part.value]));
}
function midnight(date: string, timezone: string) {
  const wall = Date.parse(date + 'T00:00:00Z');
  let instant = wall;
  for (let i = 0; i < 3; i++) {
    const parts = zonedDate(new Date(instant), timezone, true);
    const inZone = Date.parse(['year', 'month', 'day'].map(key => parts.get(key)).join('-') + 'T' +
      ['hour', 'minute', 'second'].map(key => parts.get(key)).join(':') + 'Z');
    instant += wall - inZone;
  }
  return new Date(instant).toISOString();
}
export function workspaceDay(date: Date, requestedZone: string) {
  let timezone = requestedZone;
  try { zonedDate(date, timezone, false); } catch { timezone = 'America/Los_Angeles'; }
  const parts = zonedDate(date, timezone, false);
  const first = ['year', 'month', 'day'].map(key => parts.get(key)).join('-');
  const last = new Date(Date.parse(first + 'T00:00:00Z') + 86_400_000).toISOString().slice(0, 10);
  return {first, last, start: midnight(first, timezone), end: midnight(last, timezone), timezone};
}

export async function answerConnected(owner: Owner, intent: Intent, question = ''): Promise<{summary: string; notice?: string; sources: ConnectedSource[]}> {
  if (intent === 'meetings') return meetingsNotOnCalendar(owner);
  if (intent === 'today' || intent === 'calendar') {
    const workspace = await readStoredWorkspace(owner.workspace);
    const today = workspaceDay(new Date(), workspace?.profile.automationTimezone || 'America/Los_Angeles');
    const timezone = today.timezone;
    const {first, last, label: when} = intent === 'today' ? {first: today.first, last: today.last, label: 'today'} : calendarDays(question, today.first);
    const start = midnight(first, timezone), end = midnight(last, timezone);
    const days = Math.round((Date.parse(last) - Date.parse(first)) / 86_400_000);
    const result = await calendarRange(owner, start, end, first, last);
    const label = (value: string) => new Date(value).toLocaleString('en-US', {timeZone: timezone, ...(days > 1 ? {weekday: 'short'} : {}), hour: 'numeric', minute: '2-digit'});
    const allDay = (value: string) => days > 1 ? new Date(value.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-US', {timeZone: 'UTC', weekday: 'short'}) + ' · All day' : 'All day';
    const linked = await removeCrmDuplicates(owner, result.events);
    const crm = cleanOfficeItems(workspace?.officeItems).filter(item => item.status === 'open' &&
      (item.allDayDate ? item.allDayDate >= first && item.allDayDate < last : Date.parse(item.dueAt) >= Date.parse(start) && Date.parse(item.dueAt) < Date.parse(end)));
    const sources = [
      ...linked.map(event => ({label: event.title, detail: (event.allDay ? allDay(event.start) : label(event.start)) + ' · ' + event.calendarName + ' · ' + event.account,
        href: calendarLink(event.source, event.allDay ? event.start.slice(0, 10) : first), at: event.start})),
      ...crm.map(item => ({label: item.title, detail: (item.allDayDate ? allDay(item.allDayDate) : label(item.dueAt)) + ' · Pacifica',
        href: '/dashboard?calendar=1&day=' + (item.allDayDate || first) + '&appointment=' + encodeURIComponent(item.id), at: item.allDayDate || item.dueAt})),
    ].sort((a, b) => a.at.localeCompare(b.at)).slice(0, days > 1 ? 30 : 12);
    const range = days > 1 ? first + ' to ' + isoDay(Date.parse(last) - 86_400_000) : first;
    return {summary: sources.length ? 'Here’s your calendar for ' + when + ' (' + range + ', ' + timezone + ').'
      : 'Nothing is on your calendar for ' + when + ' (' + range + ', ' + timezone + ').',
    sources, notice: result.errors.length ? 'Some calendars couldn’t be checked. Events may be missing.' : undefined};
  }
  const prefs = await selectedPreferences(owner);
  const result = await inbox(owner, {view: intent === 'starred' ? 'starred' : 'all', after: Date.now() - (intent === 'carrier' ? 14 : 30) * 86_400_000,
    keyword: intent === 'carrier' ? 'carrier' : undefined}, prefs.selected);
  const pattern = /\b(carrier|insurance|underwriting|rate\s?book|appointment|quote|renewal|policy|binder)\b/i;
  const rows = result.rows.filter(row => !row.sent && (intent === 'starred' ? row.unread : pattern.test(row.sender + ' ' + row.subject + ' ' + row.preview)));
  return {
    summary: rows.length ? intent === 'starred' ? 'I found starred, unread messages in your selected accounts that may need a reply.'
      : 'I found these possible carrier follow-ups in your selected accounts.' : 'I found no matching messages in the accounts and dates checked.',
    notice: result.coverage.some(row => row.status === 'unavailable')
      ? 'Some accounts couldn’t be checked. Messages may be missing.'
      : result.next || result.coverage.some(row => row.status !== 'searched')
        ? 'There may be more messages. Open Email to see older mail.' : undefined,
    sources: rows.slice(0, 8).map(row => ({label: row.subject || '(No subject)',
      detail: new Date(row.at).toLocaleDateString() + ' · ' + row.sender + ' · ' + row.account, href: mailLink(row.source)})),
  };
}

/** Meetings set up over email that Cove's net hasn't matched to a calendar event yet. */
async function meetingsNotOnCalendar(owner: Owner): Promise<{summary: string; notice?: string; sources: ConnectedSource[]}> {
  if (!netStorageReady()) return {summary: 'I can check this once Cove’s net is on: it reads meeting emails and matches them to your calendar.', sources: []};
  const [net, workspace] = await Promise.all([readNet(owner), readStoredWorkspace(owner.workspace).catch(() => null)]);
  const timeZone = workspaceDay(new Date(), workspace?.profile.automationTimezone || 'America/Los_Angeles').timezone;
  const open = net.items.filter(item => item.kind === 'meeting' && item.source === 'email' && item.status === 'open').sort((a, b) => b.at - a.at);
  if (!net.enabled) return {summary: 'Turn on Cove’s net (What Cove watches) and I’ll match meeting emails against your calendar.', sources: []};
  return {
    summary: open.length ? open.length + (open.length === 1 ? ' meeting from email isn’t' : ' meetings from email aren’t') + ' on your calendar yet. Open one to add it.'
      : 'Every meeting I found in your email is on your calendar.',
    notice: net.lastRunAt ? undefined : 'Cove’s net hasn’t finished its first check yet.',
    sources: open.slice(0, 10).map(item => ({label: item.title, detail: [item.meeting?.startAt ? new Date(item.meeting.startAt).toLocaleString('en-US', {timeZone, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}) : '', item.from]
      .filter(Boolean).join(' · ').slice(0, 220), href: item.mailSource ? mailLink(item.mailSource) : '/dashboard?net=' + encodeURIComponent(item.id)})),
  };
}
