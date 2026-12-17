import assert from 'node:assert/strict';
import test from 'node:test';
import {cleanMailPlan, fallbackTerms, mailSearchContext, mailSearchRequest, searchMailWith} from '../app/lib/connected/mail-search';
import type {MailQuery, MailRow} from '../app/lib/connected/types';

test('Cove searches email when the owner asks about something in it, not when they ask it to write one', () => {
  for (const ask of [
    'point me to where I can get mycurent e and o I forgot the site I bought it from its in my emails somwhere',
    'find the email from Mercury about the Ruiz renewal',
    'What did Telnyx say in their last email?',
    'when does my E&O renew? check my inbox',
    'busca en mis correos el recibo de la licencia',
    'Did Hartford send me the appointment paperwork by email?',
  ]) assert.equal(mailSearchRequest(ask), true, ask);
  for (const ask of [
    'Send an email to Telmix with our account verification ID',
    'email Dan and tell him Tuesday at 1:30 works',
    'draft an email to all my follow-ups',
    'archive the starred emails',
    'who should I call first?',
    'What is on my calendar today?',
  ]) assert.equal(mailSearchRequest(ask), false, ask);
});

test('the search plan keeps short distinct phrases and falls back to the request\'s own words', () => {
  const plan = cleanMailPlan({terms: ['errors and omissions', 'E&O', 'e&o', '"professional liability"', '', '!!'], from: null, days: 400.4}, 'x');
  assert.deepEqual(plan.terms, ['errors and omissions', 'E&O', 'professional liability']);
  assert.equal(plan.days, 400);
  assert.deepEqual(cleanMailPlan(null, 'where is the Telnyx invoice in my email').terms, ['telnyx', 'invoice']);
  assert.deepEqual(fallbackTerms('I forgot the site I bought my E&O from'), ['e&o']);
});

const row = (id: string, at: number, subject: string, extra: Partial<MailRow> = {}): MailRow => ({
  id, thread: id, sender: 'NAPIA <policies@napia.example>', recipients: [], subject, at, preview: subject + ' preview', unread: false,
  starred: false, folders: [], inbox: true, sent: false, hasAttachments: true, connection: 'g', source: 'src-' + id,
  account: 'owner@example.test', provider: 'google', ...extra,
});

test('emails that match more phrasings come first, the top three are read, and links point at each email', async () => {
  const queries: MailQuery[] = [];
  const reads: string[] = [];
  const result = await searchMailWith({terms: ['errors and omissions', 'E&O', 'professional liability'], from: null, days: 365}, {
    search: async query => {
      queries.push(query);
      if (query.keyword === 'errors and omissions') return {rows: [row('policy', 100, 'Your E&O policy'), row('ad', 300, 'E&O webinar')], coverage: [{status: 'searched'}]};
      if (query.keyword === 'E&O') return {rows: [row('policy', 100, 'Your E&O policy'), row('junk', 400, 'spam', {excluded: 'junk'})], coverage: [{status: 'searched'}]};
      return {rows: [row('renewal', 200, 'Professional liability renewal')], coverage: [{status: 'searched'}]};
    },
    read: async source => { reads.push(source); return {text: 'Thanks for buying at https://napia.example/eo-renew  \n'}; },
  }, 1_000 * 86_400_000);
  assert.equal(queries.length, 3);
  assert.ok(queries.every(query => query.view === 'all' && query.after === 635 * 86_400_000));
  assert.deepEqual(result.found.map(item => item.subject), ['Your E&O policy', 'E&O webinar', 'Professional liability renewal']);
  assert.deepEqual(reads, ['src-policy', 'src-ad', 'src-renewal']);
  assert.match(result.found[0].body!, /napia\.example/);
  assert.equal(result.sources[0].href, '/dashboard?connectedMail=src-policy');
  assert.equal(result.notice, undefined);
  const context = mailSearchContext(result);
  assert.equal(context.mailboxConnected, true);
  assert.ok(!JSON.stringify(context).includes('src-'), 'internal email ids are not sent to the model');
});

test('no connected mailbox, an unavailable account or a slow provider is said plainly', async () => {
  const none = await searchMailWith({terms: ['invoice'], from: null, days: null}, {search: async () => ({rows: [], coverage: []}), read: async () => ({text: ''})});
  assert.equal(none.noMailbox, true);
  assert.match(none.notice!, /No email account is connected/);
  assert.equal(mailSearchContext(none).mailboxConnected, false);
  const down = await searchMailWith({terms: ['invoice'], from: null, days: null}, {
    search: async () => ({rows: [], coverage: [{status: 'unavailable'}]}), read: async () => ({text: ''})});
  assert.match(down.notice!, /couldn’t be searched/);
  const failing = await searchMailWith({terms: ['invoice'], from: null, days: null}, {
    search: async () => { throw new Error('boom'); }, read: async () => ({text: ''})});
  assert.match(failing.notice!, /couldn’t be searched/);
});

test('"what haven\'t I answered" goes to Cove\'s net, and "what\'s my day look like" reads the calendar', async () => {
  const {netQuestion} = await import('../app/lib/cove-actions');
  const {connectedIntent} = await import('../app/lib/connected/assistant');
  for (const ask of ['Go through my emails and tell me what I haven’t responded to.', 'which emails still need a reply?',
    'who haven\'t I gotten back to', 'anything I didn\'t answer yet?']) {
    assert.equal(netQuestion(ask), true, ask);
    assert.equal(mailSearchRequest(ask) && !netQuestion(ask), false, ask);
  }
  assert.equal(netQuestion('reply to Dan about Tuesday'), false);
  for (const ask of ['What’s my day look like?', 'how does my day look', 'What meetings do I have today?']) assert.equal(connectedIntent(ask), 'today', ask);
  assert.equal(connectedIntent('Schedule a meeting today with Dan'), undefined);
});
