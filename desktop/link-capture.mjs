import fs from "node:fs";
import path from "node:path";
import {createHash} from "node:crypto";
import {spawn as nodeSpawn} from "node:child_process";
import {lookup as nodeLookup} from "node:dns/promises";
import {gunzipSync} from "node:zlib";

/* "Learn from links" on the owner's PC. A video link becomes a file in Videos\Cove Videos plus a transcript, all on
 * this computer; the page gets the title, the words and the file name, and Cove does the learning.
 *
 * - Only public links: no cookies, no sign-ins, nothing from the owner's browser. Sites that need an account say so.
 * - The tools are fetched once from their own projects' releases: yt-dlp (kept fresh, because video sites change
 *   weekly), ffmpeg and whisper.cpp with the small multilingual model (pinned by hash).
 * - Captions written by the video's author or site are used when there are any; otherwise Whisper listens locally.
 * - One link at a time. The page never gets a path, and can only open media and notes inside this folder. */

const MB = 1024 * 1024;
const YTDLP = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/";
const TOOLS = {
  ffmpeg: {url: "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-win32-x64.gz",
    sha256: "8883a3dffbd0a16cf4ef95206ea05283f78908dbfb118f73c83f4951dcc06d77"},
  whisper: {url: "https://github.com/ggml-org/whisper.cpp/releases/download/v1.8.3/whisper-bin-x64.zip",
    sha256: "d824b1e37599f882b396e73f1ee0bfd5d0529f700314c48311dcbd00b803321d"},
  model: {url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin",
    sha256: "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb"},
};
const REFRESH_MS = 7 * 86_400_000;
const MAX_ITEMS = 5;
const MAX_SECONDS = 4 * 3600;
const MAX_TEXT = 160_000;
const OPENABLE = /\.(mp4|m4v|mov|mkv|webm|m4a|mp3|opus|ogg|md)$/i;
const MEDIA = /\.(mp4|m4v|mov|mkv|webm|m4a|mp3|opus|ogg)$/i;

export class LinkError extends Error {}

function privateAddress(ip) {
  const v4 = String(ip).toLowerCase().replace(/^::ffff:/, "");
  if (/^\d+\.\d+\.\d+\.\d+$/.test(v4)) {
    const [a, b] = v4.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 198 && (b === 18 || b === 19));
  }
  return v4 === "::" || v4 === "::1" || /^(f[cd]|fe[89ab]|ff)/.test(v4) || /^::ffff:/i.test(String(ip));
}

/** A public http(s) address, or an error. Links to this computer or the home network are refused. */
export async function publicLink(value, lookup = nodeLookup) {
  let url;
  try { url = new URL(String(value || "")); } catch { throw new LinkError("That isn’t a complete web address."); }
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.href.length > 2048) throw new LinkError("Cove only reads normal web links.");
  const blocked = () => new LinkError("That link points to a private network, so Cove didn’t open it.");
  if (/^(localhost|.*\.(local|localhost|internal|lan|home|arpa))$/.test(host) || (!host.includes(".") && !host.includes(":"))) throw blocked();
  let addresses;
  try { addresses = await lookup(host, {all: true}); } catch { throw new LinkError("That website couldn’t be found. Check the link."); }
  if (!addresses.length || addresses.some(item => privateAddress(item.address))) throw blocked();
  return url.href;
}

