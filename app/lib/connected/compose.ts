import {canSendFrom, sendFromGrant} from './gmail-send';
import {freshCredentials, providerJson} from './oauth';
import {claimSend, decodeSource, listGrants, releaseSend, requireGrant} from './store';
import {ConnectedError, type Grant, type Owner} from './types';

/**
 * Cove's personal email: one message the owner reviewed and pressed Send on, to anyone, from their own connected Gmail,
 * as a reply in the original conversation when it answers an email. Nothing is sent without that press (see the
 * /api/connected/send route, which requires confirm: true and a one-time key).
 */

const address = /^[^\s@<>(),;:"\[\]\\]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
export function emailAddresses(value: unknown): string[] {
  const list = Array.isArray(value) ? value : String(value || '').split(/[,;\s]+/);
  const out: string[] = [];
  for (const item of list) {
    const text = String(item || '').trim();
    if (!text) continue;
    const match = /<([^<>]+)>\s*$/.exec(text);
    const email = (match ? match[1] : text).trim().toLowerCase();
    if (!address.test(email) || email.length > 254) throw new ConnectedError(400, '“' + text.slice(0, 80) + '” isn’t a valid email address.');
    if (!out.includes(email)) out.push(email);
  }
  return out;
}

/** The address a reply to this sender goes to: the Reply-To if there is one, else From. */
export function replyAddress(from: string, replyTo?: string) {
  for (const value of [replyTo, from]) {
    if (!value) continue;
    try { const [first] = emailAddresses([value.split(',')[0]]); if (first) return first; } catch { /* try the next header */ }
  }
  return '';
}

type Original = {grant: Grant; id: string; threadId?: string; messageId?: string; references?: string; subject: string; from: string; replyTo?: string};
const gmail = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/';

/** The email being answered: its account (which must be able to send) and the headers that keep the reply in its thread. */
export async function originalMail(owner: Owner, source: string): Promise<Original> {
  const [grantId, id] = decodeSource(owner, 'mail', source, 2);
  const grant = await requireGrant(owner, grantId);
  if (grant.provider !== 'google') throw new ConnectedError(409, 'Cove can reply from Gmail accounts. Reply to this one from ' + grant.email + '.');
  if (!canSendFrom(grant)) throw new ConnectedError(409, 'Reconnect ' + grant.email + ' with “Allow explicit mailbox actions” to reply from Pacifica.');
  const credentials = await freshCredentials(grant);
  if (!credentials.access) throw new ConnectedError(401, 'Reconnect ' + grant.email + ' to reply from Pacifica.');
  const raw = await providerJson<{threadId?: string; payload?: {headers?: Array<{name: string; value: string}>}}>(
    gmail + encodeURIComponent(id) + '?format=metadata&metadataHeaders=Message-ID&metadataHeaders=References&metadataHeaders=Subject' +
    '&metadataHeaders=From&metadataHeaders=Reply-To', credentials.access);
  const header = (name: string) => raw.payload?.headers?.find(item => item.name.toLowerCase() === name.toLowerCase())?.value;
  return {grant, id, threadId: raw.threadId, messageId: header('Message-ID'), references: header('References'),
    subject: header('Subject') || '', from: header('From') || '', replyTo: header('Reply-To')};
}

export const replySubject = (subject: string) => /^\s*re\s*:/i.test(subject) ? subject.trim() : ('Re: ' + subject.trim()).trim();

export type PersonalMail = {to: string[]; cc: string[]; subject: string; text: string; reply?: string; account?: string; key: string};
export function cleanPersonalMail(body: Record<string, unknown>): PersonalMail {
  const to = emailAddresses(body.to), cc = emailAddresses(body.cc);
  if (!to.length) throw new ConnectedError(400, 'Add who the email goes to.');
  if (to.length + cc.length > 10) throw new ConnectedError(400, 'Send to at most 10 people at once.');
  const subject = String(body.subject || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 300);
  const text = String(body.text || '').replace(/\r\n/g, '\n').trim();
  if (!text) throw new ConnectedError(400, 'Write the email before sending.');
  if (text.length > 20_000) throw new ConnectedError(400, 'Keep the email under 20,000 characters.');
  const key = String(body.key || '');
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(key)) throw new ConnectedError(400, 'Refresh and press Send again.');
  const reply = typeof body.reply === 'string' && body.reply ? body.reply.slice(0, 11_000) : undefined;
  const account = typeof body.account === 'string' && /^[A-Za-z0-9_-]{20,80}$/.test(body.account) ? body.account : undefined;
  return {to, cc, subject, text, reply, account, key};
}

/** The owner's own Gmail accounts that can send, for the From choice on Cove's draft card. */
export async function senders(owner: Owner) {
  return (await listGrants(owner)).filter(canSendFrom).map(grant => ({id: grant.id, email: grant.email}));
}

export async function sendPersonalMail(owner: Owner, mail: PersonalMail) {
  let grant: Grant, thread: Partial<Pick<Original, 'threadId' | 'messageId' | 'references'>> = {};
  if (mail.reply) {
    const original = await originalMail(owner, mail.reply);
    grant = original.grant;
    thread = original;
  } else {
    const options = (await listGrants(owner)).filter(canSendFrom);
    const chosen = mail.account ? options.find(item => item.id === mail.account) : options[0];
    if (!chosen) throw new ConnectedError(409, 'Connect Gmail with “Allow explicit mailbox actions” in Email to send from Pacifica.');
    grant = chosen;
  }
  if (!await claimSend(owner, mail.key)) throw new ConnectedError(409, 'This email was already sent.');
  try {
    const result = await sendFromGrant(grant, {to: mail.to.join(', '), cc: mail.cc.join(', ') || undefined, subject: mail.subject, text: mail.text,
      threadId: thread.threadId, inReplyTo: thread.messageId, references: thread.references});
    return {id: result.id, from: result.from, to: mail.to, cc: mail.cc, reply: Boolean(mail.reply)};
  } catch (error) {
    // Gmail refused it, so nothing went out: the same press may be tried again.
    await releaseSend(owner, mail.key).catch(() => undefined);
    throw error;
  }
}
