import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {teamBindingRefusal, bindingBelongsTo} from '../app/lib/team-binding.ts';
import {openWorkspaceRecord, sealWorkspaceRecord, isSealedWorkspace, workspaceEncryptionKey} from '../app/lib/workspace-crypto.ts';
import {aiLimitKeys, aiRateLimit, crossSiteWrite, isAiSpendPath, securityHeaders, withSecurityHeaders} from '../app/lib/request-guard.ts';
import {addressFromUser, cleanOpenTab} from '../app/lib/workspace-layout.ts';
import {readStoredWorkspace, updateStoredWorkspace} from '../app/lib/workspace-storage.ts';
import {defaultWorkspaceProfile} from '../app/lib/workspace-profile.ts';
import {fillSignIn} from '../browser-extension/lib/page.js';
import {isPacificaOrigin} from '../browser-extension/lib/tools.js';

const base = {workspaceId: 'owner_a', targetId: 'user_b', currentWorkspace: '', protectedAccount: false, ownsData: false, pays: false};

test('a teammate can only be bound when they are not another customer', () => {
  assert.equal(teamBindingRefusal(base), null, 'a fresh sign-in can join');
  assert.equal(teamBindingRefusal({...base, currentWorkspace: 'owner_a'}), null, 'already on this team: role changes are fine');
  assert.match(teamBindingRefusal({...base, currentWorkspace: 'owner_c'}), /another Pacifica team/);
  assert.match(teamBindingRefusal({...base, ownsData: true}), /own Pacifica workspace/);
  assert.match(teamBindingRefusal({...base, pays: true}), /own Pacifica plan/);
  assert.match(teamBindingRefusal({...base, protectedAccount: true}), /can’t be added/);
  assert.match(teamBindingRefusal({...base, protectedAccount: true, currentWorkspace: 'owner_a'}), /can’t be added/, 'admins are never bound');
  assert.match(teamBindingRefusal({...base, targetId: 'owner_a'}), /already included/);
  assert.equal(bindingBelongsTo('owner_a', 'owner_a'), true);
  assert.equal(bindingBelongsTo('owner_c', 'owner_a'), false, 'removing never clears another team’s binding');
  assert.equal(bindingBelongsTo('', 'owner_a'), false);
});

test('workspace records are sealed with AES-256-GCM bound to their tenant', () => {
  const key = randomBytes(32);
  const plain = JSON.stringify({leads: [{name: 'Ana Ruiz', dob: '1990-01-02', license: 'D1234567'}], callLogs: []});
  const sealed = sealWorkspaceRecord(plain, 'pacifica:v2:workspace:a', key);
  assert.ok(isSealedWorkspace(sealed));
  assert.ok(!sealed.includes('Ana Ruiz') && !sealed.includes('D1234567'), 'nothing readable at rest');
  assert.notEqual(sealWorkspaceRecord(plain, 'pacifica:v2:workspace:a', key), sealed, 'a fresh IV every write');
  assert.equal(openWorkspaceRecord(sealed, 'pacifica:v2:workspace:a', key), plain);
  assert.throws(() => openWorkspaceRecord(sealed, 'pacifica:v2:workspace:b', key), /could not be opened/, 'copying one tenant’s record onto another fails');
  assert.throws(() => openWorkspaceRecord(sealed, 'pacifica:v2:workspace:a', randomBytes(32)), /could not be opened/);
  const tampered = sealed.slice(0, -4) + (sealed.endsWith('AAAA') ? 'BBBB' : 'AAAA');
  assert.throws(() => openWorkspaceRecord(tampered, 'pacifica:v2:workspace:a', key), /could not be opened/);
  assert.throws(() => openWorkspaceRecord('pfenc:v1:AAAA', 'pacifica:v2:workspace:a', key), /damaged/);
  assert.throws(() => openWorkspaceRecord(sealed, 'pacifica:v2:workspace:a', null), /no WORKSPACE_ENCRYPTION_KEY/);
  assert.equal(openWorkspaceRecord(plain, 'x', key), plain, 'records from before encryption still open');
  assert.equal(sealWorkspaceRecord(plain, 'x', null), plain, 'no key configured: unchanged');
  assert.equal(workspaceEncryptionKey({WORKSPACE_ENCRYPTION_KEY: 'short'}), null);
  assert.equal(workspaceEncryptionKey({WORKSPACE_ENCRYPTION_KEY: 'ab'.repeat(32)}).length, 32);
});

