import {accountAllows} from '../../../lib/account-access-policy';
import {getPacificaAccess} from '../../../lib/clerk-access';
import {applyStarAction, editActions, starLibrary} from '../../../lib/stars';
import {changeStars, readStars, starsStorageReady} from '../../../lib/stars-store';

export const runtime = 'nodejs';

const json = (body: unknown, status = 200) => Response.json(body, {status, headers: {'Cache-Control': 'no-store'}});

async function member(request: Request) {
  const url = new URL(request.url);
  const access = await getPacificaAccess();
  if (!access.allowed || !access.accountUserId || !accountAllows(access, url.pathname, request.method) ||
      (access.userId !== access.accountUserId && !('teamRole' in access && access.teamRole))) return null;
  if (request.method === 'POST' && request.headers.get('origin') !== url.origin) return null;
  return {workspace: access.userId, canEdit: access.role === 'owner' || access.role === 'manager'};
}

/** Stars (Skills, Tools, Automations, Rules) for Cove. Everyone in the workspace sees them; owners and managers change them. */
export async function GET(request: Request) {
  const who = await member(request);
  if (!who) return json({error: 'Sign in with access to this Pacifica workspace.'}, 403);
  if (!starsStorageReady()) return json({ready: false, canEdit: who.canEdit, library: starLibrary, stars: []});
  try { return json({ready: true, canEdit: who.canEdit, library: starLibrary, stars: await readStars(who.workspace)}); }
  catch { return json({error: 'Stars are unavailable right now.'}, 503); }
}

export async function POST(request: Request) {
  const who = await member(request);
  if (!who) return json({error: 'Sign in with access to this Pacifica workspace.'}, 403);
  if (!starsStorageReady()) return json({ready: false, error: 'Stars are kept on this device until Pacifica’s secure storage is set up.'}, 503);
  let body: Record<string, unknown>;
  try {
    const text = await request.text();
    if (text.length > 20_000) return json({error: 'That Star is too large.'}, 413);
    body = JSON.parse(text);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error();
  } catch { return json({error: 'Choose a valid action.'}, 400); }
  if ((editActions as readonly string[]).includes(String(body.action)) && !who.canEdit) return json({error: 'Only the workspace owner or a manager can change Stars.'}, 403);
  try {
    let error = '';
    const {stars, result} = await changeStars(who.workspace, current => {
      const outcome = applyStarAction(current, body);
      error = outcome.error || '';
      return {stars: outcome.stars, result: {claimed: outcome.claimed, star: outcome.star}};
    });
    if (error) return json({ready: true, error, stars}, 400);
    return json({ready: true, stars, ...result});
  } catch (error) {
    return json({error: error instanceof Error && /^Stars /.test(error.message) ? error.message : 'Pacifica could not save that Star. Try again.'}, 503);
  }
}
