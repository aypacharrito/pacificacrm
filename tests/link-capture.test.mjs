import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {captionTrack, createLinkCapture, createLinkTools, friendlyError, parseVtt, parseWhisper, publicLink, transcriptText} from '../desktop/link-capture.mjs';

const pub = async () => [{address: '93.184.216.34'}];
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cove-links-'));

test('only public web links are opened', async () => {
  assert.equal(await publicLink('https://example.com/a', pub), 'https://example.com/a');
  for (const bad of ['file:///etc/passwd', 'https://u:p@example.com', 'http://localhost:3000', 'http://printer', 'nope']) await assert.rejects(publicLink(bad, pub), undefined, bad);
  for (const address of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '169.254.169.254', '::1', 'fd00::1', '::ffff:127.0.0.1']) await assert.rejects(publicLink('https://example.com', async () => [{address}]), /private network/, address);
});

test('captions and speech become one clean transcript with times', () => {
  const lines = parseVtt('WEBVTT\nKind: captions\n\n1\n00:00:01.000 --> 00:00:02.000\nHello <c>there</c>\n\n00:00:02.000 --> 00:00:03.000\nHello there\nfriend &amp; client\n\n00:01:05.000 --> 00:01:06.000\n[Music]\nNext part');
  assert.deepEqual(lines, [{at: 1, text: 'Hello there'}, {at: 2, text: 'friend & client'}, {at: 65, text: 'Next part'}]);
  assert.equal(transcriptText(lines), '[0:01] Hello there friend & client\n[1:05] Next part');
  assert.deepEqual(parseWhisper({transcription: [{offsets: {from: 1500}, text: ' Hola.'}, {offsets: {from: 2000}, text: ' [Music]'}]}), [{at: 1.5, text: 'Hola.'}]);
  const vtt = url => [{ext: 'vtt', url}];
  assert.equal(captionTrack({language: 'en', subtitles: {en: vtt('https://a/1')}, automatic_captions: {'en-orig': vtt('https://a/2')}}).url, 'https://a/1');
  assert.equal(captionTrack({language: 'es', automatic_captions: {en: vtt('https://a/t'), 'es-orig': vtt('https://a/2')}}).url, 'https://a/2', 'never a machine translation');
});

test('download problems are said plainly', () => {
  assert.match(friendlyError('ERROR: [instagram] login required, use --cookies'), /signed-in account/);
  assert.match(friendlyError('ERROR: [vimeo] 1: The web client only works when logged-in. Use --cookies'), /Vimeo only lets/);
  assert.match(friendlyError('ERROR: Unsupported URL: https://a.com'), /no video/);
  assert.match(friendlyError('HTTP Error 429: Too Many Requests'), /limiting/);
  assert.match(friendlyError('This video is DRM protected'), /copy-protected/);
});

/** Stands in for yt-dlp, ffmpeg and whisper. */
function programs(handlers) {
  const calls = [];
  const spawn = (file, args) => {
    const child = Object.assign(new EventEmitter(), {stdout: new PassThrough(), stderr: new PassThrough(), pid: undefined});
    child.kill = () => { child.stdout.end(); child.stderr.end(); setImmediate(() => child.emit('close', null)); };
    calls.push({file: path.basename(file), args});
    const outcome = handlers[path.basename(file)](args, child);
    if (outcome) setImmediate(() => { child.stderr.end(outcome.err || ''); child.stdout.end(outcome.out || ''); child.stdout.once('close', () => child.emit('close', outcome.code || 0)); child.stdout.resume(); });
    return child;
  };
  return {spawn, calls};
}
function setup({info = {title: 'My reel', id: '1', uploader: 'Sam', description: 'Caption'}, lookErr = '', ffmpeg = {}} = {}) {
  const root = temp(), videosDir = path.join(root, 'Cove Videos'), toolsDir = path.join(root, 'tools'), forced = [], opened = [];
  fs.mkdirSync(toolsDir);
  const value = (args, flag) => args[args.indexOf(flag) + 1];
  const {spawn, calls} = programs({
    'yt-dlp.exe': args => {
      if (args.includes('-J')) return lookErr ? {code: 1, err: lookErr} : {out: JSON.stringify(info)};
      const file = path.join(videosDir, 'My reel [1].mp4'); fs.writeFileSync(file, 'video');
      return {out: `COVE-PROGRESS  50.0%\nCOVE-FILE ${file}\n`};
    },
    'ffmpeg.exe': args => { if (!ffmpeg.code) fs.writeFileSync(args.at(-1), 'wav'); return ffmpeg; },
    'whisper-cli.exe': args => { fs.writeFileSync(value(args, '-of') + '.json', JSON.stringify({result: {language: 'en'}, transcription: [{offsets: {from: 0}, text: ' Ask one question.'}]})); return {}; },
  });
  const progress = [];
  const capture = createLinkCapture({videosDir, toolsDir, nodePath: '/app/pacifica.exe', spawn, lookup: pub, fetch: async () => new Response('', {status: 404}), onProgress: state => progress.push(state.text),
    openPath: async file => { opened.push(file); return ''; }, showItemInFolder: file => opened.push('show ' + file),
    tools: {downloader: async ({force}) => { forced.push(force); return '/t/yt-dlp.exe'; }, converter: async () => '/t/ffmpeg.exe', listener: async () => ({program: '/t/whisper-cli.exe', model: '/t/m.bin'})}});
  return {capture, calls, videosDir, toolsDir, forced, opened, progress};
}

