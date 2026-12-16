import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {recordingOwnership, rememberRecordingOwner, callBelongsToWorkspace, RECORDING_OWNERSHIP_SINCE} from '../app/lib/recording-ownership.ts';
import {resourcePolicyFor, securityHeaders, withSecurityHeaders} from '../app/lib/request-guard.ts';
import {isPacificaOrigin} from '../browser-extension/lib/tools.js';

const victimRecording = '3f2a1b4c-0d9e-4f8a-9b7c-6d5e4f3a2b1c';
function fakeTelnyx({owners = {}, calls = {}, history = {}, recordings = {}} = {}) {
  const store = new Map(Object.entries(owners).map(([id, owner]) => [`telnyx:recording-owner:${id}`, owner]));
  return {
    store,
    get: async key => store.get(key) ?? null,
    set: async (key, value) => { store.set(key, value); },
    liveCall: async id => calls[id] ? {workspaceId: calls[id]} : null,
    history: async workspace => history[workspace] || [],
    recording: async id => { if (!recordings[id]) throw Object.assign(new Error('missing'), {status: 404}); return recordings[id]; },
  };
}
const after = new Date(RECORDING_OWNERSHIP_SINCE + 86_400_000).toISOString();

test('a recording ID saved onto another workspace call log is not playable or deletable there', async () => {
  const deps = fakeTelnyx({owners: {[victimRecording]: 'victim_ws'}});
  assert.equal(await recordingOwnership(victimRecording, 'victim_ws', Date.now(), deps), 'owned');
  assert.equal(await recordingOwnership(victimRecording, 'attacker_ws', Date.now(), deps), 'other');
});

test('ownership without an owner record is proven only by a call Telnyx reported on that workspace', async () => {
  const deps = fakeTelnyx({calls: {'v3:victim-call': 'victim_ws'}, recordings: {[victimRecording]: {call_control_id: 'v3:victim-call', created_at: after}}});
  const now = RECORDING_OWNERSHIP_SINCE + 2 * 86_400_000;
  assert.equal(await recordingOwnership(victimRecording, 'attacker_ws', now, deps), 'other');
  assert.equal(await recordingOwnership(victimRecording, 'victim_ws', now, deps), 'owned');
  assert.equal(deps.store.get(`telnyx:recording-owner:${victimRecording}`), 'victim_ws', 'confirmed owner is remembered');
  const fromHistory = fakeTelnyx({history: {victim_ws: [{sid: 'v3:old-call'}]}, recordings: {[victimRecording]: {call_control_id: 'v3:old-call', created_at: after}}});
  assert.equal(await recordingOwnership(victimRecording, 'victim_ws', now, fromHistory), 'owned');
  assert.equal(await recordingOwnership(victimRecording, 'attacker_ws', now, fromHistory), 'other');
});

test('unknown recordings are refused; Telnyx outages are retried, not treated as ownership', async () => {
  assert.equal(await recordingOwnership(victimRecording, 'ws', Date.now(), fakeTelnyx()), 'other');
  const down = {...fakeTelnyx(), recording: async () => { throw Object.assign(new Error('down'), {status: 503}); }};
  assert.equal(await recordingOwnership(victimRecording, 'ws', Date.now(), down), 'unknown');
  assert.equal(await recordingOwnership('not-a-uuid', 'ws', Date.now(), fakeTelnyx()), 'other');
});

test('recordings made before ownership tracking stay usable for their retention window only', async () => {
  const before = new Date(RECORDING_OWNERSHIP_SINCE - 86_400_000).toISOString();
  const deps = fakeTelnyx({recordings: {[victimRecording]: {call_control_id: 'v3:gone', created_at: before}}});
  assert.equal(await recordingOwnership(victimRecording, 'ws', RECORDING_OWNERSHIP_SINCE, deps), 'owned');
  assert.equal(await recordingOwnership(victimRecording, 'ws', RECORDING_OWNERSHIP_SINCE + 40 * 86_400_000, deps), 'other');
});

