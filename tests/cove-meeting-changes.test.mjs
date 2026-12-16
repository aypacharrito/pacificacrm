import test from 'node:test';
import assert from 'node:assert/strict';
import {applyDecisions, cleanControl, cleanState} from '../app/lib/cove-net/store.ts';
import {publicNet} from '../app/lib/cove-net/public.ts';
import {reconcileMeetings} from '../app/lib/cove-net/meetings.ts';
import {googleEvent} from '../app/lib/connected/google.ts';
import {graphEvent} from '../app/lib/connected/microsoft.ts';

const day = 86_400_000;
const now = Date.parse('2026-10-14T20:00:00Z');
const start = new Date(now - 3600000).toISOString();
const end = new Date(now - 1800000).toISOString();
const meeting = 'https://meet.google.com/aaa-bbbb-ccc';
const event = {id: 'schedule', calendar: 'primary', title: 'Oak Group | 1-on-1 meeting', start, end, meeting, response: 'needsAction'};
const cal = (...events) => ({key: 'account-calendar', from: now - 7 * day, to: now + 21 * day, events});
const ask = patch => ({id: 'request', title: 'Reply to Lee about Oak Group meeting', source: 'email', kind: 'meeting', level: 'action',
  at: now - 3 * day, status: 'open', summary: 'Pick a time for a one-on-one', evidence: 'choose a time', createdAt: now - day, updatedAt: now - day, ...patch});
const check = (item, events, mail) => reconcileMeetings([item], [cal(...events)], new Map(mail ? [[item.id, mail]] : []), now);
const message = {sender: 'Alex <alex@example.test>', subject: 'Caféco phone call', thread: 'one', at: now - 2 * day, preview: ''};
const sent = {at: now - 100, thread: 'one', sent: true, recipients: [message.sender]};
const envelope = {message, replies: []};

test('a unique named booking retires an old scheduling request without inventing a response or attendance', () => {
  const item = ask();
  assert.equal(check(item, [event]).closed, 1);
  assert.equal(item.resolution.reason, 'scheduled');
  assert.equal(event.response, 'needsAction');
  const recovered = cleanState(JSON.parse(JSON.stringify({items: [item]})));
  const visible = publicNet(recovered, now);
  assert.equal(visible.counts.open, 0);
  assert.equal(visible.closed[0].resolution.start, start);
  assert.ok(!JSON.stringify(visible).includes('meet.google.com'));
  assert.deepEqual(check(recovered.items[0], [event]), {closed: 0, reopened: 0});
  assert.equal(recovered.items[0].updatedAt, now);
});

test('an accepted accented organization and time match a confirmation. A generic name, conflict or pending RSVP cannot', () => {
  const item = ask({title: 'Confirm meeting with Alex', meeting: {startAt: start}});
  const candidate = {...event, title: 'Agency | Cafeco', response: 'accepted'};
  for (const patch of [{title: 'Meet with Alex'}, {response: 'needsAction'}, {response: 'declined'}, {response: 'tentative'},
    {tentative: true}, {busyOnly: true}, {privacy: 'private'}, {allDay: true}, {start: new Date(now - 7200000).toISOString()}]) {
    assert.equal(check(item, [{...candidate, ...patch}], envelope).closed, 0);
  }
  assert.equal(check(item, [candidate], envelope).closed, 1);
});

test('only a newer, sent reply to the actual sender on the same thread settles a reply request', () => {
  const item = ask({title: 'Confirm meeting with Alex'});
  for (const patch of [{sent: false}, {excluded: 'drafts'}, {thread: 'another'}, {recipients: ['other@example.test']}, {at: message.at}]) {
    assert.equal(check(item, [], {message, replies: [{...sent, ...patch}]}).closed, 0);
  }
  assert.equal(check(item, [], {message, replies: [sent]}).closed, 1);
  assert.deepEqual(item.resolution, {reason: 'reply'});
  const booking = ask({title: 'Schedule a meeting with Alex'});
  assert.equal(check(booking, [], {message, replies: [sent]}).closed, 0);
});

test('no auto-close for overlapping names, independent needs, manual decisions, inconclusive events or older appointments', () => {
  for (const title of ['Confirm attendance at Oak Group meeting', 'Reply about Oak Group meeting and send documents',
    'Prepare for Oak Group meeting', 'Reply about Oak Group meeting notes', 'Reschedule Oak Group meeting', 'Send Oak Group meeting link',
    'RSVP to Oak Group meeting', 'Follow up after Oak Group meeting']) {
    assert.equal(check(ask({title}), [event], {message, replies: [sent]}).closed, 0, title);
  }
  for (const patch of [{summary: 'Please bring the contract and forms'}, {source: 'sms'}, {status: 'dismissed'}, {closedBy: 'owner'},
    {status: 'done'}, {at: now}, {evidence: 'Please RSVP to confirm'}]) assert.equal(check(ask(patch), [event]).closed, 0);
  assert.equal(check(ask(), [event, {...event, id: 'second'}]).closed, 0);
  assert.equal(check(ask(), [{...event, title: 'Different Group meeting'}]).closed, 0);
});

test('late link closes only the find-link reminder, then link removal or cancellation can restore the reminder', () => {
  const item = ask({title: 'Find the Oak Group meeting link'});
  assert.equal(check(item, [{...event, meeting: undefined}]).closed, 0);
  assert.equal(check(item, [event]).closed, 1);
  assert.equal(item.resolution.reason, 'link');
  assert.equal(reconcileMeetings([item], [], new Map(), now).reopened, 0);
  assert.equal(reconcileMeetings([item], [{...cal(), from: now}], new Map(), now).reopened, 0);
  assert.equal(check(item, [{...event, meeting: undefined}]).reopened, 1);
  assert.equal(check(item, [event]).closed, 1);
  assert.equal(check(item, []).reopened, 1);
  assert.equal(item.status, 'open');
  assert.equal(item.resolution, undefined);
});