/** yt-dlp's message in plain words. */
export function friendlyError(output) {
  const text = String(output || ""), low = text.toLowerCase();
  if (/no video (in|could be found|formats)|there is no video|unsupported url/.test(low)) return "There’s no video at that link.";
  if (/sign in to confirm|not a bot/.test(low)) return "The site asked for proof that a person is watching, so the video couldn’t be downloaded right now. Try again later.";
  if (/\[vimeo\].*(logged-in|403)/.test(low)) return "Vimeo only lets signed-in accounts download its videos, so Cove can’t save that one.";
  if (/log(ged)?[ -]?in|sign(ed)?[ -]?in|cookies|private|account|subscriber|members-only|empty media response/.test(low)) return "That video needs a signed-in account. Cove only downloads public videos.";
  if (/drm/.test(low)) return "That video is copy-protected (DRM), so it can’t be downloaded.";
  if (/geo|not available (in|from) your (country|location)/.test(low)) return "That video isn’t available in your country.";
  if (/larger than max|max-filesize/.test(low)) return "That video is over 2 GB, so Cove skipped it.";
  if (/404|not found|unavailable|removed|deleted/.test(low)) return "That video was removed or the link is wrong.";
  if (/429|too many requests|rate.?limit/.test(low)) return "The site is limiting downloads right now. Try again in a few minutes.";
  if (/timed? ?out|unable to connect|getaddrinfo|network|connection/.test(low)) return "The site didn’t answer. Check the internet connection and try again.";
  return "That video couldn’t be downloaded.";
}

const stamp = seconds => {
  const total = Math.max(0, Math.floor(seconds)), h = Math.floor(total / 3600), m = Math.floor(total / 60) % 60, s = total % 60;
  return (h ? h + ":" + String(m).padStart(2, "0") : String(m)) + ":" + String(s).padStart(2, "0");
};
const entities = {amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " "};
const tidy = text => String(text || "").replace(/<[^>]*>/g, "").replace(/&(#\d+|[a-z]+);/gi, (all, name) => name[0] === "#" ? String.fromCodePoint(Math.min(0x10ffff, Number(name.slice(1)))) : entities[name.toLowerCase()] ?? all)
  .replace(/\s+/g, " ").trim();

/** WebVTT captions as [{at, text}]. Auto captions repeat each line while it scrolls; every line is kept once. */
export function parseVtt(vtt) {
  const lines = [];
  let at = 0, last = "";
  for (const raw of String(vtt || "").split(/\r?\n/)) {
    const time = raw.match(/^\s*(?:(\d+):)?(\d\d):(\d\d)[.,]\d+\s*-->/);
    if (time) { at = Number(time[1] || 0) * 3600 + Number(time[2]) * 60 + Number(time[3]); continue; }
    if (/^(WEBVTT|NOTE|STYLE|Kind:|Language:|X-TIMESTAMP)/i.test(raw) || /^\d+$/.test(raw.trim())) continue;
    const text = tidy(raw);
    if (!text || text === last || /^[\[(♪].*[\])♪]$/.test(text)) continue;
    last = text; lines.push({at, text});
  }
  return lines;
}

/** whisper.cpp's JSON as [{at, text}], without sound labels like [Music]. */
export function parseWhisper(json) {
  let last = "";
  return (Array.isArray(json?.transcription) ? json.transcription : []).flatMap(part => {
    const text = tidy(part?.text);
    if (!text || text === last || /^[\[(♪*].*[\])♪*]$/.test(text)) return [];
    last = text;
    return [{at: Number(part?.offsets?.from || 0) / 1000, text}];
  });
}

/** Lines joined into short paragraphs with a time in front, about every 45 seconds. */
export function transcriptText(lines) {
  const out = [];
  let from = -Infinity;
  for (const line of lines) {
    if (line.at - from >= 45 || !out.length) { from = line.at; out.push(`[${stamp(line.at)}] ${line.text}`); }
    else out[out.length - 1] += " " + line.text;
  }
  return out.join("\n");
}

/** The best caption track: what the author wrote first, then the site's own captions in the spoken language. */
export function captionTrack(info) {
  const spoken = String(info?.language || "").toLowerCase();
  const pick = (tracks, automatic) => {
    const names = Object.keys(tracks || {}).filter(name => name !== "live_chat" && Array.isArray(tracks[name]));
    const base = spoken.split("-")[0];
    const wanted = automatic ? [names.find(name => /-orig$/.test(name)), spoken && names.find(name => name.toLowerCase() === spoken)]
      : [spoken && names.find(name => name.toLowerCase() === spoken), base && names.find(name => name.toLowerCase().startsWith(base)), !base && (names.find(name => /^en/.test(name)) || names[0])];
    const name = wanted.find(Boolean);
    const format = name && tracks[name].find(item => item?.ext === "vtt" && /^https:\/\//.test(item.url || ""));
    return format ? {language: name.replace(/-orig$/, ""), url: format.url} : null;
  };
  return pick(info?.subtitles, false) || pick(info?.automatic_captions, true);
}

function runProgram(spawn, file, args, {env, signal, timeout = 60_000, onLine = () => {}, limit = 64 * MB} = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, {windowsHide: true, env, stdio: ["ignore", "pipe", "pipe"]});
    let out = "", err = "", size = 0, line = "", reason = "";
    const kill = why => { reason ||= why; try { if (process.platform === "win32" && child.pid) nodeSpawn("taskkill", ["/T", "/F", "/PID", String(child.pid)], {windowsHide: true, stdio: "ignore"}); else child.kill("SIGKILL"); } catch { /* already gone */ } };
    const timer = setTimeout(() => kill("timeout"), timeout);
    const stop = () => kill("stopped");
    if (signal?.aborted) stop(); else signal?.addEventListener("abort", stop, {once: true});
    child.stdout.setEncoding("utf8"); child.stderr.setEncoding("utf8");
    child.stdout.on("data", chunk => {
      size += chunk.length; if (size > limit) return kill("too much output");
      out += chunk; line += chunk;
      const parts = line.split(/[\r\n]+/); line = parts.pop(); parts.forEach(onLine);
    });
    child.stderr.on("data", chunk => { err = (err + chunk).slice(-20_000); });
    const finish = (error, code) => {
      clearTimeout(timer); signal?.removeEventListener("abort", stop);
      if (reason === "stopped") reject(new LinkError("Stopped."));
      else if (reason === "timeout") reject(new LinkError("That took too long, so Cove stopped."));
      else if (error || reason) reject(error || new LinkError("That link sent back too much."));
      else resolve({code, out, err});
    };
    child.on("error", error => finish(error));
    child.on("close", code => finish(null, code));
  });
}

