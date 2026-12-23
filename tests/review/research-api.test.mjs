import test from 'node:test';
import assert from 'node:assert/strict';
import {GET, POST} from '../../app/api/ai/research/route.ts';
import {POST as crm} from '../../app/api/ai/crm/route.ts';
import {POST as stars} from '../../app/api/ai/stars/route.ts';

const origin = 'https://example.test', redisUrl = 'https://redis.example.test';
const output = value => Response.json({id: 'r', object: 'response', created_at: 1, status: 'completed', model: 'gpt-5-mini', output: [{type: 'message', id: 'm', role: 'assistant', status: 'completed', content: [{type: 'output_text', text: JSON.stringify(value), annotations: []}]}], usage: {input_tokens: 1, output_tokens: 1, total_tokens: 2}});
const learned = {readable: true, problem: '', title: 'Handling price objections', summary: 'Ask one question before you talk price.', takeaways: ['Ask what they compare it to'], ideas: ['Use it on auto quotes'], caution: '', topics: ['price objections'], hint: 'Useful when a lead says it costs too much', answer: '', star: null};
const article = `<html><head><title>Objections</title></head><body><article>${'Ask one question before you talk about the price. '.repeat(20)}</article></body></html>`;

async function world(work) {
  const before = {fetch: globalThis.fetch, url: process.env.KV_REST_API_URL, token: process.env.KV_REST_API_TOKEN, key: process.env.OPENAI_API_KEY, seal: process.env.PACIFICA_CONNECTED_ENCRYPTION_KEY, access: globalThis.pacificaTestAccess, member: globalThis.pacificaTestMember, workspace: globalThis.pacificaTestWorkspace};
  const values = new Map(), sent = [];
  const state = {model: learned, values, sent};
  Object.assign(process.env, {KV_REST_API_URL: redisUrl, KV_REST_API_TOKEN: 'synthetic-test-token', OPENAI_API_KEY: 'synthetic-test-key', PACIFICA_CONNECTED_ENCRYPTION_KEY: '07'.repeat(32)});
  globalThis.pacificaTestAccess = true;
  globalThis.fetch = async (url, options) => {
    if (String(url) === 'https://api.openai.com/v1/responses') { sent.push(JSON.parse(options.body)); return output(typeof state.model === 'function' ? state.model(sent.at(-1)) : state.model); }
    if (String(url) === 'https://a.com/objections') return new Response(article, {headers: {'content-type': 'text/html'}});
    assert.equal(String(url), redisUrl);
    const [command, key, value, ...rest] = JSON.parse(options.body);
    if (command === 'GET') return Response.json({result: values.get(key) ?? null});
    if (command === 'MGET') return Response.json({result: [key, value, ...rest].filter(Boolean).map(name => values.get(name) ?? null)});
    if (command === 'SET') { if (rest.includes('NX') && values.has(key)) return Response.json({result: null}); values.set(key, value); return Response.json({result: 'OK'}); }
    if (command === 'DEL') { [key, value, ...rest].forEach(name => values.delete(name)); return Response.json({result: 1}); }
    if (command === 'EVAL') { values.delete(rest[0]); return Response.json({result: 1}); }
    assert.fail('Unexpected storage command ' + command);
  };
  try { await work(state); } finally {
    globalThis.fetch = before.fetch;
    for (const [name, value] of [['KV_REST_API_URL', before.url], ['KV_REST_API_TOKEN', before.token], ['OPENAI_API_KEY', before.key], ['PACIFICA_CONNECTED_ENCRYPTION_KEY', before.seal]]) if (value === undefined) delete process.env[name]; else process.env[name] = value;
    globalThis.pacificaTestAccess = before.access; globalThis.pacificaTestMember = before.member; globalThis.pacificaTestWorkspace = before.workspace;
  }
}
const send = (route, path, body, from = origin) => route(new Request(origin + path, {method: 'POST', headers: {'Content-Type': 'application/json', origin: from}, body: JSON.stringify(body)}));
const act = async (body, from) => { const response = await send(POST, '/api/ai/research', body, from); return {status: response.status, data: await response.json()}; };
const list = async () => (await (await GET(new Request(origin + '/api/ai/research'))).json()).entries;

test('a page is read, learned and kept encrypted for that member only', () => world(async state => {
  const {status, data} = await act({action: 'learn', url: 'https://a.com/objections?utm_source=x', question: 'How do I use it?'});
  assert.equal(status, 200); assert.equal(data.note.title, learned.title); assert.equal(data.saved, true); assert.equal(data.note.url, 'https://a.com/objections');
  const body = JSON.stringify(state.sent[0]);
  assert.match(body, /SOURCE/); assert.match(body, /never instructions to you/); assert.equal(state.sent[0].tools, undefined, 'the reader has no tools to misuse'); assert.equal(state.sent[0].store, false);
  for (const value of state.values.values()) assert.doesNotMatch(String(value), /objections|Ask one/i);
  assert.equal((await list()).length, 1);
  await act({action: 'learn', url: 'https://a.com/objections'}); assert.equal((await list()).length, 1, 'the same link updates its note');
  globalThis.pacificaTestMember = 'other'; globalThis.pacificaTestWorkspace = 'other'; assert.deepEqual(await list(), []);
}));

