import {replyAddress, replySubject} from './compose';
import type {FoundMail} from './mail-search';

/**
 * Cove's one-to-one email draft (the Dot-style "show it, then send as written or edit"). The model proposes it; this file
 * decides which addresses it may use. An address must come from the owner (typed in this conversation), a CRM contact,
 * or the headers of an email Cove found in their mailbox. Addresses that only appear inside an email's body are dropped,
 * so a message can't steer Cove into writing to someone new. Nothing is sent until the owner presses Send on the card.
 */

export const emailDraftSchema = {type: ['object', 'null'], additionalProperties: false, properties: {
  to: {type: 'array', items: {type: 'string'}},
  cc: {type: 'array', items: {type: 'string'}},
  subject: {type: 'string'},
  body: {type: 'string'},
  replyToEmail: {type: ['number', 'null']},
}, required: ['to', 'cc', 'subject', 'body', 'replyToEmail']};

export const emailDraftInstructions = 'EMAIL DRAFT TOOL: for a one-to-one email the owner asks for (to a person or company, a CRM contact ' +
  'or not, or a reply to an email), fill emailDraft and leave draft, subject, channel and recipientIds for group outreach to CRM contacts ' +
  'and texts. to and cc are email addresses only: ones the owner typed, a CRM contact\'s email, or the From/To of a supplied email. ' +
  'When answering one of the supplied emails, set replyToEmail to its n and address it to that sender (or whoever the owner names). ' +
  'When no address is known, leave to empty and say in summary who you couldn\'t find an address for. Write the full body in the ' +
  'owner\'s voice: short, warm, direct, a greeting, and the owner\'s name to sign. Use only facts the owner gave or that are in the ' +
  'emails. In summary, show To, Subject and say "Send as written, or tell me what to change." Never say it was sent. ' +
  'Otherwise emailDraft is null.';

const emailPattern = /[A-Za-z0-9._%+-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+/g;
export const addressesIn = (text: string) => (text.match(emailPattern) || []).map(value => value.toLowerCase());

export type CoveEmailDraft = {to: string[]; cc: string[]; subject: string; body: string; reply: string | null; replyLabel: string | null; dropped: string[]};

export function cleanEmailDraft(value: unknown, context: {typed: string; contacts: string[]; found: FoundMail[]}): CoveEmailDraft | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as {to?: unknown; cc?: unknown; subject?: unknown; body?: unknown; replyToEmail?: unknown};
  const body = String(item.body || '').replace(/\r\n/g, '\n').trim().slice(0, 20_000);
  if (!body) return null;
  const original = typeof item.replyToEmail === 'number' ? context.found.find(mail => mail.n === item.replyToEmail) : undefined;
  const allowed = new Set([
    ...addressesIn(context.typed), ...context.contacts.map(email => email.trim().toLowerCase()).filter(Boolean),
    ...context.found.flatMap(mail => addressesIn([mail.from, ...mail.to].join(' '))),
  ]);
  const dropped: string[] = [];
  const pick = (list: unknown) => {
    const out: string[] = [];
    for (const entry of Array.isArray(list) ? list : []) {
      for (const email of addressesIn(String(entry || ''))) {
        if (!allowed.has(email)) { if (!dropped.includes(email)) dropped.push(email); continue; }
        if (!out.includes(email)) out.push(email);
      }
    }
    return out;
  };
  const to = pick(item.to), cc = pick(item.cc).filter(email => !to.includes(email));
  if (original && !to.length) { const sender = replyAddress(original.from); if (sender) to.push(sender); }
  const subject = String(item.subject || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 300);
  return {
    to: to.slice(0, 10), cc: cc.slice(0, Math.max(0, 10 - to.length)), body, dropped,
    // A reply keeps the conversation's subject so it stays in the same thread for everyone.
    subject: original ? replySubject(original.subject) : subject,
    reply: original?.source || null,
    replyLabel: original ? original.subject + ' · ' + original.from + ' · ' + original.date : null,
  };
}
