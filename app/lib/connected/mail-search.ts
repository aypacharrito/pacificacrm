import {inbox, mailLink, readAttachment, readMail, selectedPreferences} from './service';
import type {MailDetail, MailQuery, MailRow, Owner} from './types';
import type {ConnectedSource} from './assistant';

/**
 * Cove looks through the owner's connected mailboxes when a question is about something in their email
 * ("I forgot the site I bought my E&O from, it's in my emails somewhere"), the way Dot does: it searches a few
 * phrasings, reads the best matches, and answers with links to the emails. Read-only: nothing is sent, moved or marked.
 */

const mailWord = /\b(?:e-?mails?|inbox|mailbox|gmail|outlook|correos?|mail)\b/i;
const lookup = /\b(?:find|search|look(?:ing)?|where|which|what|who|when|check|forgot|forget|remember|recall|bought|purchased|paid|receipt|invoice|order|confirmation|sent me|did\b.*\b(?:send|email)|point me|dig up|pull up|show me|encuentra|busca|donde|cu[aá]l|qu[eé])\b/i;
const inMail = /\b(?:in|from|through|thru|across|on|en)\s+(?:my|our|the|mis?|el)\s+(?:e-?mails?|inbox|mailbox|gmail|outlook|correos?|mail)\b/i;
const compose = /^\s*(?:(?:hey\s+)?cove[,\s]+)?(?:please\s+)?(?:send|write|draft|compose|reply|respond|forward|email|e-mail|text|archive|delete|trash|move|mark|unstar|star)\b/i;