/** The programs that download, convert and listen. Fetched on first use, checked by hash, kept in one folder. */
export function createLinkTools({dir, fetch: get = globalThis.fetch, spawn = nodeSpawn, tar = "tar", now = Date.now}) {
  const at = (...parts) => path.join(dir, ...parts);
  const hash = file => new Promise((resolve, reject) => { const sum = createHash("sha256"); fs.createReadStream(file).on("data", part => sum.update(part)).on("error", reject).on("end", () => resolve(sum.digest("hex"))); });
  async function download(url, target, sha256, {signal, onPercent = () => {}} = {}) {
    const response = await get(url, {signal, redirect: "follow"});
    if (!response.ok || !response.body) throw new LinkError("A tool Cove needs couldn’t be downloaded. Check the internet connection and try again.");
    fs.mkdirSync(path.dirname(target), {recursive: true});
    const part = target + ".part", total = Number(response.headers.get("content-length")) || 0, handle = await fs.promises.open(part, "w");
    let done = 0;
    try { for await (const chunk of response.body) { await handle.write(chunk); done += chunk.length; if (total) onPercent(Math.floor(done / total * 100)); } }
    finally { await handle.close(); }
    if (await hash(part) !== sha256) { fs.rmSync(part, {force: true}); throw new LinkError("A tool Cove downloaded didn’t match its published fingerprint, so it wasn’t used."); }
    return part;
  }
  async function downloader({force = false, signal, say = () => {}} = {}) {
    const file = at("yt-dlp.exe"), have = fs.existsSync(file);
    if (have && !force && now() - fs.statSync(file).mtimeMs < REFRESH_MS) return file;
    try {
      say(have ? "Updating the video downloader…" : "Getting the video downloader (first time only)…");
      const list = await get(YTDLP + "SHA2-256SUMS", {signal, redirect: "follow"});
      const sha256 = list.ok ? (await list.text()).match(/^([0-9a-f]{64})\s+\*?yt-dlp\.exe\s*$/m)?.[1] : "";
      if (!sha256) throw new LinkError("The video downloader isn’t available right now. Try again later.");
      if (have && await hash(file) === sha256) { fs.utimesSync(file, new Date(now()), new Date(now())); return file; }
      fs.renameSync(await download(YTDLP + "yt-dlp.exe", file, sha256, {signal}), file);
      fs.utimesSync(file, new Date(now()), new Date(now()));
    } catch (error) { if (!have || signal?.aborted) throw error; /* offline or busy: the installed one still works */ }
    return file;
  }
  async function converter({signal, say = () => {}} = {}) {
    const file = at("ffmpeg.exe");
    if (fs.existsSync(file)) return file;
    say("Getting the video converter (first time only)…");
    const part = await download(TOOLS.ffmpeg.url, file, TOOLS.ffmpeg.sha256, {signal});
    fs.writeFileSync(file + ".tmp", gunzipSync(fs.readFileSync(part)), {mode: 0o755});
    fs.renameSync(file + ".tmp", file); fs.rmSync(part, {force: true});
    return file;
  }
  async function listener({signal, say = () => {}} = {}) {
    const model = at("ggml-small-q5_1.bin"), program = at("whisper", "Release", "whisper-cli.exe");
    if (!fs.existsSync(program)) {
      say("Getting the transcriber (first time only)…");
      const part = await download(TOOLS.whisper.url, at("whisper.zip"), TOOLS.whisper.sha256, {signal});
      fs.mkdirSync(at("whisper"), {recursive: true});
      const {code} = await runProgram(spawn, tar, ["-xf", part, "-C", at("whisper")], {signal});
      fs.rmSync(part, {force: true});
      if (code !== 0 || !fs.existsSync(program)) { fs.rmSync(at("whisper"), {recursive: true, force: true}); throw new LinkError("The transcriber couldn’t be set up on this PC."); }
    }
    if (!fs.existsSync(model)) fs.renameSync(await download(TOOLS.model.url, model, TOOLS.model.sha256, {signal, onPercent: percent => say(`Getting the speech model (first time only)… ${percent}%`)}), model);
    return {program, model};
  }
  return {downloader, converter, listener};
}

