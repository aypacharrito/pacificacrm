import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {approvalDialog, createAllowedApps, createAppControl, locateAppsHelper} from '../desktop/app-control.mjs';
import {lightItems, wantsApp} from '../app/lib/app-control.ts';
import {runBrowserLoop} from '../app/lib/browser-extension.ts';

/** A stand-in for pacifica-apps.exe that speaks the same line protocol. */
function helper(answer) {
  const calls = [], children = [];
  const spawn = (_exe, args) => {
    const child = new EventEmitter();
    child.args = args; child.killed = false;
    child.stdout = new EventEmitter(); child.stdout.setEncoding = () => {};
    child.kill = () => { child.killed = true; };
    child.stdin = {on() {}, write(line) {
      const {id, method, params} = JSON.parse(line);
      const reply = result => queueMicrotask(() => child.stdout.emit('data', JSON.stringify({jsonrpc: '2.0', id, result}) + '\n'));
      if (method === 'initialize') return reply({});
      if (method === 'tools/list') return reply({tools: ['use_app', 'click', 'finish_job'].map(name => ({name, inputSchema: {type: 'object', properties: {}, required: name === 'finish_job' ? [] : ['operation']}}))});
      calls.push(params);
      const result = answer(params);
      if (result) reply(result);
    }};
    children.push(child);
    return child;
  };
  return {spawn, calls, children};
}
const ok = value => ({structuredContent: value});
const needs = (kind, id = 'k1') => ({isError: true, structuredContent: {needsApproval: {id, kind, app: 'Excel', action: kind === 'app' ? 'Use Excel' : 'Press "Save"'}}});
const noApps = {has: () => false, add() {}};

test('David is asked in the desktop app, and only his yes reaches the helper', async () => {
  const fake = helper(params => params.name === 'click' && !params._meta ? needs('commit') : ok({app: 'Excel', did: 'x'}));
  let say = false; const asked = [];
  const control = createAppControl({locate: () => 'x.exe', spawn: fake.spawn, allowed: noApps, ask: async item => { asked.push(item.action); return {allow: say}; }});
  const no = await control.call('click', {element: 4, operation: 'model-chosen'});
  assert.equal(no.isError, true);
  assert.match(no.structuredContent.declined, /Save/);
  assert.equal(no.structuredContent.needsApproval, undefined, 'the page never sees an approval id');
  assert.equal(fake.calls.length, 1);
  say = true;
  await control.call('click', {element: 4});
  const [first, second] = fake.calls.slice(1);
  assert.deepEqual(second._meta, {'pacifica/approval': 'k1'});
  assert.equal(second.arguments.operation, first.arguments.operation, 'the approved step is the same step');
  assert.notEqual(fake.calls[0].arguments.operation, 'model-chosen');
  assert.equal(asked.length, 2);
  assert.ok(fake.children[0].args.includes('--host'));
  control.stop();
});

test('an app can be always allowed; something that commits never can', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cove-apps-')), 'apps.json');
  const fake = helper(params => params._meta ? ok({app: 'Excel'}) : needs(params.name === 'use_app' ? 'app' : 'commit'));
  let asked = 0;
  const control = createAppControl({locate: () => 'x.exe', spawn: fake.spawn, allowed: createAllowedApps(file), ask: async () => { asked++; return {allow: true, always: true}; }});
  await control.call('use_app', {}); await control.call('use_app', {});
  assert.equal(asked, 1);
  assert.equal(control.status().app, 'Excel');
  await control.call('click', {}); await control.call('click', {});
  assert.equal(asked, 3);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), ['Excel']);
  assert.equal(approvalDialog({kind: 'commit', app: 'Excel', action: 'Press "Save"'}).checkboxLabel, undefined);
  for (const kind of ['app', 'commit']) assert.equal(approvalDialog({kind, app: 'Excel', action: 'x'}).defaultId, 1, 'Enter alone never approves');
  control.stop();
});

