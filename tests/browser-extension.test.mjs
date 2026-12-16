import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {TOOL_DEFS, cleanSite, isCommitText, maskUser, trustedSet, isPacificaOrigin, isSensitiveText, needsApproval, safeNavigation, siteOf, usableUrl} from '../browser-extension/lib/tools.js';
import {approvalOf, browserResult, runBrowserLoop, wantsBrowser} from '../app/lib/browser-extension.ts';
import {cleanToolDefs, modelTools} from '../app/lib/bedrock-tools.ts';

test('the manifest is MV3 and only Pacifica pages get the bridge', () => {
  const manifest = JSON.parse(readFileSync(new URL('../browser-extension/manifest.json', import.meta.url), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.background.type, 'module');
  assert.deepEqual(manifest.content_scripts[0].js, ['bridge.js']);
  assert.ok(manifest.content_scripts[0].matches.every(match => /^https:\/\/((www|app)\.)?pacificacrm\.com\/\*$/.test(match)));
});

test('Pacifica origins, usable tabs and safe addresses', () => {
  assert.ok(isPacificaOrigin('https://pacificacrm.com') && isPacificaOrigin('https://app.pacificacrm.com') && !isPacificaOrigin('http://localhost:3000') && !isPacificaOrigin('http://127.0.0.1:8787') && !isPacificaOrigin('http://pacificacrm.com'));
  assert.ok(!isPacificaOrigin('https://pacificacrm.com.evil.io') && !isPacificaOrigin('http://pacificacrm.com'));
  assert.ok(!isPacificaOrigin('https://preview.pacificacrm.com') && !isPacificaOrigin('https://a.b.pacificacrm.com'), 'no wildcard subdomains');
  assert.ok(usableUrl('https://www.progressive.com/quote'));
  for (const url of ['chrome://settings', 'https://pacificacrm.com/dashboard', 'file:///C:/x', 'https://user:pw@site.com']) assert.ok(!usableUrl(url), url);
  assert.equal(safeNavigation('javascript:alert(1)'), null);
  assert.equal(safeNavigation('https://www.mercuryinsurance.com/'), 'https://www.mercuryinsurance.com/');
  assert.equal(siteOf('https://www.geico.com/a'), 'geico.com');
});

test('commit buttons and secret fields are recognised', () => {
  for (const text of ['Submit', 'Get quote and bind', 'Pay now', 'Place order', 'Sign and submit', 'Confirm appointment', 'Send']) assert.ok(isCommitText(text), text);
  for (const text of ['Next', 'Continue', 'Add vehicle', 'Back']) assert.ok(!isCommitText(text), text);
  for (const text of ['Password', 'SSN', 'Social Security Number', 'Card number', 'Routing number', 'Verification code']) assert.ok(isSensitiveText(text), text);
  assert.ok(!isSensitiveText('First name'));
});

test('reading is free; acting asks once per site; commits ask every time', () => {
  const allowed = new Set();
  assert.equal(needsApproval('read_page', {site: 'geico.com'}, allowed), null);
  assert.equal(needsApproval('type', {site: 'geico.com'}, allowed).kind, 'site');
  assert.equal(needsApproval('type', {site: 'geico.com', approvedSite: 'geico.com'}, allowed), null);
  allowed.add('geico.com');
  assert.equal(needsApproval('click', {site: 'geico.com', element: {label: 'Next'}}, allowed), null);
  assert.equal(needsApproval('click', {site: 'geico.com', element: {label: 'Buy policy', commit: true}}, allowed).kind, 'commit');
  assert.equal(needsApproval('click', {site: 'geico.com', element: {label: 'Buy policy', commit: true}, confirmed: true}, allowed), null);
});

test('the extension tools pass Pacifica’s tool checks unchanged', () => {
  const tools = cleanToolDefs(TOOL_DEFS);
  assert.equal(tools.length, TOOL_DEFS.length);
  assert.deepEqual(modelTools(tools, []).map(tool => tool.name), TOOL_DEFS.map(tool => tool.name));
});

test('which requests go to the browser', () => {
  for (const text of ['read the Progressive quote in my tabs', 'compare the quotes in my open tabs', 'fill out the form on the carrier site', 'what does this page say', 'go to geico.com and start a quote']) assert.ok(wantsBrowser(text), text);
  for (const text of ['text Ana about her renewal', 'who should I call first today', 'remind me to call Dan tomorrow']) assert.ok(!wantsBrowser(text), text);
});

test('the browser loop asks before acting, reports a no as not done, and automations only read', async () => {
  const calls = [];
  const extension = {
    version: '1.0.0', stop: async () => ({}),
    tools: async () => TOOL_DEFS,
    call: async (name, args) => {
      calls.push([name, args._approve || '']);
      if (name === 'click' && args._approve !== 'commit') return {structuredContent: {needsApproval: {kind: 'commit', site: 'geico.com', text: 'Buy', action: 'Click “Buy”'}}};
      return {structuredContent: {did: name === 'click' ? 'Clicked “Buy”.' : 'read'}};
    },
  };
  const script = [{done: false, calls: [{callId: 'c1', name: 'read_page', arguments: '{}'}]}, {done: false, calls: [{callId: 'c2', name: 'click', arguments: '{"element":4}'}]}, {done: true, text: 'Done.'}];
  let index = 0;
  const step = async payload => { assert.ok(Array.isArray(payload.tools)); return script[index++]; };
  const asked = [];
  let outcome = await runBrowserLoop({prompt: 'buy it', extension, step, approve: async approval => { asked.push(approval.kind); return false; }});
  assert.deepEqual(asked, ['commit']);
  assert.deepEqual(outcome.declined, ['Click “Buy”']);
  assert.deepEqual(outcome.did, []);
  index = 0; calls.length = 0;
  outcome = await runBrowserLoop({prompt: 'buy it', extension, step, approve: async () => true});
  assert.deepEqual(calls, [['read_page', ''], ['click', ''], ['click', 'commit']]);
  assert.deepEqual(outcome.did, ['Clicked “Buy”.']);
  index = 0;
  outcome = await runBrowserLoop({prompt: 'buy it', extension, step, readOnly: true, approve: async () => true});
  assert.deepEqual(outcome.did, []);
  assert.equal(approvalOf({structuredContent: {needsApproval: {kind: 'nope'}}}), null);
  assert.ok(browserResult({structuredContent: {text: 'x'.repeat(50_000)}}).length <= 40_001);
});

test('trusted sites skip the site question; hands-off also skips submit, bind and pay', () => {
  const none = new Set(), trusted = trustedSet(['progressive.com'], 'autoinsurance1.progressive.com');
  const buy = {label: 'Buy policy', commit: true};
  assert.equal(needsApproval('type', {site: 'autoinsurance1.progressive.com'}, none, trusted), null);
  assert.equal(needsApproval('click', {site: 'autoinsurance1.progressive.com', element: buy}, none, trusted, false).kind, 'commit');
  assert.equal(needsApproval('click', {site: 'autoinsurance1.progressive.com', element: buy}, none, trusted, true), null);
  assert.equal(needsApproval('click', {site: 'geico.com', element: buy}, none, trusted, true).kind, 'commit', 'untrusted sites still ask');
  assert.equal(needsApproval('sign_in', {site: 'geico.com'}, none, trusted, true).kind, 'site');
});

test('sign-in buttons are not commits; vault helpers never show the password', () => {
  for (const text of ['Sign in', 'Log in', 'Sign up', 'Sign on']) assert.ok(!isCommitText(text), text);
  assert.ok(isCommitText('Sign and submit') && isCommitText('Sign'));
  assert.equal(cleanSite('https://www.Progressive.com/login'), 'progressive.com');
  assert.equal(maskUser('david.agent@pacifica.com'), 'da•••@pacifica.com');
  assert.ok(TOOL_DEFS.some(tool => tool.name === 'sign_in'));
});