test('owner reopen or dismiss overrides the automatic resolution, even after a cache round trip', () => {
  for (const status of ['open', 'dismissed']) {
    const item = ask(); check(item, [event]);
    const state = cleanState({items: [item]});
    applyDecisions(state, cleanControl({decisions: {[item.id]: {status, at: now + 10}}}));
    assert.equal(item.resolution, undefined);
    assert.equal(check(item, [event]).closed, 0);
    assert.equal(item.status, status);
  }
});

test('calendar adapters keep participant evidence out of free/busy and reject a non-Meet video fallback', () => {
  const raw = {id: 'entry', summary: 'Oak group', attendees: [{self: true, responseStatus: 'accepted'}, {email: message.sender}],
    conferenceData: {entryPoints: [{entryPointType: 'video', uri: meeting}]}, start: {dateTime: start}, end: {dateTime: end}};
  const calendar = {id: 'c', name: 'Calendar'};
  assert.equal(googleEvent(raw, calendar).meeting, meeting);
  assert.equal(googleEvent(raw, calendar).response, 'accepted');
  assert.equal(googleEvent(raw, {...calendar, busyOnly: true}).participants, undefined);
  raw.conferenceData.entryPoints[0].uri = 'https://meet.google.com.example.test/unsafe';
  assert.equal(googleEvent(raw, calendar).meeting, undefined);
  const outlook = {...raw, subject: 'Weekly call', responseStatus: {response: 'declined'}};
  assert.equal(graphEvent(outlook, calendar).response, 'declined');
  assert.equal(graphEvent({...outlook, sensitivity: 'private'}, calendar).participants, undefined);
});

test('a past invitation can retire an obsolete RSVP without sending it or substituting a different date', async () => {
  const {invitationSlot, invitationResolution} = await import('../app/lib/cove-net/invitations.ts');
  const invite = {...message, subject: 'Updated invitation from an unknown sender: Oak Group discovery meeting @ Tue Oct 13, 2026 4pm - 4:45pm (PDT) (owner@example.test)'};
  const item = ask({title: 'RSVP to Oak Group meeting', summary: 'Invitation to discovery meeting', evidence: 'Oct 13'});
  const until = Date.parse('2026-10-13T23:45:00Z');
  assert.equal(invitationSlot(invite.subject).end, until);
  const quoted = {...item, evidence: 'Oak Group discovery meeting Tuesday Oct 13, 2026 ⋅ 4pm – 4:45pm Pacific Time - Los Angeles',
    meeting: {startAt: '2026-10-13T23:00:00Z'}};
  assert.equal(invitationResolution(quoted, undefined, [], now).reason, 'elapsed');
  assert.equal(invitationResolution({...quoted, meeting: null}, undefined, [], now), undefined);
  assert.equal(invitationResolution(item, invite, [], until - 1), undefined);
  assert.deepEqual(invitationResolution(item, invite, [], now), {reason: 'elapsed', start: '2026-10-13T23:00:00.000Z'});
  for (const patch of [{summary: 'Also bring the documents'}, {reopened: true}, {title: 'Review documents for the meeting'},
      {status: 'dismissed'}, {title: 'RSVP and send the report'}, {kind: 'document'}]) {
    assert.equal(invitationResolution({...item, ...patch}, invite, [], now), undefined);
  }
  for (const bad of ['4:45pm', 'PDT', 'Tue', '2026']) assert.equal(invitationSlot(invite.subject.replace(bad, 'unknown')), undefined);
  assert.equal(invitationSlot(invite.subject.replace('Oct 13', 'Oct 14')), undefined);
});

test('only one later completed invitation from the same sender and organization can settle proposed or cancelled slots', async () => {
  const {invitationResolution} = await import('../app/lib/cove-net/invitations.ts');
  const old = {...message, subject: 'Canceled event with note: Oak Group | 1-on-1 Meeting @ Tue Oct 13, 2026 11am - 11:30am (PDT)'};
  const item = ask({title: 'Reschedule meeting with Lee', summary: 'Oak Group 1-on-1 was canceled', evidence: 'Need to reschedule'});
  const next = {...message, at: now - day, subject: 'Invitation: Oak Group | 1-on-1 Meeting @ Wed Oct 14, 2026 12pm - 12:30pm (PDT)'};
  const canceled = {...next, at: next.at + 1000, subject: next.subject.replace('Invitation:', 'Canceled event:')};
  const expected = {reason: 'invited', start: '2026-10-14T19:00:00.000Z'};
  assert.deepEqual(invitationResolution(item, old, [next], now), expected);
  assert.deepEqual(invitationResolution({...item, title: 'Schedule 1-on-1 with Oak Group'}, message, [next], now), expected);
  for (const rows of [[next, canceled], [{...next, sender: 'someone@example.test'}], [{...next, at: old.at - 1}],
    [{...next, subject: next.subject.replace('Oak Group', 'Elm Group')}], [{...next, subject: next.subject.replace('1-on-1', 'Discovery')}],
    [next, {...next, subject: next.subject.replace('12pm', '11am')}], [{...next, sent: true}]]) {
    assert.equal(invitationResolution(item, old, rows, now), undefined);
  }
  assert.equal(invitationResolution(item, old, [next], now - 3600000), undefined);
});