test('a video is saved in Cove Videos and transcribed on the PC', async () => {
  const {capture, calls, videosDir, toolsDir, progress} = setup();
  const result = await capture.video('https://www.instagram.com/reel/1/');
  assert.deepEqual({ok: result.ok, title: result.title, by: result.by, caption: result.caption, text: result.text, source: result.source, files: result.files}, {ok: true, title: 'My reel', by: 'Sam', caption: 'Caption', text: '[0:00] Ask one question.', source: 'whisper', files: ['My reel [1].mp4']});
  assert.ok(progress.some(text => /50%/.test(text)));
  for (const call of calls.filter(item => item.file === 'yt-dlp.exe')) {
    assert.deepEqual(call.args.slice(-2), ['--', 'https://www.instagram.com/reel/1/'], 'a link can never be read as an option');
    assert.ok(call.args.includes('--ignore-config') && !call.args.some(arg => /cookies/.test(arg)));
  }
  assert.deepEqual(fs.readdirSync(toolsDir), [], 'temporary sound files are removed');
  assert.deepEqual(capture.saveNote('My reel [1].mp4', '# Notes'), {ok: true});
  assert.equal(capture.readNote('My reel [1].mp4'), '# Notes');
  assert.ok(fs.existsSync(path.join(videosDir, 'My reel [1].md')));
});

test('an Instagram reel is named after its caption, and a refused site is not tried twice', async () => {
  const reel = setup({info: {title: 'Video by sam', id: '1', uploader: 'Sam', description: 'Three ways to open a call\n#sales'}});
  assert.equal((await reel.capture.video('https://www.instagram.com/reel/1/')).title, 'Three ways to open a call #sales');
  assert.match(reel.calls.find(call => call.args.includes('-o')).args.join(' '), /%\(description\)/);
  const vimeo = setup({lookErr: 'ERROR: [vimeo] 1: The web client only works when logged-in.'});
  await vimeo.capture.video('https://vimeo.com/1'); assert.deepEqual(vimeo.forced, [false]);
});

test('a silent video and a broken one are told apart', async () => {
  assert.equal((await setup({ffmpeg: {code: 1, err: "Stream map '0:a:0' matches no streams."}}).capture.video('https://a.com/1')).problem, '');
  assert.match((await setup({ffmpeg: {code: 1, err: 'Invalid data found'}}).capture.video('https://a.com/1')).problem, /sound couldn’t be read/);
});

test('failures come back as an answer: private address, sign-in, live, and one retry with a fresh downloader', async () => {
  const lan = await setup().capture.video('http://localhost/x');
  assert.equal(lan.ok, false); assert.match(lan.error, /private network/);
  const locked = setup({lookErr: 'login required'});
  assert.match((await locked.capture.video('https://a.com/1')).error, /signed-in/); assert.deepEqual(locked.forced, [false]);
  const stale = setup({lookErr: 'HTTP Error 403'});
  await stale.capture.video('https://a.com/1'); assert.deepEqual(stale.forced, [false, true]);
  assert.match((await setup({info: {title: 'x', is_live: true}}).capture.video('https://a.com/1')).error, /live stream/);
});

test('the page can only open media inside the folder', async () => {
  const {capture, videosDir, opened} = setup();
  await capture.video('https://a.com/1');
  fs.writeFileSync(path.join(videosDir, 'bad.exe'), 'x'); fs.writeFileSync(path.join(videosDir, '..', 'outside.mp4'), 'x');
  for (const name of ['bad.exe', '../outside.mp4', '..\\outside.mp4', '', path.join(videosDir, 'My reel [1].mp4')]) assert.equal((await capture.open(name)).ok, false, name);
  assert.deepEqual(capture.saveNote('../outside.mp4', 'x'), {ok: false});
  assert.equal((await capture.open('My reel [1].mp4')).ok, true); await capture.open('My reel [1].mp4', true);
  assert.equal(opened.length, 2);
});

test('Stop ends the running link and the ones behind it', async () => {
  const root = temp();
  const {spawn} = programs({'yt-dlp.exe': () => null});
  const capture = createLinkCapture({videosDir: root, toolsDir: root, spawn, lookup: pub, tools: {downloader: async () => '/t/yt-dlp.exe'}});
  const both = [capture.video('https://a.com/1'), capture.video('https://a.com/2')];
  await new Promise(resolve => setTimeout(resolve, 30)); capture.stop();
  assert.deepEqual((await Promise.all(both)).map(result => result.error), ['Stopped.', 'Stopped.']);
});

test('a downloaded tool is used only when it matches its fingerprint', async () => {
  const dir = temp(), program = Buffer.from('program'), sum = createHash('sha256').update(program).digest('hex');
  let served = program;
  const get = async url => url.endsWith('SHA2-256SUMS') ? new Response(`${sum}  yt-dlp.exe\n`) : new Response(served);
  served = Buffer.from('tampered');
  await assert.rejects(createLinkTools({dir, fetch: get}).downloader(), /fingerprint/);
  assert.deepEqual(fs.readdirSync(dir), []);
  served = program;
  const file = await createLinkTools({dir, fetch: get}).downloader();
  assert.equal(fs.readFileSync(file, 'utf8'), 'program');
  await createLinkTools({dir, fetch: async () => { throw Error('offline'); }, now: () => Date.now() + 9 * 86_400_000}).downloader();
});
