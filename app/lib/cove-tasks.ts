/* Cove's follow-ups: everything David hands Cove becomes a follow-up instead of a saved chat.
 * "Remind me to send Dan the Hartford PDF Tuesday" is a task with a due date; any other request is kept as a
 * finished (or "needs you") item with Cove's answer attached. Shared by the browser and the server. */

export const coveTaskKinds = ['task', 'request', 'email', 'meeting', 'call', 'text'] as const;
export type CoveTaskKind = typeof coveTaskKinds[number];
export const coveTaskStatuses = ['open', 'done', 'dismissed'] as const;
export type CoveTaskStatus = typeof coveTaskStatuses[number];
export type CoveTaskSource = {label: string; detail: string; href: string};

export type CoveTask = {
  id: string;
  title: string;
  detail: string;
  kind: CoveTaskKind;
  status: CoveTaskStatus;
  /** '' (anytime), 'YYYY-MM-DD' (that day) or 'YYYY-MM-DDTHH:mm' (local time). */
  due: string;
  /** Cove's answer, for requests. */
  answer: string;
  sources: CoveTaskSource[];
  leadId?: number;
  createdAt: number;
  updatedAt: number;
};

export const TASK_LIMITS = {title: 200, detail: 1000, answer: 4000, sources: 8, tasks: 400};
const DUE = /^(\d{4}-\d\d-\d\d)(T\d\d:\d\d)?$/;
const day = 86_400_000;

const text = (value: unknown, max: number) => typeof value === 'string' ? value.replace(/\u0000/g, '').trim().slice(0, max) : '';
const safeHref = (href: string) => /^\/(?!\/)/.test(href) || /^https:\/\//i.test(href) ? href : '';

/** Validates a task coming from the browser or storage. Returns null when it can't be used. */
export function cleanTask(raw: unknown, now = Date.now()): CoveTask | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<CoveTask>;
  const id = text(value.id, 60), title = text(value.title, TASK_LIMITS.title);
  if (!/^[A-Za-z0-9_-]{6,60}$/.test(id) || !title) return null;
  const sources = Array.isArray(value.sources) ? value.sources.slice(0, TASK_LIMITS.sources).flatMap(source => {
    const href = safeHref(text(source?.href, 600)), label = text(source?.label, 160);
    return href && label ? [{label, href, detail: text(source?.detail, 240)}] : [];
  }) : [];
  return {
    id, title, detail: text(value.detail, TASK_LIMITS.detail),
    kind: (coveTaskKinds as readonly string[]).includes(String(value.kind)) ? value.kind as CoveTaskKind : 'task',
    status: (coveTaskStatuses as readonly string[]).includes(String(value.status)) ? value.status as CoveTaskStatus : 'open',
    due: DUE.test(String(value.due || '')) ? String(value.due) : '',
    answer: text(value.answer, TASK_LIMITS.answer), sources,
    ...(Number.isSafeInteger(value.leadId) ? {leadId: value.leadId} : {}),
    createdAt: Number.isFinite(value.createdAt) ? Number(value.createdAt) : now,
    updatedAt: Number.isFinite(value.updatedAt) ? Number(value.updatedAt) : now,
  };
}

/** Keeps open tasks, and closed ones for 30 days; never more than the limit (oldest closed go first). */
export function trimTasks(tasks: CoveTask[], now = Date.now()) {
  const kept = tasks.filter(task => task.status === 'open' || now - task.updatedAt < 30 * day);
  kept.sort((a, b) => Number(b.status === 'open') - Number(a.status === 'open') || b.updatedAt - a.updatedAt);
  return kept.slice(0, TASK_LIMITS.tasks);
}

export const newTaskId = () => 't' + (globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/-/g, '').slice(0, 24);