test('owner records and call checks', async () => {
  const deps = fakeTelnyx({calls: {'v3:a': 'ws_a'}});
  await rememberRecordingOwner(victimRecording, 'ws_a', deps);
  await rememberRecordingOwner('bad', 'ws_a', deps);
  assert.equal(deps.store.size, 1);
  assert.equal(await callBelongsToWorkspace('v3:a', 'ws_a', deps), true);
  assert.equal(await callBelongsToWorkspace('v3:a', 'ws_b', deps), false);
  assert.equal(await callBelongsToWorkspace('', 'ws_a', deps), false);
});

test('playback, sync and the retention sweep use the ownership check', () => {
  const playback = readFileSync(new URL('../app/api/phone/recordings/route.ts', import.meta.url), 'utf8');
  assert.match(playback, /recordingOwnership\(id,workspace\.userId\)/);
  assert.match(playback, /callBelongsToWorkspace\(callSid,workspace\.userId\)/);
  const sweep = readFileSync(new URL('../app/lib/recording-retention-sweep.ts', import.meta.url), 'utf8');
  assert.ok(sweep.indexOf('recordingOwnership(') < sweep.indexOf('deleteTelnyxRecording(sid)'), 'ownership checked before delete');
  const events = readFileSync(new URL('../app/api/telnyx/calls/route.ts', import.meta.url), 'utf8');
  assert.match(events, /rememberRecordingOwner\(recordingId,workspaceId\)/);
});

test('extra browser headers: no opener access, no cross-origin loading of signed-in API answers', () => {
  assert.equal(securityHeaders['Cross-Origin-Opener-Policy'], 'same-origin-allow-popups');
  assert.equal(securityHeaders['X-Permitted-Cross-Domain-Policies'], 'none');
  assert.match(securityHeaders['Content-Security-Policy'], /upgrade-insecure-requests/);
  assert.equal(resourcePolicyFor('/api/crm/workspace'), 'same-origin');
  assert.equal(resourcePolicyFor('/api/message-media/abc'), null, 'attachment links open from texts and email');
  assert.equal(resourcePolicyFor('/api/calendar/feed'), null);
  assert.equal(resourcePolicyFor('/dashboard'), null);
  assert.equal(withSecurityHeaders(new Response('{}'), true, '/api/ai/crm').headers.get('Cross-Origin-Resource-Policy'), 'same-origin');
  assert.equal(withSecurityHeaders(new Response('x'), true, '/').headers.get('Cross-Origin-Resource-Policy'), null);
});

test('the Chrome extension trusts exact Pacifica hosts, never any subdomain', () => {
  for (const origin of ['https://pacificacrm.com', 'https://www.pacificacrm.com', 'https://app.pacificacrm.com']) assert.ok(isPacificaOrigin(origin), origin);
  for (const origin of ['https://old-preview.pacificacrm.com', 'https://x.app.pacificacrm.com', 'https://pacificacrm.com.evil.io', 'http://pacificacrm.com']) assert.ok(!isPacificaOrigin(origin), origin);
  const manifest = JSON.parse(readFileSync(new URL('../browser-extension/manifest.json', import.meta.url), 'utf8'));
  assert.ok(manifest.content_scripts[0].matches.every(match => !match.includes('*.')), 'no wildcard content-script hosts');
  const bridge = readFileSync(new URL('../browser-extension/bridge.js', import.meta.url), 'utf8');
  assert.ok(!bridge.includes('([a-z0-9-]+\\.)*'), 'bridge has no wildcard host rule');
});

test('opening a desktop sign-in link no longer mints a code by itself', () => {
  const page = readFileSync(new URL('../app/desktop/sign-in/page.tsx', import.meta.url), 'utf8');
  assert.ok(!page.includes('mintHandoff'), 'the page only asks');
  const route = readFileSync(new URL('../app/api/desktop/handoff/route.ts', import.meta.url), 'utf8');
  assert.match(route, /crossSiteWrite\("POST"/);
  assert.match(route, /if \(!origin/);
});