test('Stop closes the helper, drops the step in progress and the ones waiting', async () => {
  const fake = helper(() => null);
  const jobs = [];
  const control = createAppControl({locate: () => 'x.exe', spawn: fake.spawn, allowed: noApps, ask: async () => ({allow: true}), onJob: name => jobs.push(name)});
  const running = control.call('click', {}), waiting = control.call('click', {});
  const results = Promise.allSettled([running, waiting]);
  await new Promise(resolve => setTimeout(resolve, 10));
  control.stop();
  assert.deepEqual((await results).map(item => item.reason?.message), ['David pressed Stop.', 'David pressed Stop.']);
  assert.equal(fake.children[0].killed, true);
  assert.equal(fake.calls.length, 1);
});

test('Stop while David is being asked cancels the step even if he then says yes', async () => {
  const fake = helper(() => needs('commit'));
  let answer;
  const control = createAppControl({locate: () => 'x.exe', spawn: fake.spawn, allowed: noApps, ask: () => new Promise(resolve => { answer = resolve; })});
  const step = control.call('click', {});
  const failed = assert.rejects(step, /Stop/);
  while (!answer) await new Promise(resolve => setTimeout(resolve, 2));
  control.stop(); answer({allow: true});
  await failed;
  assert.equal(fake.calls.length, 1);
});

test('the helper is found only on Windows and only when it is installed', () => {
  const at = {packaged: true, resourcesPath: '/r', dir: '/d'};
  assert.equal(locateAppsHelper({...at, platform: 'win32', exists: () => true}), path.join('/r', 'pacifica-apps.exe'));
  assert.equal(locateAppsHelper({...at, platform: 'win32', exists: () => false}), '');
  assert.equal(locateAppsHelper({...at, platform: 'darwin', exists: () => true}), '');
});

test('requests for another program, and requests that are not', () => {
  for (const text of ['Open Excel and add up column B', 'Type a note in Notepad.', 'use the QuickBooks app on my PC', 'open the Acme Rater app on my computer', 'switch to Outlook and read the top email'])
    assert.equal(wantsApp(text), true, text);
  for (const text of ['Draft a text to Ana about her renewal', 'What did the team say about pricing', 'In other words, summarize this lead', 'Export my contacts to an Excel file', 'Call Ana in the morning', 'Send Ana the word doc from yesterday'])
    assert.equal(wantsApp(text), false, text);
});

const reading = (id, window_id, extra = {}) => ({type: 'function_call_output', call_id: id, output: JSON.stringify({ok: true, result: {window_id, full: true, text: '<app_content>\n' + 'row '.repeat(400) + '</app_content>', ...extra}})});

test('only the newest full reading of a window is sent again', () => {
  const items = [reading('a', '0x1'), reading('b', '0x2'), reading('find', '0x1', {full: false}), reading('c', '0x1'), reading('later', '0x1', {full: false})];
  const light = lightItems(items);
  assert.deepEqual(light.map(item => item.output.length > 600), [false, true, false, true, true]);
  assert.equal(items[0].output.length > 600, true, 'the conversation itself is not changed');
});

test('an app job runs through the same loop with its own words', async () => {
  const said = [], sent = [];
  const replies = [{done: false, calls: [{callId: '1', name: 'use_app', arguments: '{"window_id":"0x1"}'}]}, {done: true, text: 'Done.'}];
  const outcome = await runBrowserLoop({prompt: 'x', approve: async () => false, onStatus: text => said.push(text), prepare: lightItems,
    words: {start: 'S', working: 'W', stopped: 'T', steps: {use_app: 'U'}},
    extension: {version: '', tools: async () => [], stop: async () => {}, call: async () => ({structuredContent: {did: 'Took Excel'}})},
    step: async payload => { sent.push(payload.items.length); return replies.shift(); }});
  assert.deepEqual(said, ['S', 'U', 'W']);
  assert.deepEqual(sent, [0, 2]);
  assert.deepEqual(outcome.did, ['Took Excel']);
});
