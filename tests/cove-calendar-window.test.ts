import assert from 'node:assert/strict';
import test from 'node:test';
import {calendarDays, connectedIntent} from '../app/lib/connected/assistant';

test('Cove reads the calendar for any day or week, and checks for meetings missing from it', () => {
  for (const ask of ['What do I have tomorrow?', 'what’s on my calendar this week', 'Any meetings on Friday?', 'what does next week look like on my calendar',
    '¿Qué tengo en mi agenda mañana?', 'am I free Monday']) assert.equal(connectedIntent(ask), 'calendar', ask);
  assert.equal(connectedIntent('What’s my day look like?'), 'today');
  for (const ask of ['Are all my meetings on my Google Calendar?', 'any meetings missing from my calendar?']) assert.equal(connectedIntent(ask), 'meetings', ask);
  for (const ask of ['Schedule a meeting with Dan tomorrow', 'add lunch to my calendar Friday', 'move my Monday meeting']) assert.notEqual(connectedIntent(ask), 'calendar', ask);
  const thursday = '2026-12-17';
  assert.deepEqual(calendarDays('what do I have tomorrow', thursday), {first: '2026-12-18', last: '2026-12-19', label: 'tomorrow'});
  assert.deepEqual(calendarDays('my calendar this week', thursday), {first: '2026-12-17', last: '2026-12-21', label: 'this week'});
  assert.deepEqual(calendarDays('next week', thursday), {first: '2026-12-21', last: '2026-12-28', label: 'next week'});
  assert.deepEqual(calendarDays('meetings on Friday', thursday), {first: '2026-12-18', last: '2026-12-19', label: 'Friday'});
  assert.deepEqual(calendarDays('Monday', thursday), {first: '2026-12-21', last: '2026-12-22', label: 'Monday'});
  assert.deepEqual(calendarDays('next Thursday', thursday), {first: '2026-12-24', last: '2026-12-25', label: 'Thursday'});
  assert.deepEqual(calendarDays('this weekend', thursday), {first: '2026-12-19', last: '2026-12-21', label: 'this weekend'});
  assert.deepEqual(calendarDays('qué tengo el viernes', thursday).first, '2026-12-18');
});

test('a renewal date the owner reports is saved as a real date, and "save that" counts as asking', async () => {
  const {cleanContactPatch, contactEditRequest} = await import('../app/lib/cove-settings');
  assert.ok(contactEditRequest.test('Ana Ruiz said her Mercury policy renews March 3. Save that and remind me before.'));
  const patch = cleanContactPatch({renewalDate: '2027-03-03', notesToAppend: 'Mercury renews 2027-03-03, per Ana'})!;
  assert.equal(patch.renewalDate, '2027-03-03');
  assert.equal(cleanContactPatch({renewalDate: '2027-02-30'}), null);
  assert.equal(cleanContactPatch({renewalDate: 'March 3'}), null);
});
