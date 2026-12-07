import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createBrowserSignIn, protocolUrlFrom} from '../desktop/browser-sign-in.mjs';

function harness(reply = {ok: true, json: async () => ({ticket: 'tkt_1'})}) {
  const opened = [], loaded = [], files = [], calls = [];
  const window = {isDestroyed: () => false, loadURL: async url => loaded.push(url), loadFile: async (file, options) => files.push(options.query)};
  const flow = createBrowserSignIn({appOrigin: 'https://pacificacrm.com', shell: {openExternal: async url => opened.push(url)},
    fetch: async (url, init) => {calls.push({url, body: JSON.parse(init.body)}); return reply;}, getWindow: () => window, showMain: () => {}, waitPage: 'signin.html'});
  return {flow, opened, loaded, files, calls};
}
const code = 'A'.repeat(43);

test('first launch sends Pacifica sign-in to the browser with only a hash of the verifier', async () => {
  const {flow, opened, files} = harness();
  assert.equal(flow.intercept('https://pacificacrm.com/login?redirect_url=x'), true);
  await new Promise(r => setTimeout(r, 0));
  const challenge = new URL(opened[0]).searchParams.get('challenge');
  assert.match(opened[0], /^https:\/\/pacificacrm\.com\/desktop\/sign-in\?challenge=/);
  assert.match(challenge, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(files[0].state, 'browser');
});

test('the code from the browser is traded with the verifier and the ticket stays in the fragment', async () => {
  const {flow, opened, loaded, calls} = harness();
  flow.intercept('https://pacificacrm.com/login');
  await new Promise(r => setTimeout(r, 0));
  const challenge = new URL(opened[0]).searchParams.get('challenge');
  await flow.handleUrl('pacifica://signed-in?code=' + code);
  assert.equal(calls[0].url, 'https://pacificacrm.com/api/desktop/sign-in');
  assert.equal(createHash('sha256').update(calls[0].body.verifier).digest('base64url'), challenge);
  assert.deepEqual(loaded, ['https://pacificacrm.com/desktop/ticket#t=tkt_1']);
  await flow.handleUrl('pacifica://signed-in?code=' + code);
  assert.equal(calls.length, 1, 'a verifier is used once');
});

test('a code the app did not ask for is ignored', async () => {
  const {flow, calls, files} = harness();
  await flow.handleUrl('pacifica://signed-in?code=' + code);
  assert.equal(calls.length, 0);
  assert.equal(files[0].state, 'ready');
});

test('after signing out the app waits for a click, and "sign in here" stays in the app', async () => {
  const {flow, opened, files} = harness();
  flow.loaded('https://pacificacrm.com/dashboard?desktop=1');
  assert.equal(flow.intercept('https://pacificacrm.com/login'), true);
  assert.equal(opened.length, 0);
  assert.equal(files[0].state, 'ready');
  assert.equal(flow.intercept('https://pacificacrm.com/login?desktop=inapp'), false);
  assert.equal(flow.intercept('https://pacificacrm.com/login#/factor-one'), false);
  assert.equal(flow.intercept('https://pacificacrm.com/dashboard'), false);
});

test('only Pacifica dashboard pages open in the browser, and protocol URLs are found in argv', async () => {
  const {flow, opened} = harness();
  assert.equal(await flow.openInBrowser('https://evil.example/dashboard'), false);
  assert.equal(await flow.openInBrowser('https://pacificacrm.com/api/x'), false);
  assert.equal(await flow.openInBrowser('https://pacificacrm.com/dashboard?connect=google'), true);
  assert.deepEqual(opened, ['https://pacificacrm.com/dashboard?connect=google']);
  assert.equal(protocolUrlFrom(['app.exe', '--x', 'pacifica://signed-in?code=1']), 'pacifica://signed-in?code=1');
});
