import test from 'node:test';
import assert from 'node:assert/strict';
import {applyStarAction, cleanProposedStar, cleanStar, cleanStars, describeSchedule, dueSlot, enforceTools, fromLibrary, matchSkills, starLibrary, starTools, starsForRequest, toolEnabled} from '../app/lib/stars.ts';

const now = new Date(2026, 11, 9, 9, 15).getTime(); // Wednesday 9:15 AM local

test('every built-in tool is always listed once and on by default', () => {
  const stars = cleanStars([]);
  assert.deepEqual(stars.map(star => star.tool), [...starTools]);
  assert.ok(stars.every(star => star.enabled && star.kind === 'tool'));
  const off = cleanStars([{id: 'tool-browser', kind: 'tool', tool: 'browser', enabled: false, name: 'renamed?'}, {id: 'tool-browser', kind: 'tool', tool: 'browser', enabled: true}]);
  assert.equal(off.filter(star => star.tool === 'browser').length, 1);
  assert.equal(toolEnabled(off, 'browser'), false);
  assert.equal(off.find(star => star.tool === 'browser').name, 'Your browser', 'tools keep their built-in names');
});

test('library Stars are all valid and come in every kind', () => {
  for (const item of starLibrary) assert.ok(fromLibrary(item.libraryId, now), item.libraryId);
  assert.deepEqual(new Set(starLibrary.map(item => item.kind)), new Set(['skill', 'automation', 'rule']));
  assert.ok(starLibrary.some(item => item.browser && item.kind === 'skill') && starLibrary.some(item => item.browser && item.kind === 'automation'));
});

test('a Star needs a name and instructions; automations also need days and a time', () => {
  assert.equal(cleanStar({id: 'sabc123', kind: 'rule', name: 'Quiet', instructions: ''}), null);
  assert.equal(cleanStar({id: 'sabc123', kind: 'automation', name: 'Brief', instructions: 'Brief me', schedule: {days: [], time: '08:00'}}), null);
  assert.equal(cleanStar({id: 'sabc123', kind: 'automation', name: 'Brief', instructions: 'Brief me', schedule: {days: [1], time: '25:00'}}), null);
  const star = cleanStar({id: 'sabc123', kind: 'automation', name: 'Brief', instructions: 'Brief me', schedule: {days: [5, 1, 1, 9], time: '08:00'}, browser: true});
  assert.deepEqual(star.schedule, {days: [1, 5], time: '08:00'});
  assert.equal(star.browser, true);
  assert.equal(cleanStar({id: 'sabc123', kind: 'rule', name: 'R', instructions: 'x', browser: true}).browser, undefined, 'rules never run in the browser');
});

test('owner changes: add from the library once, edit, toggle, remove; tools cannot be removed or edited', () => {
  let stars = cleanStars([]);
  let out = applyStarAction(stars, {action: 'add-library', libraryId: 'quiet-hours'}, now);
  assert.ok(out.star); stars = out.stars;
  assert.match(applyStarAction(stars, {action: 'add-library', libraryId: 'quiet-hours'}, now).error, /already/);
  out = applyStarAction(stars, {action: 'save', star: {kind: 'skill', name: 'Life check-in', instructions: 'Ask about beneficiaries', trigger: 'life check-in'}}, now);
  assert.equal(out.star.source, 'custom'); stars = out.stars;
  const id = out.star.id;
  stars = applyStarAction(stars, {action: 'save', star: {id, kind: 'skill', name: 'Life review', instructions: 'Ask about beneficiaries'}}, now + 1).stars;
  assert.equal(stars.find(star => star.id === id).name, 'Life review');
  stars = applyStarAction(stars, {action: 'toggle', id, enabled: false}, now).stars;
  assert.equal(stars.find(star => star.id === id).enabled, false);
  assert.match(applyStarAction(stars, {action: 'remove', id: 'tool-drafts'}, now).error, /built in/);
  assert.match(applyStarAction(stars, {action: 'save', star: {id: 'tool-drafts', kind: 'tool', tool: 'drafts'}}, now).error, /built in/);
  stars = applyStarAction(stars, {action: 'remove', id}, now).stars;
  assert.equal(stars.some(star => star.id === id), false);
});

test('skills come in by phrase or name; rules always; turned-off tools are named', () => {
  let stars = cleanStars([]);
  for (const id of ['quote-follow-up', 'read-this-page', 'quiet-hours']) stars = applyStarAction(stars, {action: 'add-library', libraryId: id}, now).stars;
  stars = applyStarAction(stars, {action: 'toggle', id: 'tool-calendar', enabled: false}, now).stars;
  assert.deepEqual(matchSkills(stars, 'Write a quote follow-up for Ana').map(star => star.name), ['Quote follow-up']);
  assert.deepEqual(matchSkills(stars, 'Hey Cove, read this page please').map(star => star.name), ['Read this page']);
  assert.deepEqual(matchSkills(stars, 'what is on my calendar'), []);
  const request = starsForRequest(stars, 'quote follow up for Dan');
  assert.match(request.instructions, /Quiet hours/);
  assert.match(request.instructions, /## Quote follow-up/);
  assert.match(request.instructions, /turned off.*Calendar/);
  assert.deepEqual(request.off, ['calendar']);
  assert.deepEqual(request.used.map(star => star.name), ['Quiet hours', 'Quote follow-up']);
});

test('a turned-off tool clears what the AI returned for it', () => {
  const result = enforceTools({draft: 'Hi', subject: 'S', recipientIds: [1], schedule: {title: 'x'}, actions: [1], createLead: {}, fileSearch: {}, carrierLogin: 'x', followUps: [1], coveChanges: [1]},
    ['drafts', 'calendar', 'contacts', 'pc', 'carriers', 'followups', 'settings']);
  assert.deepEqual(result, {draft: '', subject: '', recipientIds: [], schedule: null, actions: [], createLead: null, fileSearch: null, carrierLogin: null, followUps: [], coveChanges: [], covePlan: [], controlCommands: []});
});

test('Cove proposes a Star only for standing instructions', () => {
  const raw = {kind: 'rule', name: 'No Sunday texts', summary: '', instructions: 'Never text clients on Sundays.', trigger: '', days: [], time: '', browser: false};
  assert.equal(cleanProposedStar(raw, 'what did Ana say?'), null);
  const star = cleanProposedStar(raw, 'from now on never text clients on Sundays', now);
  assert.equal(star.source, 'cove'); assert.equal(star.kind, 'rule');
});

test('automations run once per scheduled time, the same day, and only on the first device to claim', () => {
  let stars = applyStarAction(cleanStars([]), {action: 'add-library', libraryId: 'morning-brief'}, now - 86_400_000).stars;
  const brief = stars.find(star => star.libraryId === 'morning-brief');
  assert.equal(describeSchedule(brief.schedule), 'Weekdays at 8:00 AM');
  assert.equal(dueSlot(brief, new Date(2026, 11, 9, 7, 59)), null);
  const slot = dueSlot(brief, new Date(now));
  assert.equal(slot, '2026-12-09T08:00');
  assert.equal(dueSlot(brief, new Date(2026, 11, 9, 15, 0)), null, 'too late in the day');
  assert.equal(dueSlot(brief, new Date(2026, 11, 12, 9, 0)), null, 'Saturday');
  const first = applyStarAction(stars, {action: 'claim', id: brief.id, slot}, now);
  assert.equal(first.claimed, true); stars = first.stars;
  assert.equal(applyStarAction(stars, {action: 'claim', id: brief.id, slot}, now).claimed, false);
  assert.equal(dueSlot(stars.find(star => star.id === brief.id), new Date(now)), null);
});