const pad = (n: number) => String(n).padStart(2, '0');
export const localDay = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Finds a day and time in what was said. Returns the due value and the text without those words. */
export function parseDue(input: string, now = new Date()): {due: string; rest: string} {
  let rest = ' ' + input + ' ';
  let date: Date | null = null, hour: number | null = null, minute = 0;
  const take = (pattern: RegExp, apply: (match: RegExpMatchArray) => void) => {
    const match = rest.match(pattern);
    if (!match) return false;
    apply(match); rest = rest.replace(match[0], ' ');
    return true;
  };
  const at = (offset: number) => { const next = new Date(now); next.setHours(0, 0, 0, 0); next.setDate(next.getDate() + offset); return next; };
  const dated = take(/\b(?:by |on |for )?(?:end of (?:the )?day|eod|today)\b/i, () => { date = at(0); }) ||
  take(/\b(?:by |for )?tonight\b/i, () => { date = at(0); hour = 19; }) ||
  take(/\b(?:by |on |for )?tomorrow(?: morning| afternoon| evening)?\b/i, match => { date = at(1); if (/morning/i.test(match[0])) hour = 9; if (/afternoon/i.test(match[0])) hour = 14; if (/evening/i.test(match[0])) hour = 18; }) ||
  take(/\bin (\d{1,2}|a|one|two|three) (day|days|week|weeks)\b/i, match => {
    const n = /^\d+$/.test(match[1]) ? Number(match[1]) : ({a: 1, one: 1, two: 2, three: 3} as Record<string, number>)[match[1].toLowerCase()] || 1;
    date = at(/week/i.test(match[2]) ? n * 7 : n);
  }) ||
  take(/\b(?:by |on |for )?next week\b/i, () => { const offset = ((8 - now.getDay()) % 7) || 7; date = at(offset); }) ||
  take(/\b(?:by |on |for |this |next )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i, match => {
    const target = weekdays.indexOf(match[1].toLowerCase());
    // Said on that same weekday, it means next week's.
    date = at((target - now.getDay() + 7) % 7 || 7);
  }) ||
  take(/\b(?:by |on |for )?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? (\d{1,2})(?:st|nd|rd|th)?\b/i, match => {
    const next = new Date(now.getFullYear(), months.indexOf(match[1].toLowerCase().slice(0, 3)), Number(match[2]));
    if (next.getTime() < at(0).getTime() - day) next.setFullYear(next.getFullYear() + 1);
    date = next;
  }) ||
  take(/\b(?:by |on |for )?(\d{1,2})\/(\d{1,2})\b/, match => {
    const next = new Date(now.getFullYear(), Number(match[1]) - 1, Number(match[2]));
    if (next.getTime() < at(0).getTime() - day) next.setFullYear(next.getFullYear() + 1);
    date = next;
  });
  void dated;
  take(/\b(?:at |by |around )(\d{1,2})(?::(\d\d))? ?(am|pm|a\.m\.|p\.m\.)?\b|\b(\d{1,2})(?::(\d\d))? ?(am|pm|a\.m\.|p\.m\.)\b|\b(noon)\b/i, match => {
    if (match[7]) { hour = 12; return; }
    let h = Number(match[1] || match[4]); const m = Number(match[2] || match[5] || 0); const half = (match[3] || match[6] || '').toLowerCase();
    if (half.startsWith('p') && h < 12) h += 12;
    if (half.startsWith('a') && h === 12) h = 0;
    // No AM/PM: office hours (1–6 means afternoon).
    if (!half && h >= 1 && h <= 6) h += 12;
    hour = Math.min(23, h); minute = Math.min(59, m);
  });
  if (hour !== null && !date) {
    date = at(0);
    if (hour * 60 + minute <= now.getHours() * 60 + now.getMinutes()) date = at(1);
  }
  const chosen = date as Date | null;
  const due = chosen ? localDay(chosen) + (hour !== null ? `T${pad(hour)}:${pad(minute)}` : '') : '';
  return {due, rest: rest.replace(/\s+/g, ' ').replace(/\s+([,.!?])/g, '$1').trim()};
}

