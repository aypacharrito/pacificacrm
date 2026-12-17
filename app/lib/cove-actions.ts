/* Cove's calendar and file tools. Cove only proposes: a meeting is created when the owner presses Save, and files are
 * searched on the owner's own PC by the Windows app (nothing about the files is sent anywhere). */

export type CoveSchedule = {title: string; leadId: number | null; startAt: string; durationMinutes: number; meet: boolean};
export type CoveFileSearch = {query: string; terms: string[]};

export const meetingDurations = [15, 30, 45, 60, 90, 120] as const;

export const scheduleInstructions = 'When the user asks to set up, schedule, book or add a meeting, call or appointment for themselves, set schedule to {title, leadId (the CRM ID when the other person is one of the supplied contacts, otherwise null), startAt (ISO 8601 with the workspace time zone offset), durationMinutes (15, 30, 45, 60, 90 or 120; 30 if not said), meet (true when they ask for a Google Meet, video call, Zoom-style or virtual meeting)}. Pacifica shows it for the owner to Save; never say it is booked or that an invite was sent. If the date or time is missing, set schedule to null and ask for it in summary. Otherwise schedule is null. When the user asks to find, look for, locate or open a file or document on their computer or PC (for example a license, certificate, policy, dec page, ID card or form), set fileSearch to {query: a short description, terms: 1 to 6 words likely in the file name or text, adding common variants such as license and licence or certificate and cert}. You cannot see their files: the Windows app searches them on the PC after your reply, so do not claim you found anything. Otherwise fileSearch is null.';

export const scheduleSchema = {
  type: ['object', 'null'], additionalProperties: false, required: ['title', 'leadId', 'startAt', 'durationMinutes', 'meet'],
  properties: {title: {type: 'string'}, leadId: {type: ['number', 'null']}, startAt: {type: 'string'}, durationMinutes: {type: 'integer'}, meet: {type: 'boolean'}},
} as const;
export const fileSearchSchema = {
  type: ['object', 'null'], additionalProperties: false, required: ['query', 'terms'],
  properties: {query: {type: 'string'}, terms: {type: 'array', items: {type: 'string'}}},
} as const;

const scheduleWords = /\b(meet|meeting|schedule|book|appointment|calendar|call|zoom|video|virtual|cita|reuni[oó]n|agenda|llamada)\b/i;
export function cleanSchedule(raw: unknown, validLeadIds: Set<number>, prompt: string, now = Date.now()): CoveSchedule | null {
  if (!raw || typeof raw !== 'object' || !scheduleWords.test(prompt)) return null;
  const value = raw as Record<string, unknown>;
  const startAt = String(value.startAt || '');
  const at = Date.parse(startAt);
  if (!/T\d{2}:\d{2}/.test(startAt) || !/(Z|[+-]\d{2}:\d{2})$/.test(startAt) || !Number.isFinite(at) || at < now - 3_600_000 || at > now + 366 * 86_400_000) return null;
  const minutes = Number(value.durationMinutes);
  const durationMinutes = meetingDurations.reduce((best, option) => Math.abs(option - minutes) < Math.abs(best - minutes) ? option : best, 30 as number);
  const leadId = typeof value.leadId === 'number' && validLeadIds.has(value.leadId) ? value.leadId : null;
  const title = String(value.title || '').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Meeting';
  return {title, leadId, startAt: new Date(at).toISOString(), durationMinutes: Number.isFinite(minutes) ? durationMinutes : 30, meet: value.meet === true};
}

export function cleanFileSearch(raw: unknown): CoveFileSearch | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const terms = (Array.isArray(value.terms) ? value.terms : []).map(term => String(term || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}\s.-]/gu, ' ').replace(/\s+/g, ' ').trim())
    .filter(term => term.length >= 2 && term.length <= 40);
  const unique = [...new Set(terms)].slice(0, 6);
  const query = String(value.query || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  return unique.length ? {query: query || unique.join(' '), terms: unique} : null;
}

/** "What needs me?" and similar questions are answered from the net without asking the AI. */
export function netQuestion(text: string) {
  const value = text.toLowerCase().replace(/[’‘]/g, "'").normalize('NFD').replace(/[̀-ͯ¿?¡!.,]/g, '').replace(/\s+/g, ' ').trim();
  return /^(?:(?:hey )?cove )?(?:what needs (?:me|my attention)(?: today| now)?|what do i need to (?:do|handle|answer)(?: today)?|anything (?:important|urgent|new)(?: today| for me| in my (?:email|emails|inbox|messages|texts))?|whats? (?:important|urgent|new)(?: today| in my (?:email|emails|inbox))?|(?:show|open)(?: me)? (?:my )?(?:net|inbox summary|brief|morning brief|to-?dos?)|(?:give me )?(?:my )?(?:morning )?brief(?:ing)?|what did i miss|que necesita mi atencion(?: hoy)?|que tengo pendiente(?: hoy)?|algo importante(?: hoy)?)$/.test(value) ||
    // "Go through my emails and tell me what I haven't responded to" (how David asks Dot).
    /\b(?:what|which|anything|any|emails?|messages?|who)\b.*\b(?:haven'?t|have not|didn'?t|did not|never|still (?:need to|have to)|owe|waiting on me to)\b.*\b(?:respon(?:d|ded)|repl(?:y|ied)|answer(?:ed)?|(?:get|gotten|got) back)\b/.test(value) ||
    /\b(?:need|needs|waiting (?:for|on)) (?:a |my )?(?:reply|response|answer)\b/.test(value) && /\b(?:emails?|inbox|messages?|who|what|which|anything)\b/.test(value);
}

/** Local datetime value for an <input type="datetime-local"> in the browser's time zone. */
export function localInputValue(iso: string) {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