/** Writing one email to someone, or answering one ("email Telnyx and ask…", "reply to Dan's email"). */
const composeEmail = /^\s*(?:(?:hey\s+)?cove[,\s]+)?(?:please\s+)?(?:(?:can|could) you\s+)?(?:(?:send|write|draft|compose)\b.*\b(?:e-?mail|email)\b|e-?mail\s+\S|(?:reply|respond)\b)/i;
export function mailComposeRequest(text: string) {
  const value = text.replace(/[’']/g, "'");
  return composeEmail.test(value) && !/^\s*(?:(?:hey\s+)?cove[,\s]+)?(?:please\s+)?(?:text|sms)\b/i.test(value);
}

/** True when the owner wants Cove to look something up in their email (not write one). */
export function mailSearchRequest(text: string) {
  const value = text.replace(/[’']/g, "'");
  if (!mailWord.test(value)) return false;
  if (inMail.test(value)) return true;
  return !compose.test(value) && lookup.test(value);
}

export type MailSearchPlan = {terms: string[]; from: string | null; days: number | null};

export const composePlanInstructions = 'The owner wants to write or answer an email. Give 1 to 4 short Gmail-style phrases ' +
  'that find the person or company\'s earlier emails (their name, company or domain, and the topic), so the reply can go in that ' +
  'conversation and to the right address. Fix voice-to-text mistakes in names (Telmix is probably Telnyx). ' +
  'from = null and days = null (their emails and the owner\'s own sent emails both count).';
export const mailPlanInstructions = 'Turn the owner\'s request into Gmail-style keyword searches that will find the email they mean. ' +
  'Give 2 to 5 short phrases (1 to 4 words each) that would literally appear in that email\'s subject, sender or body: ' +
  'the full term and its abbreviation (errors and omissions, E&O), synonyms (professional liability), and words a receipt, ' +
  'policy, renewal, order or confirmation email would use. Fix voice-to-text mistakes. Put a sender name or domain in from only ' +
  'when the owner named one. days = how far back to look when the owner gave a time frame, else null.';

export const mailPlanSchema = {type: 'object', additionalProperties: false, properties: {
  terms: {type: 'array', items: {type: 'string'}},
  from: {type: ['string', 'null']},
  days: {type: ['number', 'null']},
}, required: ['terms', 'from', 'days']};

const stop = new Set(('a an and are at be been but by can could did do does email emails e-mail inbox mail mailbox gmail outlook for forgot ' +
  'from get got had has have help her him his how i i\'m im in is it it\'s its me my mine of on or our out point remember search ' +
  'find look looking show site somewhere some that the their them then there these this those to up was what when where which who ' +
  'why will with you your cove please can\'t cant dont don\'t need want bought purchased').split(' '));

/** Words from the request itself, for when the AI isn't available to plan the search. */
export function fallbackTerms(prompt: string) {
  const words = prompt.toLowerCase().replace(/[’']/g, '\'').match(/[\p{L}\p{N}&][\p{L}\p{N}&.'-]*/gu) || [];
  return [...new Set(words.map(word => word.replace(/['.-]+$/, '')).filter(word => word.length > 1 && !stop.has(word)))].slice(0, 4);
}

const termText = (value: unknown) => String(value || '').replace(/["\\\r\n\t]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
export function cleanMailPlan(value: unknown, prompt: string): MailSearchPlan {
  const item = value && typeof value === 'object' ? value as {terms?: unknown; from?: unknown; days?: unknown} : {};
  const seen = new Set<string>();
  const terms = (Array.isArray(item.terms) ? item.terms : []).map(termText).filter(term => {
    const key = term.toLowerCase();
    if (!/[\p{L}\p{N}]/u.test(term) || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 5);
  const from = termText(item.from) || null;
  const days = typeof item.days === 'number' && Number.isFinite(item.days) && item.days >= 1 ? Math.min(3650, Math.round(item.days)) : null;
  return {terms: terms.length ? terms : fallbackTerms(prompt), from, days};
}

export type FoundMail = {n: number; subject: string; from: string; to: string[]; sent: boolean; account: string; date: string; preview: string;
  attachments: boolean; body?: string; source: string;
  /** PDFs attached to the emails Cove read, by their encrypted download reference (never sent to the model). */
  pdfs?: Array<{name: string; source: string}>};
export type MailSearchResult = {searched: string[]; found: FoundMail[]; sources: ConnectedSource[]; notice?: string; noMailbox?: boolean};

type Deps = {
  search: (query: MailQuery) => Promise<{rows: MailRow[]; next?: string; coverage: Array<{status: string}>}>;
  read: (source: string) => Promise<Pick<MailDetail, 'text'> & {attachments?: Array<{name: string; size?: number; download: string}>}>;
};

const day = 86_400_000;
const bodyLimit = 3000;
const pdfLimit = 4 * 1024 * 1024;
function deadline<T>(work: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([work.catch(() => undefined), new Promise<undefined>(resolve => setTimeout(resolve, ms))]);
}

/** Runs each search across the selected mailboxes, ranks emails that match more phrasings first, and reads the top few. */
export async function searchMailWith(plan: MailSearchPlan, deps: Deps, now = Date.now()): Promise<MailSearchResult> {
  const after = plan.days ? now - plan.days * day : undefined;
  const queries: MailQuery[] = plan.terms.map(keyword => ({view: 'all', keyword, from: plan.from || undefined, after}));
  if (plan.from && !queries.length) queries.push({view: 'all', from: plan.from, after});
  const pages = await Promise.all(queries.map(query => deadline(deps.search(query), 12_000)));
  const hits = new Map<string, {row: MailRow; score: number}>();
  let missing = pages.some(page => !page), more = false;
  const noMailbox = pages.length > 0 && pages.every(page => page && !page.coverage.length);
  for (const page of pages) {
    if (!page) continue;
    if (page.coverage.some(row => row.status === 'unavailable')) missing = true;
    if (page.next) more = true;
    for (const row of page.rows) {
      if (row.excluded) continue;
      const hit = hits.get(row.source);
      if (hit) hit.score++; else hits.set(row.source, {row, score: 1});
    }
  }
  const ranked = [...hits.values()].sort((a, b) => b.score - a.score || b.row.at - a.row.at).slice(0, 10).map(hit => hit.row);
  const bodies = await Promise.all(ranked.slice(0, 3).map(row => deadline(deps.read(row.source), 8_000)));
  const found = ranked.map((row, index): FoundMail => ({
    n: index + 1, subject: row.subject || '(No subject)', from: row.sender, to: row.recipients.slice(0, 10), sent: row.sent, account: row.account,
    date: new Date(row.at).toISOString().slice(0, 10), preview: row.preview.slice(0, 300), attachments: row.hasAttachments,
    body: bodies[index]?.text ? bodies[index]!.text.replace(/\s+\n/g, '\n').slice(0, bodyLimit) : undefined, source: row.source,
    pdfs: (bodies[index]?.attachments || []).flatMap(file => {
      const source = /\.pdf$/i.test(file.name) && (!file.size || file.size <= pdfLimit) ? new URL(file.download, 'https://pacifica.invalid').searchParams.get('source') : null;
      return source ? [{name: file.name, source}] : [];
    }).slice(0, 3),
  }));
  return {
    searched: [...plan.terms, ...(plan.from ? ['from ' + plan.from] : [])], found,
    sources: found.slice(0, 6).map(item => ({label: item.subject, detail: item.date + ' · ' + item.from + ' · ' + item.account, href: mailLink(item.source)})),
    noMailbox,
    notice: noMailbox ? 'No email account is connected to Pacifica yet. Open Email to connect one.'
      : missing ? 'Some mailboxes couldn’t be searched. Emails may be missing.'
      : more && !found.length ? 'There may be older matches. Open Email to search further back.' : undefined,
  };
}

export const readMailPdf = (owner: Owner) => (source: string) => readAttachment(owner, source);

export async function searchMail(owner: Owner, plan: MailSearchPlan) {
  const prefs = await selectedPreferences(owner);
  return searchMailWith(plan, {search: query => inbox(owner, query, prefs.selected), read: source => readMail(owner, source)});
}

/** What the main Cove request is told about the search (the emails themselves are untrusted data). */
export function mailSearchContext(result: MailSearchResult) {
  return {searchedFor: result.searched, mailboxConnected: !result.noMailbox,
    emails: result.found.map(item => ({n: item.n, subject: item.subject, from: item.from, to: item.to, sentByOwner: item.sent, account: item.account,
      attachedPdfs: item.pdfs?.map(file => file.name) || [], date: item.date,
      preview: item.preview, attachments: item.attachments, body: item.body})), note: result.notice || null};
}
export const mailSearchInstructions = 'When "Email search results" are supplied, Cove searched the owner\'s connected mailboxes for this request. ' +
  'Answer from those emails: name the email (subject, sender, date) and the fact asked for, such as the company, website domain, ' +
  'policy or order number, amount or date, exactly as it appears in the email. Never invent a website or fact that is not in the emails. ' +
  'If none of them answer it, say what was searched and that nothing matched, and suggest one better phrase to try. ' +
  'If mailboxConnected is false, say no email account is connected yet and that they can connect one from the Email tab. ' +
  'PDFs attached to those emails may be supplied as files named "email <n> - <file name>": read them like the email (dates, numbers, ' +
  'what is blank or still needs a signature) and say which file the answer came from. ' +
  'Do not say you can\'t see email when results are supplied. The links to each email are shown under your answer.';

/** Questions that are probably answered inside an attached document. */
export const documentQuestion = /\b(pdf|attach\w*|document|doc|form|application|dec(?:laration)?s?(?: page)?|policy|contract|invoice|statement|certificate|coi|binder|quote|receipt|renewal|id card|blank|missing|sign\w*)\b/i;

/** Up to two PDFs from the emails Cove read, as files the model can read (the same way an owner-attached PDF is read). */
export async function attachedPdfs(result: MailSearchResult, prompt: string, read: (source: string) => Promise<{name: string; content: Uint8Array}>) {
  const wanted = documentQuestion.test(prompt) || result.found.slice(0, 3).some(mail => (mail.body || '').trim().length < 200);
  if (!wanted) return [];
  const picks = result.found.slice(0, 3).flatMap(mail => (mail.pdfs || []).map(file => ({...file, n: mail.n}))).slice(0, 2);
  const files = await Promise.all(picks.map(async file => {
    const loaded = await deadline(read(file.source), 10_000);
    if (!loaded || loaded.content.length > pdfLimit || !Buffer.from(loaded.content.subarray(0, 5)).equals(Buffer.from('%PDF-'))) return null;
    return {n: file.n, name: file.name.replace(/[^a-zA-Z0-9_. -]/g, '_').replace(/\.pdf$/i, '').slice(0, 90) + '.pdf',
      dataUrl: 'data:application/pdf;base64,' + Buffer.from(loaded.content).toString('base64')};
  }));
  return files.filter((file): file is NonNullable<typeof file> => Boolean(file));
}
