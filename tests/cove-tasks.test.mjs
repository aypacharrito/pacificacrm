import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanTask, describeDue, dueGroup, dueTime, parseDue, taskIntent, trimTasks} from '../app/lib/cove-tasks.ts';
import {followupsFrom} from '../app/components/CoveFollowups.tsx';

// Monday, Dec 7 2026, 9:10 PM local time.
const now = new Date(2026, 11, 7, 21, 10);
const day = 86_400_000;

test('what David hands Cove becomes a task with the day and time he said', () => {
  assert.deepEqual(taskIntent('Remind me to send Dan the Hartford PDF Tuesday at 2', now), {title: 'Send Dan the Hartford PDF', due: '2026-12-08T14:00', kind: 'task'});
  assert.deepEqual(taskIntent('remind me to call Ana tomorrow morning', now), {title: 'Call Ana', due: '2026-12-08T09:00', kind: 'call'});
  assert.deepEqual(taskIntent('Follow up with Telnyx about the 1-800 number next week', now), {title: 'Follow up with Telnyx about the 1-800 number', due: '2026-12-14', kind: 'task'});
  assert.deepEqual(taskIntent('add a task: renew my E&O by Dec 20', now), {title: 'Renew my E&O', due: '2026-12-20', kind: 'task'});
  assert.deepEqual(taskIntent('todo: email Mercury underwriting', now), {title: 'Email Mercury underwriting', due: '', kind: 'email'});
  assert.deepEqual(taskIntent('remind me to pay the Telnyx bill on 12/15', now), {title: 'Pay the Telnyx bill', due: '2026-12-15', kind: 'task'});
  assert.deepEqual(taskIntent('recuérdame llamar a Ana el viernes a las 3', now), {title: 'Llamar a Ana', due: '2026-12-11T15:00', kind: 'task'});
  assert.deepEqual(taskIntent('Monday: remind me to set up the Zoom with Hartford monday', now)?.kind ?? null, null, 'not a task request at the start');
});

test('questions and ordinary requests still go to Cove, not the task list', () => {
  for (const said of ['What needs me today?', 'Plan my calls', 'Draft a text to Ana', 'Should I remind me to call Ana?', 'remind me']) assert.equal(taskIntent(said, now), null, said);
});

test('times without AM/PM read as office hours, and a passed time today means tomorrow', () => {
  assert.equal(parseDue('call Ana at 3', now).due, '2026-12-08T15:00');
  assert.equal(parseDue('call Ana at 9', now).due, '2026-12-08T09:00');
  assert.equal(parseDue('call Ana Monday', now).due, '2026-12-14', 'the same weekday means next week');
  assert.equal(parseDue('call Ana today', now).due, '2026-12-07');
  assert.equal(describeDue('2026-12-08T14:00', 'en-US', now), 'tomorrow at 2:00 PM');
});

test('a date-only task is due until the end of that day, then overdue', () => {
  const morning = new Date(2026, 11, 7, 8).getTime();
  assert.equal(dueGroup(dueTime('2026-12-07'), morning, true), 'Today');
  assert.equal(dueGroup(dueTime('2026-12-06'), morning, true), 'Overdue');
  assert.equal(dueGroup(dueTime('2026-12-08T10:00'), morning), 'Tomorrow');
  assert.equal(dueGroup(null, morning), 'Anytime');
});

test('tasks from the browser are cleaned: no script links, bounded text, known kinds only', () => {
  const task = cleanTask({id: 'tabc123', title: ' Call Ana ', kind: 'weird', status: 'bogus', due: 'soon', answer: 'x'.repeat(5000),
    sources: [{label: 'Ana', href: 'javascript:alert(1)'}, {label: 'Contact', href: '/dashboard?lead=4'}, {label: 'Other site', href: '//evil.test'}]}, 1);
  assert.equal(task.title, 'Call Ana'); assert.equal(task.kind, 'task'); assert.equal(task.status, 'open'); assert.equal(task.due, '');
  assert.equal(task.answer.length, 4000);
  assert.deepEqual(task.sources.map(source => source.href), ['/dashboard?lead=4']);
  assert.equal(cleanTask({id: 'x', title: 'Too short id'}), null);
  assert.equal(cleanTask({id: 'tabc123', title: '   '}), null);
});

test('finished follow-ups are kept 30 days; open ones always stay', () => {
  const at = Date.now();
  const rows = [
    {id: 'topen01', title: 'Open', kind: 'task', status: 'open', due: '', answer: '', detail: '', sources: [], createdAt: 0, updatedAt: at - 90 * day},
    {id: 'tdone01', title: 'Old', kind: 'task', status: 'done', due: '', answer: '', detail: '', sources: [], createdAt: 0, updatedAt: at - 31 * day},
    {id: 'tdone02', title: 'Recent', kind: 'request', status: 'done', due: '', answer: 'Sent.', detail: '', sources: [], createdAt: 0, updatedAt: at - day},
  ];
  assert.deepEqual(trimTasks(rows, at).map(task => task.id), ['topen01', 'tdone02']);
});

