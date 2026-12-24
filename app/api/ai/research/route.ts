import {accountAllows} from '../../../lib/account-access-policy';
import {aiConfigured} from '../../../lib/ai-provider';
import {getPacificaAccess} from '../../../lib/clerk-access';
import {learnFrom, learnFromLink, waitForPc} from '../../../lib/cove-learn';
import {cleanLink, researchId, RESEARCH_LIMITS, type ResearchEntry} from '../../../lib/cove-links';
import {changeResearch, readNotes, readResearch, researchStorageReady, saveResearch} from '../../../lib/cove-research-store';
import {readStars, starsStorageReady} from '../../../lib/stars-store';
import {toolEnabled} from '../../../lib/stars';
import {defaultWorkspaceProfile} from '../../../lib/workspace-profile';
import {readStoredWorkspace} from '../../../lib/workspace-storage';

export const runtime = 'nodejs';
export const maxDuration = 60;

const json = (body: unknown, status = 200) => Response.json(body, {status, headers: {'Cache-Control': 'no-store'}});
// Long enough for a long video on a slow PC; after that another window may pick the link up.
const CLAIM_MS = 60 * 60_000;

async function member(request: Request) {
  const url = new URL(request.url);
  const access = await getPacificaAccess();
  if (!access.allowed || !access.accountUserId || !accountAllows(access, url.pathname, request.method) ||
      (access.userId !== access.accountUserId && !('teamRole' in access && access.teamRole))) return null;
  if (request.method === 'POST' && request.headers.get('origin') !== url.origin) return null;
  return {workspace: access.userId, member: access.accountUserId};
}

/** What Cove learned from links. ?id= returns one full note. */
export async function GET(request: Request) {
  const owner = await member(request);
  if (!owner) return json({error: 'Sign in with access to this Pacifica workspace.'}, 403);
  if (!researchStorageReady()) return json({ready: false, entries: []});
  const id = new URL(request.url).searchParams.get('id');
  try {
    if (id === null) return json({ready: true, entries: await readResearch(owner)});
    const note = researchId(id) ? (await readNotes(owner, [id]))[0] : undefined;
    return note ? json({ready: true, note}) : json({error: 'That research is gone.'}, 404);
  } catch { return json({error: 'Cove’s research is unavailable right now.'}, 503); }
}

export async function POST(request: Request) {
  const owner = await member(request);
  if (!owner) return json({error: 'Sign in with access to this Pacifica workspace.'}, 403);
  let body: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 900_000) return json({error: 'That is too much text for one link.'}, 413);
    body = JSON.parse(raw);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error();
  } catch { return json({error: 'Choose a valid action.'}, 400); }
  const text = (key: string, max: number) => typeof body[key] === 'string' ? (body[key] as string).slice(0, max) : '';
  const action = text('action', 20), url = cleanLink(body.url), id = researchId(body.id), kind = body.kind === 'video' ? 'video' as const : 'page' as const;
  try {
    if (action === 'learn' || action === 'wait') {
      if (!url) return json({error: 'Send a complete web link.'}, 400);
      if (starsStorageReady() && !toolEnabled(await readStars(owner.workspace), 'links')) return json({error: 'Learning from links is off in Stars.'}, 403);
      if (action === 'wait') return await waitForPc(owner, url, kind, text('question', 400)) ? json({ok: true}) : json({error: 'Open Pacifica on your PC and send the link there.'}, 503);
      if (!aiConfigured()) return json({error: 'AI is not configured yet.'}, 503);
      const profile = (await readStoredWorkspace(owner.workspace).catch(() => null))?.profile || defaultWorkspaceProfile, common = {url, question: text('question', 1200), language: body.language, profile};
      const words = text('text', RESEARCH_LIMITS.text), caption = text('caption', 6000);
      const outcome = words || caption || body.captured === true
        ? await learnFrom(owner, {...common, kind, title: text('title', 300), by: text('by', 200), caption, text: words, files: (Array.isArray(body.files) ? body.files : []).filter((name): name is string => typeof name === 'string').slice(0, 5)})
        : await learnFromLink(owner, common);
      return 'error' in outcome ? json(outcome, 422) : json(outcome);
    }
    if (!researchStorageReady()) return json({error: 'Research needs Pacifica’s secure storage.'}, 503);
    if (!id) return json({error: 'Choose saved research.'}, 400);
    if (action === 'remove') return json({ready: true, entries: (await changeResearch(owner, rows => ({entries: rows.filter(row => row.id !== id)}))).entries});
    if (action === 'claim') {
      // Two open windows never download the same link.
      const now = Date.now();
      const {result} = await changeResearch<boolean>(owner, rows => {
        const row = rows.find(item => item.id === id);
        if (row?.status !== 'waiting' || row.claimedUntil > now) return {entries: rows, result: false};
        return {entries: rows.map(item => item.id === id ? {...item, claimedUntil: now + CLAIM_MS} : item), result: true};
      });
      return json({claimed: result === true});
    }
    const patch = (change: Partial<ResearchEntry>) => changeResearch(owner, rows => ({entries: rows.map(row => row.id === id ? {...row, ...change} : row)}));
    if (action === 'failed') return json({ready: true, entries: (await patch({status: 'failed', error: text('error', 240), claimedUntil: 0, updatedAt: Date.now()})).entries});
    if (action === 'retry') return json({ready: true, entries: (await patch({status: 'waiting', error: '', claimedUntil: 0, updatedAt: Date.now()})).entries});
    if (action === 'bedrock') {
      const note = (await readNotes(owner, [id]))[0];
      if (!note) return json({error: 'That research is gone.'}, 404);
      return json({ready: true, entries: await saveResearch(owner, {...note, bedrock: true})});
    }
    return json({error: 'Choose a valid action.'}, 400);
  } catch (error) {
    return json({error: error instanceof Error && /^Cove /.test(error.message) ? error.message : 'Cove’s research is unavailable right now.'}, 503);
  }
}