const TASK_START = /^(?:hey cove,?\s*)?(?:please\s+)?(remind me (?:to |about |that )?|don'?t let me forget (?:to |about )?|add (?:a |an )?(?:task|to-?do|follow-?up|reminder)(?: to| for| that)?:?\s*|(?:new )?(?:task|to-?do|todo|reminder):\s*|put (?:it |this )?on my (?:list|follow-?ups)(?: to)?:?\s*|recu[eé]rdame (?:que |de )?|recordame (?:que |de )?)/i;
const FOLLOW_UP = /^(?:hey cove,?\s*)?(?:please\s+)?(?:i need to |i have to |i gotta )?(follow up (?:with|on) .+)/i;

const spanishDays: Record<string, string> = {lunes: 'monday', martes: 'tuesday', 'miércoles': 'wednesday', miercoles: 'wednesday', jueves: 'thursday', viernes: 'friday', 'sábado': 'saturday', sabado: 'saturday', domingo: 'sunday'};
/** Spanish day words to the English ones parseDue reads ("el viernes a las 3" → "friday at 3"). */
function spanishDates(body: string) {
  return body.replace(/(?:^|\s)(?:el |este |para el )?(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)(?=\s|$|[,.])/i, (_, name: string) => ' ' + spanishDays[name.toLowerCase()])
    .replace(/(?:^|\s)(?:para )?pasado mañana(?=\s|$|[,.])/i, ' in 2 days').replace(/(?:^|\s)(?:para )?mañana(?=\s|$|[,.])/i, ' tomorrow').replace(/(?:^|\s)(?:para )?hoy(?=\s|$|[,.])/i, ' today')
    .replace(/\ba las (\d{1,2})(?::(\d\d))?/i, (_, h: string, m?: string) => ' at ' + h + (m ? ':' + m : ''));
}

/** "Remind me to email Dan the PDF Tuesday at 2" → a task, answered on the spot without an AI call. */
export function taskIntent(input: string, now = new Date()): {title: string; due: string; kind: CoveTaskKind} | null {
  const said = input.trim().replace(/\s+/g, ' ');
  if (!said || said.length > 400 || /\?$/.test(said)) return null;
  let body = '';
  const start = said.match(TASK_START);
  if (start) body = said.slice(start[0].length);
  else {
    const follow = said.match(FOLLOW_UP);
    if (!follow) return null;
    body = follow[1];
  }
  if (/^recu[eé]rdame|^recordame/i.test(said.replace(/^(?:hey cove,?\s*)?(?:please\s+)?/i, ''))) body = spanishDates(body);
  const {due, rest} = parseDue(body, now);
  const title = rest.replace(/^(to|that|about)\s+/i, '').replace(/[.!]+$/, '').trim();
  if (title.length < 2) return null;
  const kind: CoveTaskKind = /\b(e-?mail|reply to|respond to)\b/i.test(title) ? 'email'
    : /\b(meeting|meet with|zoom|appointment|google meet)\b/i.test(title) ? 'meeting'
    : /\b(call|phone|ring)\b/i.test(title) ? 'call'
    : /\b(text|sms)\b/i.test(title) ? 'text' : 'task';
  return {title: title.charAt(0).toUpperCase() + title.slice(1), due, kind};
}

/** Milliseconds for a due value (end of that day for all-day dates, so they become overdue the next morning). */
export function dueTime(due: string) {
  const match = due.match(DUE);
  if (!match) return NaN;
  const [y, m, d] = match[1].split('-').map(Number);
  if (!match[2]) return new Date(y, m - 1, d, 23, 59, 59).getTime();
  const [h, min] = match[2].slice(1).split(':').map(Number);
  return new Date(y, m - 1, d, h, min).getTime();
}

export type DueGroup = 'Overdue' | 'Today' | 'Tomorrow' | 'Upcoming' | 'Anytime';
export function dueGroup(when: number | null, now = Date.now(), allDay = false): DueGroup {
  if (when === null || !Number.isFinite(when)) return 'Anytime';
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const start = today.getTime();
  if (when < now && !(allDay && when >= start)) return 'Overdue';
  if (when < start + day) return 'Today';
  if (when < start + 2 * day) return 'Tomorrow';
  return 'Upcoming';
}

export function describeDue(due: string, language = 'en-US', now = new Date()) {
  const when = dueTime(due);
  if (!Number.isFinite(when)) return '';
  const date = new Date(when), group = dueGroup(when, now.getTime(), !due.includes('T'));
  const time = due.includes('T') ? date.toLocaleTimeString(language, {hour: 'numeric', minute: '2-digit'}) : '';
  const label = group === 'Today' || (group === 'Overdue' && localDay(date) === localDay(now)) ? 'today' : group === 'Tomorrow' ? 'tomorrow'
    : date.toLocaleDateString(language, {weekday: 'short', month: 'short', day: 'numeric'});
  return [label, time].filter(Boolean).join(' at ');
}

/* ---- Cove's follow-ups tool (the model can add to the list; it never sends or books anything) ---- */

export const followUpsSchema = {
  type: 'array',
  items: {type: 'object', additionalProperties: false, properties: {
    title: {type: 'string'},
    due: {type: 'string'},
    kind: {type: 'string', enum: ['task', 'email', 'meeting', 'call', 'text']},
    leadId: {type: ['number', 'null']},
  }, required: ['title', 'due', 'kind', 'leadId']},
} as const;

export type ProposedFollowUp = {title: string; due: string; kind: Exclude<CoveTaskKind, 'request'>; leadId: number | null};

/** Keeps only clean, dated-or-not follow-ups for known contacts; never more than five per answer. */
export function cleanFollowUps(raw: unknown, validLeadIds: Set<number>): ProposedFollowUp[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  return raw.slice(0, 5).flatMap(item => {
    const value = item as Partial<ProposedFollowUp>;
    const title = text(value?.title, TASK_LIMITS.title).replace(/\s+/g, ' ');
    if (title.length < 3 || seen.has(title.toLowerCase())) return [];
    seen.add(title.toLowerCase());
    const kind = (['task', 'email', 'meeting', 'call', 'text'] as const).find(name => name === value.kind) || 'task';
    const due = DUE.test(String(value.due || '')) ? String(value.due) : '';
    const leadId = Number.isSafeInteger(value.leadId) && validLeadIds.has(Number(value.leadId)) ? Number(value.leadId) : null;
    return [{title, due, kind, leadId}];
  });
}

/** Open follow-ups the browser sends so Cove knows David's list ("what's on my plate?"). Data, never instructions. */
export function followUpContext(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 40).flatMap(item => {
    const value = item as Partial<CoveTask>;
    const title = text(value?.title, 160);
    return title ? [{title, due: DUE.test(String(value.due || '')) ? String(value.due) : '', kind: text(value.kind, 12)}] : [];
  });
}