test('saved workspaces are encrypted in storage and plain records upgrade on the next save', async t => {
  const env = {...process.env};
  process.env.KV_REST_API_URL = 'https://redis.example.test'; process.env.KV_REST_API_TOKEN = 'test';
  process.env.WORKSPACE_ENCRYPTION_KEY = 'cd'.repeat(32);
  t.after(() => { for (const name of ['KV_REST_API_URL', 'KV_REST_API_TOKEN', 'WORKSPACE_ENCRYPTION_KEY']) if (env[name] === undefined) delete process.env[name]; else process.env[name] = env[name]; });
  let raw = JSON.stringify({leads: [{id: 1, name: 'Ana Ruiz'}], callLogs: [], profile: structuredClone(defaultWorkspaceProfile)});
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const command = JSON.parse(init.body);
    if (command[0] === 'GET') return Response.json({result: raw});
    if (command[0] === 'EVAL') { assert.equal(command[4], raw); raw = command[5]; return Response.json({result: 1}); }
    throw Error('Unexpected ' + command[0]);
  });
  assert.equal((await readStoredWorkspace('tenant')).leads[0].name, 'Ana Ruiz', 'plain record still reads');
  await updateStoredWorkspace('tenant', current => ({...current, leads: [...current.leads, {id: 2, name: 'Luis Vega'}]}));
  assert.ok(raw.startsWith('pfenc:v1:') && !raw.includes('Ana Ruiz') && !raw.includes('Luis Vega'), 'stored as ciphertext');
  const read = await readStoredWorkspace('tenant');
  assert.deepEqual(read.leads.map(lead => lead.name), ['Ana Ruiz', 'Luis Vega']);
  await assert.rejects(() => readStoredWorkspace('another-tenant'), /WORKSPACE_DATA_INVALID|could not|invalid/i, 'a record under another tenant key will not open');
});

test('signed-in writes from other sites are refused', () => {
  const api = 'https://pacificacrm.com/api/team/members';
  assert.equal(crossSiteWrite('POST', api, 'https://pacificacrm.com'), false);
  assert.equal(crossSiteWrite('POST', api, null), false, 'native apps send no Origin');
  assert.equal(crossSiteWrite('POST', api, 'https://evil.example'), true);
  assert.equal(crossSiteWrite('POST', api, 'null'), true, 'sandboxed frames and data: pages');
  assert.equal(crossSiteWrite('DELETE', api, 'https://app.pacificacrm.com'), true, 'even a sibling subdomain');
  assert.equal(crossSiteWrite('POST', api, null, 'cross-site'), true);
  assert.equal(crossSiteWrite('GET', api, 'https://evil.example'), false, 'reads are not writes');
});

test('AI requests are counted per account and stop at the limit', async () => {
  const store = new Map();
  const redis = async ([command, key, value]) => {
    if (command === 'INCR') { store.set(key, (store.get(key) || 0) + 1); return store.get(key); }
    if (command === 'EXPIRE') return 1;
    throw Error(command);
  };
  const now = Date.parse('2026-12-14T18:00:10Z');
  for (let index = 0; index < 3; index++) assert.equal(await aiRateLimit(redis, 'user_1', {perMinute: 3, perDay: 10}, now), 0);
  assert.ok(await aiRateLimit(redis, 'user_1', {perMinute: 3, perDay: 10}, now) > 0, 'fourth in a minute waits');
  assert.equal(await aiRateLimit(redis, 'user_2', {perMinute: 3, perDay: 10}, now), 0, 'other accounts are unaffected');
  assert.equal(await aiRateLimit(async () => { throw Error('down'); }, 'user_1', {perMinute: 1, perDay: 1}, now), 0, 'storage trouble never blocks work');
  assert.match(aiLimitKeys('user/../x', now).minute, /^pacifica:ratelimit:ai:m:userx:/);
  assert.ok(isAiSpendPath('/api/ai/crm') && isAiSpendPath('/api/ai/browser') && !isAiSpendPath('/api/crm/workspace'));
});

