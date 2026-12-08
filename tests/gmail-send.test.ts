import assert from 'node:assert/strict';
import test from 'node:test';
import {gmailRaw} from '../app/lib/connected/gmail-send';

const decode = (raw: string) => Buffer.from(raw, 'base64url').toString('utf8');

test('builds a plain and HTML Gmail message with encoded headers', () => {
  const mime = decode(gmailRaw('agent@example.com', {
    to: 'client@example.com', subject: 'Cotización de seguro', text: 'Hola\nGracias', html: '<p>Hola</p>',
    fromName: 'Pacifica "Legal"', replyTo: 'office@example.com',
  }, 'b1'));
  assert.match(mime, /^From: "Pacifica Legal" <agent@example.com>\r\n/);
  assert.match(mime, /\r\nTo: client@example.com\r\n/);
  assert.match(mime, /\r\nReply-To: office@example.com\r\n/);
  assert.match(mime, /\r\nSubject: =\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=\r\n/);
  assert.match(mime, /multipart\/alternative; boundary="b1-alt"/);
  assert.ok(mime.includes(Buffer.from('Hola\nGracias').toString('base64')));
  assert.ok(mime.trimEnd().endsWith('--b1-alt--'));
});

test('strips header injection and adds attachments', () => {
  const mime = decode(gmailRaw('agent@example.com', {
    to: 'client@example.com\r\nBcc: other@example.com', subject: 'Hi\r\nBcc: x@example.com', text: 'Body',
    attachments: [{filename: 'quote.pdf', contentType: 'application/pdf', content: new Uint8Array([1, 2, 3])}],
  }, 'b2'));
  assert.doesNotMatch(mime, /\r\nBcc:/);
  assert.match(mime, /multipart\/mixed; boundary="b2"/);
  assert.match(mime, /Content-Disposition: attachment; filename="quote.pdf"/);
  assert.ok(mime.includes(Buffer.from([1, 2, 3]).toString('base64')));
  assert.ok(mime.trimEnd().endsWith('--b2--'));
});
