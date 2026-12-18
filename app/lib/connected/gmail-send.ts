import {randomUUID} from 'node:crypto';
import {freshCredentials, providerJson} from './oauth';
import {listGrants} from './store';
import {ConnectedError, type Grant, type Owner} from './types';

// Pacifica's own email (follow-ups, owner sends, warming) goes out through the
// workspace owner's connected Google account. Sending uses the Gmail Modify
// grant that "Allow explicit mailbox actions" requests; no other provider.

export type GmailAttachment = {filename: string; contentType: string; content: Uint8Array};
export type GmailOutgoing = {
  to: string; subject: string; text: string; html?: string; fromName?: string; replyTo?: string;
  attachments?: GmailAttachment[];
  /** A reply in an existing conversation: the Message-ID it answers, the References chain and Gmail's thread id. */
  cc?: string; inReplyTo?: string; references?: string; threadId?: string;
};

const send = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
const ownerOf = (workspaceId: string): Owner => ({workspace: workspaceId, member: workspaceId});
const canSend = (grant: Grant) => grant.provider === 'google' && grant.state !== 'reconnect' &&
  grant.enabled.mail && grant.granted.mail && grant.enabled.mailWrite && grant.granted.mailWrite;

/** The workspace owner's first connected Google account that may send mail, if any. */
export async function gmailSender(workspaceId: string) {
  const grants = await listGrants(ownerOf(workspaceId)).catch(() => [] as Grant[]);
  return grants.find(canSend) || null;
}

const clean = (value: string) => value.replace(/[\r\n]+/g, ' ').trim();
const ascii = (value: string) => /^[\x20-\x7e]*$/.test(value);
// RFC 2047 encoded-word for non-ASCII header text (names, subjects).
const header = (value: string) => ascii(value) ? value : '=?UTF-8?B?' + Buffer.from(value, 'utf8').toString('base64') + '?=';
const quoted = (name: string) => ascii(name) ? '"' + name.replace(/["\\]/g, '') + '"' : header(name);
const wrap = (base64: string) => base64.replace(/.{1,76}/g, line => line + '\r\n');

export function gmailRaw(from: string, input: GmailOutgoing, boundary = 'pacifica-' + randomUUID()) {
  const name = clean(input.fromName || '').slice(0, 80);
  const headers = [
    'From: ' + (name ? quoted(name) + ' <' + from + '>' : from),
    'To: ' + clean(input.to),
    ...(input.cc ? ['Cc: ' + clean(input.cc)] : []),
    ...(input.inReplyTo ? ['In-Reply-To: ' + clean(input.inReplyTo)] : []),
    ...(input.inReplyTo || input.references ? ['References: ' + clean([input.references, input.inReplyTo].filter(Boolean).join(' ')).slice(0, 4000)] : []),
    ...(input.replyTo ? ['Reply-To: ' + clean(input.replyTo)] : []),
    'Subject: ' + header(clean(input.subject)),
    'MIME-Version: 1.0',
  ];
  const textPart = 'Content-Type: text/plain; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n' +
    wrap(Buffer.from(input.text, 'utf8').toString('base64'));
  const htmlPart = input.html ? 'Content-Type: text/html; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n' +
    wrap(Buffer.from(input.html, 'utf8').toString('base64')) : '';
  const alternative = htmlPart
    ? 'Content-Type: multipart/alternative; boundary="' + boundary + '-alt"\r\n\r\n--' + boundary + '-alt\r\n' + textPart +
      '--' + boundary + '-alt\r\n' + htmlPart + '--' + boundary + '-alt--\r\n'
    : textPart;
  const files = input.attachments || [];
  const body = files.length
    ? 'Content-Type: multipart/mixed; boundary="' + boundary + '"\r\n\r\n--' + boundary + '\r\n' + alternative +
      files.map(file => '--' + boundary + '\r\nContent-Type: ' + clean(file.contentType || 'application/octet-stream') +
        '; name="' + clean(file.filename).replace(/"/g, '') + '"\r\nContent-Disposition: attachment; filename="' +
        clean(file.filename).replace(/"/g, '') + '"\r\nContent-Transfer-Encoding: base64\r\n\r\n' +
        wrap(Buffer.from(file.content).toString('base64'))).join('') + '--' + boundary + '--\r\n'
    : alternative;
  return Buffer.from(headers.join('\r\n') + '\r\n' + body, 'utf8').toString('base64url');
}

/** Sends one message from the workspace owner's connected Gmail. Returns the Gmail message id. */
export async function sendWithGmail(workspaceId: string, input: GmailOutgoing) {
  const grant = await gmailSender(workspaceId);
  if (!grant) throw new ConnectedError(409, 'Connect Google with "Allow explicit mailbox actions" in Settings → Plugins to send email.');
  return sendFromGrant(grant, input);
}

export const canSendFrom = canSend;

/** Sends one message from this connected Google account (in its thread when `threadId` is given). */
export async function sendFromGrant(grant: Grant, input: GmailOutgoing) {
  const credentials = await freshCredentials(grant);
  if (!credentials.access) throw new ConnectedError(401, 'Reconnect Google in Settings → Plugins to send email.');
  const result = await providerJson<{id?: string; threadId?: string}>(send, credentials.access, {
    method: 'POST', body: JSON.stringify({raw: gmailRaw(grant.email, input), ...(input.threadId ? {threadId: input.threadId} : {})}),
  });
  if (!result.id) throw new ConnectedError(502, 'Gmail did not confirm the message.');
  return {id: result.id, threadId: result.threadId, from: grant.email};
}
