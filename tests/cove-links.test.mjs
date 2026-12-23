import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanLink, cleanNote, describeNote, entryOf, isVideoLink, learnRequest, linksIn, matchResearch, mayBeVideo, noteMarkdown} from '../app/lib/cove-links.ts';
import {pageText, publicHost, readPage} from '../app/lib/cove-links-read.ts';
import {keepNote, learnLink, nextWaiting, saveToBedrock} from '../app/lib/cove-link-flow.ts';
import {trimEntries} from '../app/lib/cove-research-store.ts';

const id = n => 'n' + String(n).padStart(28, 'a');
const note = (n, extra = {}) => cleanNote({id: id(n), url: `https://example.com/${n}`, kind: 'video', status: 'ready', title: 'Note ' + n, summary: 'Summary', takeaways: ['One'], ideas: [], topics: [], hint: '', createdAt: n, updatedAt: n, ...extra});
const page = (body, head = '') => new Response(`<!doctype html><html><head><title>T</title>${head}</head><body>${body}</body></html>`, {headers: {'content-type': 'text/html; charset=utf-8'}});
const long = 'Useful sentence about follow up calls. '.repeat(30);

test('links are found, cleaned of trackers and kept in order', () => {
  assert.deepEqual(linksIn('see https://www.instagram.com/reel/ABC/?igsh=xyz, and (https://en.wikipedia.org/wiki/Foo_(bar)). youtu.be/abc123?si=1'),
    ['https://www.instagram.com/reel/ABC/', 'https://en.wikipedia.org/wiki/Foo_(bar)', 'https://youtu.be/abc123']);
  assert.equal(cleanLink('https://www.youtube.com/watch?v=abc&utm_source=x'), 'https://www.youtube.com/watch?v=abc');
  for (const bad of ['javascript:alert(1)', 'file:///c:/x', 'https://user:pw@example.com', 'https://localhost/x']) assert.equal(cleanLink(bad), '');
});

test('video links are recognised on the big sites, and mixed sites are checked', () => {
  for (const url of ['https://www.youtube.com/shorts/abc', 'https://youtu.be/abc', 'https://www.instagram.com/reel/A1/', 'https://www.instagram.com/name/reel/A1/', 'https://www.tiktok.com/@a/video/123', 'https://vm.tiktok.com/Zx/', 'https://vimeo.com/123', 'https://fb.watch/x/', 'https://www.facebook.com/share/r/abc/', 'https://a.com/clip.mp4']) assert.ok(isVideoLink(url), url);
  for (const url of ['https://www.youtube.com/@channel', 'https://www.instagram.com/name/', 'https://example.com/video-tips']) assert.ok(!isVideoLink(url), url);
  for (const url of ['https://x.com/a/status/1', 'https://www.instagram.com/p/AB/', 'https://old.reddit.com/r/a/1']) assert.ok(mayBeVideo(url), url);
});

test('Cove learns from a link on its own or with a question, and leaves other jobs alone', () => {
  const reel = 'https://www.instagram.com/reel/ABC/';
  for (const prompt of [reel, 'check this out ' + reel, 'Learn this ' + reel, 'transcribe and download ' + reel, 'open this and summarize it ' + reel, 'aprende de este video ' + reel])
    assert.equal(learnRequest(prompt)?.question.includes('http') ?? null, false, prompt);
  assert.equal(learnRequest(reel).question, '');
  assert.match(learnRequest('what script does he use for objections? ' + reel).question, /objections/);
  assert.ok(learnRequest('send me a summary of ' + reel));
  for (const prompt of ['text Ana this video ' + reel, 'remind me to watch ' + reel, 'add https://a.com/x to my sidebar', 'open https://a.com/x', 'sign in to https://a.com/x', 'don’t download ' + reel,
    'email https://a.com/x to Dan', 'quote Ana Ruiz from https://a.com/x', 'https://pacificacrm.com/dashboard', 'New person called. '.repeat(20) + reel, 'no link here'])
    assert.equal(learnRequest(prompt), null, prompt);
});