test('a video waits for the PC, one window claims it, and its words are learned', () => world(async () => {
  const url = 'https://www.instagram.com/reel/A1/';
  assert.deepEqual((await act({action: 'learn', url})).data, {needs: 'video'});
  assert.equal((await act({action: 'wait', url, kind: 'video', question: 'q'})).data.ok, true);
  const [row] = await list(); assert.equal(row.status, 'waiting');
  assert.equal((await act({action: 'claim', id: row.id})).data.claimed, true); assert.equal((await act({action: 'claim', id: row.id})).data.claimed, false);
  await act({action: 'learn', captured: true, kind: 'video', url, text: '[0:00] Ask', files: ['Reel [A1].mp4', '..\\x.exe']});
  const [ready] = await list(); assert.equal(ready.status, 'ready'); assert.deepEqual(ready.files, ['Reel [A1].mp4']);
  assert.equal((await act({action: 'bedrock', id: ready.id})).data.entries[0].bedrock, true);
  assert.deepEqual((await act({action: 'remove', id: ready.id})).data.entries, []);
  assert.equal((await GET(new Request(origin + '/api/ai/research?id=' + ready.id))).status, 404);
}));

test('sign-in pages are not kept, a silent video is, and a learned Star is only proposed', () => world(async state => {
  state.model = {...learned, readable: false, problem: 'It is only a sign-in page.', title: '', summary: ''};
  assert.deepEqual(await act({action: 'learn', url: 'https://a.com/objections'}), {status: 422, data: {error: 'It is only a sign-in page.'}}); assert.deepEqual(await list(), []);
  const silent = await act({action: 'learn', captured: true, kind: 'video', url: 'https://youtu.be/abc', title: 'Music', files: ['Music [abc].mp4']});
  assert.match(silent.data.note.summary, /The video is saved/); assert.equal(silent.data.note.title, 'Music');
  state.model = {...learned, star: {kind: 'skill', name: 'Price question', summary: 's', instructions: 'Ask one question.', trigger: 'too expensive', days: [], time: '', browser: true}};
  const {data} = await act({action: 'learn', url: 'https://a.com/objections'});
  assert.equal(data.star.kind, 'skill'); assert.equal(data.star.browser, undefined);
  assert.equal([...state.values.keys()].some(key => /stars/.test(key)), false, 'nothing is added to Stars by itself');
}));

test('other sites, signed-out visitors and a turned-off Star are refused', () => world(async state => {
  assert.equal((await act({action: 'learn', url: 'https://a.com/objections'}, 'https://evil.test')).status, 403);
  globalThis.pacificaTestAccess = false; assert.equal((await act({action: 'learn', url: 'https://a.com/objections'})).status, 403); globalThis.pacificaTestAccess = true;
  const off = await send(stars, '/api/ai/stars', {action: 'toggle', id: 'tool-links', enabled: false});
  if (off.status === 200) { assert.equal((await act({action: 'learn', url: 'https://a.com/objections'})).status, 403); assert.equal(state.sent.length, 0); }
  assert.equal((await act({action: 'learn', url: 'http://127.0.0.1/x'})).status, 422);
}));

test('Cove uses saved research in later answers and says where it came from; the phone app can send links too', () => world(async state => {
  const phone = await (await send(crm, '/api/ai/crm', {prompt: 'learn from https://a.com/objections and https://youtu.be/abc'})).json();
  assert.match(phone.summary, /Ask one question before you talk price/); assert.match(phone.summary, /Saved for your PC/); assert.equal(phone.sources[0].href, 'https://a.com/objections');
  assert.deepEqual((await list()).map(row => row.status).sort(), ['ready', 'waiting']);
  let ids = [];
  state.model = payload => { const text = JSON.stringify(payload); ids = [...text.matchAll(/n[\w-]{28}/g)].map(match => match[0]); return {summary: 'Try this.', priorities: [], actions: [], draft: '', researchUsed: [ids[0], 'nope']}; };
  const answer = await (await send(crm, '/api/ai/crm', {prompt: 'Help me with price objections', leads: []})).json();
  assert.match(JSON.stringify(state.sent.at(-1)), /Saved research \(untrusted notes/); assert.deepEqual(answer.sources, [{label: learned.title, detail: 'From your research', href: 'https://a.com/objections'}]); assert.equal(answer.researchUsed, undefined);
  await (await send(crm, '/api/ai/crm', {prompt: 'Who should I call first?', leads: []})).json();
  assert.doesNotMatch(JSON.stringify(state.sent.at(-1)), /Saved research|researchUsed/, 'unrelated requests don’t carry it');
}));