export function createLinkCapture({videosDir, toolsDir, nodePath = process.execPath, tools, fetch: get = globalThis.fetch, spawn = nodeSpawn, lookup = nodeLookup,
  render, openPath, showItemInFolder, onProgress = () => {}, env = process.env}) {
  const kit = tools || createLinkTools({dir: toolsDir, fetch: get, spawn});
  // yt-dlp solves YouTube's player script with a JavaScript runtime; Pacifica's own program can act as Node for it.
  const programEnv = {...env, ELECTRON_RUN_AS_NODE: "1", PYTHONIOENCODING: "utf-8"};
  let queue = Promise.resolve();
  const waiting = new Set();

  /** One link at a time; Stop cancels the running one and everything waiting. */
  function enqueue(work) {
    const control = new AbortController();
    const mine = queue.then(async () => { if (control.signal.aborted) throw new LinkError("Stopped."); return work(control.signal); });
    waiting.add(control);
    const done = mine.finally(() => waiting.delete(control));
    queue = done.catch(() => undefined);
    return done;
  }
  const stop = () => { for (const control of waiting) control.abort(); };

  async function transcribe(file, {signal, say}) {
    const ffmpeg = await kit.converter({signal, say}), base = path.join(toolsDir, "listen-" + process.pid), wav = base + ".wav", json = base + ".json";
    try {
      const audio = await runProgram(spawn, ffmpeg, ["-nostdin", "-y", "-v", "error", "-i", file, "-map", "0:a:0", "-t", String(MAX_SECONDS), "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wav], {signal, timeout: 15 * 60_000});
      if (audio.code !== 0 && /matches no streams/i.test(audio.err)) return {lines: [], language: ""}; // a video without sound
      if (audio.code !== 0 || !fs.existsSync(wav)) throw new LinkError("The video is saved, but its sound couldn’t be read.");
      const {program, model} = await kit.listener({signal, say});
      say("Listening to it and writing down the words…");
      const heard = await runProgram(spawn, program, ["-m", model, "-f", wav, "-l", "auto", "-t", "6", "-sns", "-oj", "-of", base, "-np"], {signal, timeout: 90 * 60_000});
      if (heard.code !== 0 || !fs.existsSync(json)) throw new LinkError("The video is saved, but the words couldn’t be transcribed on this PC.");
      const result = JSON.parse(fs.readFileSync(json, "utf8"));
      return {lines: parseWhisper(result), language: String(result?.result?.language || "")};
    } finally { fs.rmSync(wav, {force: true}); fs.rmSync(json, {force: true}); }
  }

  async function captions(info, signal) {
    const track = captionTrack(info);
    if (!track) return null;
    try {
      const response = await get(track.url, {signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)])});
      const lines = response.ok ? parseVtt((await response.text()).slice(0, 8 * MB)) : [];
      return lines.reduce((sum, line) => sum + line.text.length, 0) >= 40 ? {lines, language: track.language} : null;
    } catch { if (signal.aborted) throw new LinkError("Stopped."); return null; }
  }

  async function video(value) {
    let url;
    try { url = await publicLink(value, lookup); } catch (error) { return {ok: false, error: error.message}; }
    return enqueue(async signal => {
      const say = text => onProgress({url: value, text});
      const common = ["--ignore-config", "--no-playlist", "--playlist-items", "1:" + MAX_ITEMS, "--no-warnings", "--encoding", "utf-8", "--socket-timeout", "20", "--retries", "3", "--js-runtimes", "node:" + nodePath];
      const look = async force => {
        const program = await kit.downloader({force, signal, say});
        say("Looking at the video…");
        const {code, out, err} = await runProgram(spawn, program, [...common, "-J", "--", url], {env: programEnv, signal, timeout: 120_000});
        try { if (code === 0) return {program, info: JSON.parse(out)}; } catch { /* handled below */ }
        return {program, error: err};
      };
      let found = await look(false);
      // Sites change often: a failure that isn't about access gets one try with the newest downloader.
      if (!found.info && !/no video|unsupported url|private|drm|log(ged)?[ -]?in/i.test(found.error || "")) found = await look(true);
      if (!found.info) throw new LinkError(friendlyError(found.error));
      const {program, info} = found, items = (info._type === "playlist" ? (info.entries || []).filter(Boolean) : [info]).slice(0, MAX_ITEMS);
      if (!items.length) throw new LinkError("There’s no video at that link.");
      if (items.some(item => item.is_live)) throw new LinkError("That’s a live stream. Send the link again when it’s over.");
      const ffmpeg = await kit.converter({signal, say});
      fs.mkdirSync(videosDir, {recursive: true});
      const files = [];
      // Instagram calls every reel "Video by <name>": the start of its caption makes a better name.
      const plain = item => /^video by /i.test(item.title || "") && tidy(item.description);
      const name = items.every(plain) ? "%(uploader,channel|Video)s - %(description).70B [%(id)s].%(ext)s" : "%(title).80B [%(id)s].%(ext)s";
      let shown = -10;
      say("Downloading the video…");
      const got = await runProgram(spawn, program, [...common, "-P", videosDir, "-o", name, "--windows-filenames", "--no-mtime", "--ffmpeg-location", ffmpeg,
        "-S", "res:1080,vcodec:h264,ext:mp4:m4a", "--merge-output-format", "mp4", "--max-filesize", "2G", "--no-simulate", "--newline", "--progress",
        "--progress-template", "download:COVE-PROGRESS %(progress._percent_str)s", "--print", "after_move:COVE-FILE %(filepath)s", "--", url],
      {env: programEnv, signal, timeout: 45 * 60_000, onLine: line => {
        const file = line.match(/^COVE-FILE (.+)$/)?.[1];
        if (file) files.push(path.basename(file));
        const percent = Number(line.match(/COVE-PROGRESS\s+([\d.]+)%/)?.[1]);
        if (percent - shown >= 10 || percent < shown) { shown = percent; say(`Downloading the video… ${Math.round(percent)}%`); }
      }});
      const saved = [...new Set(files)].filter(name => MEDIA.test(name) && fs.existsSync(path.join(videosDir, name)));
      if (!saved.length) throw new LinkError(friendlyError(got.err || (got.code === 0 ? "larger than max-filesize" : "")));
      const parts = [];
      let language = "", source = "", problem = "";
      for (const [index, name] of saved.entries()) {
        let words = saved.length === items.length ? await captions(items[index], signal) : null;
        if (words) source ||= "captions";
        else try { words = await transcribe(path.join(videosDir, name), {signal, say}); if (words.lines.length) source ||= "whisper"; }
        catch (error) { if (signal.aborted) throw error; problem = error instanceof LinkError ? error.message : "The video is saved, but the words couldn’t be transcribed on this PC."; continue; }
        language ||= words.language;
        const text = transcriptText(words.lines);
        if (text) parts.push(saved.length > 1 ? `Video ${index + 1}\n${text}` : text);
      }
      const first = items[0], full = parts.join("\n\n");
      return {ok: true, url, title: tidy(plain(first) || info.title || first.title).slice(0, plain(first) ? 90 : 200), by: tidy(first.uploader || first.channel || info.uploader).slice(0, 120),
        site: String(first.extractor_key || info.extractor_key || "").slice(0, 40), seconds: Math.round(items.reduce((sum, item) => sum + (Number(item.duration) || 0), 0)),
        caption: String(first.description || info.description || "").replace(/\u0000/g, "").trim().slice(0, 6000),
        text: full.slice(0, MAX_TEXT), cut: full.length > MAX_TEXT, language: language.slice(0, 12), source, problem, files: saved,
        more: Number(info.playlist_count || 0) > saved.length ? Number(info.playlist_count) : 0};
    }).catch(error => ({ok: false, error: error instanceof LinkError ? error.message : "That video couldn’t be saved on this PC."}));
  }

  /** The words on a page that only shows its text in a real browser. */
  async function page(value) {
    try {
      const url = await publicLink(value, lookup);
      if (!render) throw new LinkError("This version of Pacifica can’t open that page.");
      return await enqueue(async signal => {
        onProgress({url: value, text: "Opening the page…"});
        const {title, text} = await render(url, signal);
        return {ok: true, url, title: tidy(title).slice(0, 200), text: String(text || "").replace(/\n{3,}/g, "\n\n").trim().slice(0, MAX_TEXT)};
      });
    } catch (error) { return {ok: false, error: error instanceof LinkError ? error.message : "That page couldn’t be opened."}; }
  }

  // Only plain names of media and notes inside the folder; never a path from the page.
  const inside = name => {
    const file = path.join(videosDir, String(name || ""));
    return typeof name === "string" && name && path.basename(name) === name && !/[\\/:]/.test(name) && OPENABLE.test(name) && fs.existsSync(file) ? file : "";
  };
  const noteFile = name => inside(name) && MEDIA.test(name) ? path.join(videosDir, name.replace(/\.[^.]+$/, "") + ".md") : "";
  /** Cove's notes and the transcript, as a text file next to the video. */
  function saveNote(name, markdown) {
    const file = noteFile(name);
    if (!file || typeof markdown !== "string" || !markdown.trim()) return {ok: false};
    fs.writeFileSync(file, markdown.slice(0, 400_000), "utf8");
    return {ok: true};
  }
  function readNote(name) {
    const file = noteFile(name);
    try { return file ? fs.readFileSync(file, "utf8").slice(0, 400_000) : ""; } catch { return ""; }
  }
  async function open(name, reveal = false) {
    const file = inside(name);
    if (!file) return {ok: false, error: "That video isn’t in Cove Videos anymore."};
    if (reveal) { showItemInFolder(file); return {ok: true}; }
    return await openPath(file) ? {ok: false, error: "Windows couldn’t open that video."} : {ok: true};
  }
  async function openFolder() {
    fs.mkdirSync(videosDir, {recursive: true});
    return {ok: !(await openPath(videosDir))};
  }
  return {video, page, saveNote, readNote, open, openFolder, stop};
}