test('saved research is found by subject, not by one common word', () => {
  const rows = [
    note(1, {title: 'Handling price objections on cold calls', topics: ['objections', 'cold calling'], hint: 'Useful when a lead says it costs too much'}),
    note(2, {title: 'Editing reels in CapCut', topics: ['video editing'], hint: 'Useful when making reels'}),
    note(3, {title: 'Google review requests', topics: ['reviews'], hint: 'Useful after a sale', status: 'waiting'}),
  ].map(entryOf);
  assert.deepEqual(matchResearch(rows, 'Write a text that handles price objections').map(row => row.id), [id(1)]);
  assert.deepEqual(matchResearch(rows, 'Call Ana tomorrow about her policy'), []);
  assert.deepEqual(matchResearch(rows, 'help me with google reviews'), [], 'a link still waiting has nothing to use');
  assert.deepEqual(matchResearch(rows, 'What did you learn from that video?').map(row => row.id), [id(2), id(1)], 'newest first');
});

test('notes are cleaned: no paths, limits kept, nothing without a real link', () => {
  const clean = note(1, {files: ['Good [a1].mp4', '..\\evil.mp4', 'C:\\x.mp4', 'run.exe'], takeaways: Array(20).fill('x'.repeat(900))});
  assert.deepEqual(clean.files, ['Good [a1].mp4']);
  assert.equal(clean.takeaways.length, 8); assert.equal(clean.takeaways[0].length, 280);
  assert.equal(cleanNote({...clean, url: 'javascript:1'}), null);
  assert.equal(cleanNote({...clean, id: '../x'}), null);
  assert.match(describeNote(note(1, {caution: 'Sales pitch'}), 'He says X.'), /He says X\.[\s\S]*• One[\s\S]*Careful: Sales pitch/);
  assert.match(noteMarkdown(note(1), '[0:00] Hello'), /# Note 1[\s\S]*## Transcript\n\n\[0:00\] Hello/);
  const many = Array.from({length: 230}, (_, n) => entryOf(note(n + 1, n === 0 ? {status: 'waiting'} : {})));
  const kept = trimEntries(many);
  assert.equal(kept.length, 200); assert.ok(kept.some(row => row.id === id(1)), 'a waiting link is never dropped');
});

test('page text leaves out menus and scripts, even in broken HTML', () => {
  const text = pageText(`<body><nav>Menu</nav><script>evil()</script><article><h1>Title</h1><p>${long}</p><ul><li>Caf&eacute; &amp; tea &#8212; yes</li></ul></article><footer>Foot</footer><script>unclosed`);
  assert.match(text, /^Title\n/); assert.match(text, /• .*& tea — yes/); assert.doesNotMatch(text, /Menu|evil|Foot|unclosed/);
  const started = Date.now(); pageText('<script'.repeat(200_000)); assert.ok(Date.now() - started < 1500);
});

test('the server reads public pages only, checking every redirect', async () => {
  for (const host of ['localhost', '127.0.0.1', '10.0.0.1', '[::1]', 'printer.local', '127.0.0.1.nip.io', 'metadata.google.internal']) assert.ok(!publicHost(host), host);
  const seen = [];
  const hop = await readPage('https://a.com/x', async url => { seen.push(url); return new Response(null, {status: 302, headers: {location: 'http://169.254.169.254/latest'}}); });
  assert.equal(hop.kind, 'error'); assert.deepEqual(seen, ['https://a.com/x']);
  const read = await readPage('https://a.com/x', async () => page(`<article>${long}</article>`, '<meta property="og:title" content="Real &amp; title"><meta name="author" content="Sam">'));
  assert.equal(read.kind, 'page'); assert.equal(read.title, 'Real & title'); assert.equal(read.by, 'Sam');
  assert.equal((await readPage('https://a.com/x', async () => page('<div id=root></div>'))).kind, 'thin');
  assert.equal((await readPage('https://a.com/x', async () => new Response('no', {status: 403}))).kind, 'thin');
  assert.equal((await readPage('https://a.com/x', async () => page(long, '<meta property="og:type" content="video.other">'))).kind, 'video');
  assert.equal((await readPage('https://a.com/x', async () => new Response('x', {status: 404}))).kind, 'error');
  const pdf = await readPage('https://a.com/My%20file.pdf', async () => new Response('%PDF-1', {headers: {'content-type': 'application/pdf'}}));
  assert.equal(pdf.kind, 'pdf'); assert.equal(pdf.title, 'My file.pdf');
  let asked = '';
  await readPage('https://docs.google.com/document/d/abcdefghijklmnopqrstuvwxyz/edit', async url => { asked = url; return new Response('hello', {headers: {'content-type': 'text/plain'}}); });
  assert.equal(asked, 'https://docs.google.com/document/d/abcdefghijklmnopqrstuvwxyz/export?format=txt');
});

const video = {ok: true, url: 'u', title: 'Reel', by: 'Sam', seconds: 9, caption: 'cap', text: '[0:00] Hello', cut: false, source: 'whisper', problem: '', files: ['Reel [1].mp4'], more: 0};
const bridge = (over = {}) => ({video: async () => video, page: async () => ({ok: true, url: 'u', title: 'P', text: long}), saveNote: async () => ({ok: true}), readNote: async () => '', ...over});

test('on the PC a video is saved and its words are learned; without one it waits', async () => {
  const sent = [], post = async body => { sent.push(body); return body.captured ? {note: note(1), saved: true, answer: 'A'} : body.action === 'wait' ? {ok: true} : {needs: 'video'}; };
  const reel = 'https://www.instagram.com/reel/A1/';
  const done = await learnLink({url: reel, question: 'q', language: 'en', bridge: bridge(), post});
  assert.equal(done.note.id, id(1)); assert.deepEqual(done.files, video.files); assert.equal(sent.length, 1); assert.equal(sent[0].text, '[0:00] Hello');
  sent.length = 0;
  const waiting = await learnLink({url: reel, question: 'q', language: 'en', post});
  assert.equal(waiting.waiting, true); assert.deepEqual(sent.map(body => body.action), ['learn', 'wait']); assert.equal(sent[1].kind, 'video');
});

test('a post without a video is read as a page, and a saved video survives a learning problem', async () => {
  const none = bridge({video: async () => ({ok: false, error: 'There’s no video at that link.'})});
  const read = await learnLink({url: 'https://x.com/a/status/1', question: '', language: 'en', bridge: none, post: async body => body.captured ? {note: note(2), saved: true} : {needs: 'browser'}});
  assert.equal(read.note.id, id(2));
  const broken = await learnLink({url: 'https://youtu.be/abc', question: '', language: 'en', bridge: bridge(), post: async () => ({error: 'AI is busy.'})});
  assert.match(broken.error, /saved in Cove Videos.*AI is busy/); assert.deepEqual(broken.files, video.files);
  const locked = await learnLink({url: 'https://youtu.be/abc', question: '', language: 'en', bridge: bridge({video: async () => ({ok: false, error: 'That video needs a signed-in account.'})}), post: async () => assert.fail('nothing to learn')});
  assert.match(locked.error, /signed-in/);
});

test('notes go to Bedrock by themselves, in a folder the grant allows', async () => {
  const calls = [];
  const bedrock = {status: async () => ({installed: true, connected: true}), call: async (name, args) => { calls.push(args.folder); assert.equal(name, 'capture_source');
    return args.folder === 'Research' ? {isError: true, structuredContent: {error: {code: 'forbidden', message: 'no', hint: 'Use one of: Clients, Reels, Inbox'}}} : {structuredContent: {ok: true}}; }};
  assert.equal(await saveToBedrock(bedrock, note(1), 'words'), ''); assert.deepEqual(calls, ['Research', 'Reels']);
  assert.equal(await saveToBedrock(undefined, note(1), ''), 'off');
  assert.equal(await saveToBedrock({...bedrock, call: async () => ({isError: true, structuredContent: {error: {code: 'forbidden', message: 'Needs the “draft” permission.'}}})}, note(1), ''), 'Needs the “draft” permission.');
  const posts = [], files = [];
  await keepNote({outcome: {url: 'u', note: note(1, {files: ['Reel [1].mp4']}), transcript: 't', saved: true}, bridge: bridge({saveNote: async file => { files.push(file); return {ok: true}; }}), bedrock, post: async body => { posts.push(body); return {}; }});
  assert.deepEqual(files, ['Reel [1].mp4']); assert.deepEqual(posts, [{action: 'bedrock', id: id(1)}]);
});

test('the PC takes the oldest waiting link that nothing else is working on', () => {
  const rows = [note(3, {status: 'waiting'}), note(2, {status: 'waiting', claimedUntil: 500}), note(1)].map(entryOf);
  assert.equal(nextWaiting(rows, 100).id, id(3)); assert.equal(nextWaiting(rows, 600).id, id(2)); assert.equal(nextWaiting([], 1), undefined);
});