test('the follow-ups list mixes tasks, net items and meetings, urgent first, then by time', () => {
  const at = now.getTime();
  const rows = followupsFrom({
    tasks: [{id: 'ttask01', title: 'Send Dan the PDF', kind: 'task', status: 'open', due: '2026-12-08T14:00', answer: '', detail: '', sources: [], createdAt: 0, updatedAt: 0},
      {id: 'tdone01', title: 'Finished', kind: 'task', status: 'done', due: '', answer: '', detail: '', sources: [], createdAt: 0, updatedAt: 0}],
    net: {items: [{id: 'sms:abcdefghij', source: 'sms', kind: 'reply', level: 'urgent', title: 'Reply to Ana', summary: 'Asked for her quote', evidence: '', from: 'Ana', at: at - 3_600_000, status: 'open', createdAt: 0, updatedAt: 0}]},
    meetings: [{id: 'e1', title: 'Hartford call', start: new Date(2026, 11, 8, 10).toISOString(), end: new Date(2026, 11, 8, 11).toISOString(), source: 'src1'},
      {id: 'e0', title: 'Already over', start: new Date(2026, 11, 7, 9).toISOString(), end: new Date(2026, 11, 7, 10).toISOString(), source: 'src0'}],
  }, at);
  assert.deepEqual(rows.map(row => [row.kind, row.title]), [['text', 'Reply to Ana'], ['meeting', 'Hartford call'], ['task', 'Send Dan the PDF']]);
});

test('follow-ups Cove proposes are cleaned: known contacts only, real dates only, five at most, no repeats', async () => {
  const {cleanFollowUps, followUpContext, assistantInstructions} = await import('../app/lib/cove-tasks.ts');
  const rows = cleanFollowUps([
    {title: 'Send Dan the signed Hartford packet', due: '2026-12-09T14:00', kind: 'email', leadId: 4},
    {title: 'send dan the signed hartford packet', due: '', kind: 'email', leadId: null},
    {title: 'Call Ana', due: 'next Tuesday', kind: 'phone', leadId: 99},
    {title: 'x', due: '', kind: 'task', leadId: null},
    ...Array.from({length: 6}, (_, i) => ({title: 'Extra ' + i, due: '', kind: 'task', leadId: null})),
  ], new Set([4]));
  assert.deepEqual(rows.slice(0, 2), [
    {title: 'Send Dan the signed Hartford packet', due: '2026-12-09T14:00', kind: 'email', leadId: 4},
    {title: 'Call Ana', due: '', kind: 'task', leadId: null},
  ]);
  assert.ok(rows.length <= 5);
  assert.deepEqual(followUpContext([{title: 'Renew E&O', due: '2026-12-20', kind: 'task', answer: 'secret'}, {title: ''}]), [{title: 'Renew E&O', due: '2026-12-20', kind: 'task'}]);
  assert.match(assistantInstructions, /never invent one/);
});

test('follow-ups rank by what matters: urgent, due, then who has waited longest', async () => {
  const {byImportance, daysWaiting, laneOf, waitOf} = await import('../app/lib/followup-rank.ts');
  const at = now.getTime(), day = 86_400_000;
  const net = (id, title, days, extra = {}) => ({id: 'email:' + id, source: 'email', kind: 'reply', level: 'action', title, summary: '', evidence: '', from: 'Sam', at: at - days * day, status: 'open', createdAt: 0, updatedAt: 0, ...extra});
  const rows = followupsFrom({tasks: [], meetings: [], net: {closed: [], items: [
    net('a', 'Answer today', 0), net('b', 'Answer the oldest', 16), net('c', 'Look at this', 16, {kind: 'fyi'}), net('d', 'A client in trouble', 0, {level: 'urgent'}), net('e', 'Send the form', 3, {kind: 'document'}),
  ]}}, at).sort(byImportance(at));
  assert.deepEqual(rows.map(row => row.title), ['A client in trouble', 'Answer the oldest', 'Look at this', 'Send the form', 'Answer today']);
  assert.deepEqual(rows.map(row => waitOf(row, at)), ['urgent', 'long', 'long', 'week', 'new']);
  assert.deepEqual(rows.map(row => laneOf(row)), ['replies', 'replies', 'other', 'paperwork', 'replies']);
  assert.equal(daysWaiting(rows[1], at), 16);
});

test('the same ask from the same sender is one follow-up; anything different stays separate', () => {
  const at = now.getTime();
  const net = (id, title, from, extra = {}) => ({id: 'email:' + id, source: 'email', kind: 'fyi', level: 'action', title, summary: '', evidence: '', from, at, status: 'open', createdAt: 0, updatedAt: 0, ...extra});
  const rows = followupsFrom({tasks: [], meetings: [], net: {closed: [], items: [
    net('old', 'Review indexing issues', 'Google Search Console', {at: at - 3_600_000}), net('new', 'Review  Indexing issues', 'Google Search Console'),
    net('ana', 'Send the ID card', 'Ana'), net('leo', 'Send the ID card', 'Leo'),
  ]}}, at);
  assert.equal(rows.length, 3);
  const merged = rows.find(row => /indexing/i.test(row.title));
  assert.equal(merged.item.id, 'email:new');
  assert.deepEqual(merged.also.map(item => item.id), ['email:old']);
});

test('a sender gets a logo by address or an exact company name, and initials otherwise', async () => {
  const {initialsOf, senderBrand, toneOf} = await import('../app/lib/sender-brands.ts');
  assert.equal(senderBrand('dan@mail.thehartford.com')?.id, 'hartford');
  assert.equal(senderBrand('x@notthehartford.com'), null);
  assert.equal(senderBrand('', 'Lawrence', 'Reply to Lawrence at ERGO NEXT to confirm')?.id, 'ergo-next');
  assert.equal(senderBrand('', '', 'Find the root cause for employers'), null);
  assert.equal(initialsOf('Lawrence Smith'), 'LS');
  assert.equal(initialsOf('adi@example.com'), 'A');
  assert.equal(toneOf('Ana'), toneOf('ana'));
});