test('every response gets security headers without replacing a stricter one', async () => {
  const page = withSecurityHeaders(new Response('<html></html>', {headers: {'Content-Type': 'text/html'}}));
  for (const [name, value] of Object.entries(securityHeaders)) assert.equal(page.headers.get(name), value, name);
  assert.match(page.headers.get('Content-Security-Policy'), /frame-ancestors 'self'/);
  const media = withSecurityHeaders(new Response('x', {headers: {'Content-Security-Policy': 'sandbox'}}));
  assert.equal(media.headers.get('Content-Security-Policy'), 'sandbox');
  const fetched = await fetch('data:text/plain,hi');
  const copied = withSecurityHeaders(fetched);
  assert.equal(copied.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(await copied.text(), 'hi');
  assert.equal(withSecurityHeaders(new Response('x'), false).headers.get('Strict-Transport-Security'), null, 'no HSTS on local http');
});

test('Cove opens or saves a web address only when the owner typed it', () => {
  assert.ok(addressFromUser('https://www.progressive.com/agents', 'open https://www.progressive.com/agents please'));
  assert.ok(addressFromUser('https://foragentsonly.com/login', 'add foragentsonly.com to the sidebar'));
  assert.ok(!addressFromUser('https://progresive-agents.co/login', 'open progressive'), 'a look-alike from an email is refused');
  assert.ok(!addressFromUser('https://evil-progressive.com/', 'open progressive.com'));
  assert.ok(!addressFromUser('https://progressive.com.evil.io/', 'open progressive.com'));
  assert.ok(!addressFromUser('https://progressive.com/', 'open progressive.com.evil.io'), 'a longer host is another site');
  assert.ok(!addressFromUser('https://login.evil.io/', 'summarize this email'), 'nothing typed');
  assert.equal(cleanOpenTab('https://phish.example/login', 'what did the last email say?'), null);
  assert.equal(cleanOpenTab('https://www.instagram.com/', 'open https://www.instagram.com/'), 'https://www.instagram.com/');
  assert.equal(cleanOpenTab('Instagram', 'open instagram'), 'Instagram', 'known sites by name still work');
  assert.equal(cleanOpenTab('reports', 'show reports'), 'reports');
});

test('the Chrome extension fills a saved password only on the saved site, over https', t => {
  const restore = Object.getOwnPropertyDescriptor(globalThis, 'location');
  t.after(() => { if (restore) Object.defineProperty(globalThis, 'location', restore); else delete globalThis.location; });
  const at = href => Object.defineProperty(globalThis, 'location', {value: new URL(href), configurable: true, writable: true});
  at('https://progressive-login.evil.io/');
  assert.match(fillSignIn('agent', 'secret', 'progressive.com').error, /not filled/);
  at('http://www.progressive.com/');
  assert.match(fillSignIn('agent', 'secret', 'progressive.com').error, /not filled/, 'plain http is never filled');
  at('https://www.progressive.com/');
  assert.match(fillSignIn('agent', 'secret', '').error, /not filled/, 'no site: refused');
  assert.ok(!isPacificaOrigin('http://localhost:3000') && !isPacificaOrigin('http://127.0.0.1') && isPacificaOrigin('https://pacificacrm.com'));
});

test('public forms and checkout get a per-visitor hourly cap', async () => {
  const {publicWriteLimit} = await import('../app/lib/request-guard.ts');
  const store = new Map();
  const redis = async ([command, key]) => { if (command === 'INCR') { store.set(key, (store.get(key) || 0) + 1); return store.get(key); } return 1; };
  const now = Date.parse('2026-12-14T18:30:00Z');
  for (let index = 0; index < 10; index++) assert.equal(await publicWriteLimit(redis, '/api/stripe/checkout', 'POST', '203.0.113.9', now), 0);
  assert.ok(await publicWriteLimit(redis, '/api/stripe/checkout', 'POST', '203.0.113.9', now) > 0, 'eleventh checkout in an hour waits');
  assert.equal(await publicWriteLimit(redis, '/api/stripe/checkout', 'POST', '198.51.100.7', now), 0, 'other visitors unaffected');
  assert.equal(await publicWriteLimit(redis, '/api/lead-capture', 'GET', '203.0.113.9', now), 0, 'reading a form is free');
  assert.equal(await publicWriteLimit(redis, '/api/crm/workspace', 'POST', '203.0.113.9', now), 0, 'signed-in routes use their own limits');
});

test('scheduler secrets are compared in constant time and never match empty', async () => {
  const {bearerMatches} = await import('../app/lib/request-guard.ts');
  assert.ok(bearerMatches('Bearer s3cret-value', 's3cret-value'));
  assert.ok(!bearerMatches('Bearer s3cret-valuX', 's3cret-value'));
  assert.ok(!bearerMatches('Bearer s3cret-value-and-more', 's3cret-value'));
  assert.ok(!bearerMatches('Bearer ', ''), 'no secret configured never authorizes');
  assert.ok(!bearerMatches(null, 'x'));
});
