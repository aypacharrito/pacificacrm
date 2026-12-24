import {isVideoLink, linkLabel, mayBeVideo, noteMarkdown, type ResearchEntry, type ResearchNote} from './cove-links';
import type {Star} from './stars';

/* The browser's side of "Learn from links": the PC saves the video and writes down the words, the server learns from
 * them, and the notes go next to the video and into Bedrock. No React here, so it can be tested on its own. */

type Video = {ok: true; url: string; title: string; by: string; seconds: number; caption: string; text: string; cut: boolean; source: string; problem: string; files: string[]; more: number};
type Failed = {ok: false; error: string};
export type LinksBridge = {
  video: (url: string) => Promise<Video | Failed>;
  page: (url: string) => Promise<{ok: true; url: string; title: string; text: string} | Failed>;
  saveNote: (file: string, markdown: string) => Promise<{ok: boolean}>;
  readNote: (file: string) => Promise<string>;
  open: (file: string) => Promise<{ok: boolean; error?: string}>;
  reveal: (file: string) => Promise<{ok: boolean; error?: string}>;
  openFolder: () => Promise<{ok: boolean}>;
  stop: () => Promise<unknown>;
  onProgress: (listener: (state: {url: string; text: string}) => void) => () => void;
};
export type BedrockCaller = {status: () => Promise<{installed: boolean; connected: boolean}>; call: (name: string, args: Record<string, unknown>) => Promise<{isError?: boolean; structuredContent?: unknown}>};
export type Post = (body: Record<string, unknown>) => Promise<Record<string, unknown> & {error?: string}>;

export type LinkOutcome = {url: string; note?: ResearchNote; answer: string; star: Star | null; saved: boolean; waiting: boolean; error: string; problem: string; transcript: string; files: string[]};

const noVideo = /There’s no video at that link/;

/** One link, start to finish. With no PC here, videos (and pages that need a browser) wait for it. */
export async function learnLink({url, question, language, bridge, post}: {url: string; question: string; language: string; bridge?: LinksBridge; post: Post}): Promise<LinkOutcome> {
  const none: LinkOutcome = {url, answer: '', star: null, saved: false, waiting: false, error: '', problem: '', transcript: '', files: []};
  const learned = (reply: Awaited<ReturnType<Post>>, extra: Partial<LinkOutcome> = {}): LinkOutcome => reply.note
    ? {...none, ...extra, note: reply.note as ResearchNote, answer: String(reply.answer || ''), star: reply.star as Star | null || null, saved: reply.saved === true}
    : {...none, ...extra, error: (extra.files?.length ? 'The video is saved in Cove Videos, but Cove couldn’t learn from it: ' : '') + (reply.error || 'Cove couldn’t learn from that link.')};
  let looked = false;
  const fromVideo = async (): Promise<LinkOutcome | null> => {
    looked = true;
    const video = await bridge!.video(url);
    if (!video.ok) return noVideo.test(video.error) ? null : {...none, error: video.error};
    const reply = await post({action: 'learn', captured: true, kind: 'video', url, question, language, title: video.title, by: video.by, caption: video.caption, text: video.text, files: video.files});
    const problem = [video.problem, video.cut ? 'It’s very long, so Cove learned from the first part of the transcript.' : '', video.more ? `That link has ${video.more} videos; Cove saved the first ${video.files.length}.` : ''].filter(Boolean).join(' ');
    return learned(reply, {problem, transcript: video.text, files: video.files});
  };
  if (bridge && mayBeVideo(url)) {
    const outcome = await fromVideo();
    if (outcome) return outcome;
    if (isVideoLink(url)) return {...none, error: 'There’s no video at that link.'};
  }
  const reply = await post({action: 'learn', url, question, language});
  if (reply.needs === 'video' && bridge && !looked) {
    const outcome = await fromVideo();
    if (outcome) return outcome;
  } else if (!reply.needs) return learned(reply);
  if (!bridge) {
    const kept = await post({action: 'wait', url, question, kind: reply.needs === 'video' ? 'video' : 'page'});
    return kept.error ? {...none, error: kept.error} : {...none, waiting: true};
  }
  const page = await bridge.page(url);
  if (!page.ok) return {...none, error: page.error};
  if (!page.text) return {...none, error: 'That page has no words Cove can read.'};
  return learned(await post({action: 'learn', captured: true, kind: 'page', url, question, language, title: page.title, text: page.text}), {transcript: page.text});
}

/* ---------- Bedrock ---------- */

type BedrockError = {error?: {code?: string; message?: string; hint?: string}};

/** Saves the note (with the transcript) in Bedrock as a draft. Returns '' when saved, 'off' when Bedrock isn't connected,
 *  otherwise the reason. A grant limited to some folders says which ones; the best match is used. */
export async function saveToBedrock(bedrock: BedrockCaller | undefined, note: ResearchNote, transcript: string): Promise<string> {
  const state = await bedrock?.status().catch(() => null);
  if (!bedrock || !state?.installed || !state.connected) return 'off';
  const save = async (folder: string) => {
    const result = await bedrock.call('capture_source', {title: note.title.slice(0, 200), folder, sources: [{kind: 'note', name: note.title.slice(0, 200), text: noteMarkdown(note, transcript).slice(0, 400_000), url: note.url}]});
    return result.isError ? (result.structuredContent as BedrockError | undefined)?.error || {message: 'Bedrock couldn’t save it.'} : null;
  };
  try {
    let error = await save('Research');
    const folders = error?.code === 'forbidden' && (error.hint || '').match(/Use one of:\s*(.+)$/)?.[1].split(',').map(name => name.trim()).filter(Boolean);
    if (folders && folders.length) error = await save(folders.find(name => /research|learn|reel|video/i.test(name)) || folders.find(name => /cove|inbox|note/i.test(name)) || folders[0]);
    return error ? error.message || 'Bedrock couldn’t save it.' : '';
  } catch (error) { return error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : 'Bedrock couldn’t save it.'; }
}

/** After learning: the text file beside the video, then Bedrock. */
export async function keepNote({outcome, bridge, bedrock, post}: {outcome: LinkOutcome; bridge?: LinksBridge; bedrock?: BedrockCaller; post: Post}): Promise<string> {
  const {note, transcript, saved} = outcome;
  if (!note) return 'off';
  if (note.files[0]) await bridge?.saveNote(note.files[0], noteMarkdown(note, transcript)).catch(() => undefined);
  if (note.bedrock) return '';
  const problem = await saveToBedrock(bedrock, note, transcript);
  if (!problem && saved) await post({action: 'bedrock', id: note.id});
  return problem;
}

/** The next link waiting for this PC that no other window is working on. */
export const nextWaiting = (entries: ResearchEntry[], now = Date.now()) =>
  [...entries].reverse().find(entry => entry.status === 'waiting' && entry.claimedUntil <= now);

/** What Cove says about a link that has no note. */
export function describeOutcome(outcome: LinkOutcome) {
  if (outcome.waiting) return `${linkLabel(outcome.url)}: saved for your PC. When Pacifica is open there, Cove downloads it, writes down the words and learns from it. You’ll see it in Follow-ups.`;
  return `${linkLabel(outcome.url)}: ${outcome.error}`;
}