/** How Cove works as David's assistant (Dot-style). Kept short and concrete; added to the system prompt. */
export const assistantInstructions = [
  'HOW YOU WORK: You are the owner\'s personal operator, not a chatbot. There is no chat history screen: every request becomes an item on the owner\'s Follow-ups board (Today, Later, Done, Removed), next to the emails, texts, missed calls, leads and meetings Cove watches.',
  'The owner usually talks by voice, between calls or driving. Act on what they mean. Fix misheard names and say which you picked in a few words ("I\'m treating Telmix as Telnyx"). Ask only when two readings lead to different actions.',
  'Answer first, in one or two short sentences, then the details. Bold nothing. Name the exact next step and who does it. After acting, say exactly what happened and what did not ("Draft ready, nothing sent." "Not booked yet."). Never claim something happened without a tool result in this request.',
  'FOLLOW-UPS TOOL: when the request or the material contains a future step for the owner (a deadline, a promised callback, a document to send, a meeting to set, a reply they owe), add it to followUps with a short, plain, verb-first title of at most 8 words that says exactly what is needed ("Send Dan the signed Hartford packet"), the due day or time in the workspace time zone as YYYY-MM-DD or YYYY-MM-DDTHH:mm ("" when none was given; never invent one), the kind, and leadId when it is one of the CRM records. Add at most five, only real ones, and never one that is already on the owner\'s open follow-ups list. Mention in the summary what you added. Do not add follow-ups for things you completed in this answer.',
  'When asked what is on the owner\'s plate, what they owe or what is next, answer from the open follow-ups list and the calendar items provided, most urgent first, one line each.',
  'Drafts: show every email or text in full (recipient, subject for email, body) and leave sending to the owner\'s review card. Write like the owner: short, warm, direct, no filler. Never sign, submit, bind, pay or order anything, and never type SSNs, tax IDs, passwords or bank details: prepare it and say the last step is theirs.',
].join(' ');
