import {aiConfigured} from '../../../lib/ai-provider';
import {accountAllows} from '../../../lib/account-access-policy';
import {getPacificaAccess} from '../../../lib/clerk-access';
import {publicNet} from '../../../lib/cove-net/public';
import {runNet} from '../../../lib/cove-net/run';
import {netStorageReady, readNet, updateControl} from '../../../lib/cove-net/store';
import {defaultNetPreferences, type NetPreferences} from '../../../lib/cove-net/types';

export const runtime = 'nodejs';
export const maxDuration = 60;

const json = (body: unknown, status = 200) => Response.json(body, {status, headers: {'Cache-Control': 'no-store'}});

async function member(request: Request) {
  const url = new URL(request.url);
  const access = await getPacificaAccess();
  if (!access.allowed || !access.accountUserId || !accountAllows(access, url.pathname, request.method) ||
      (access.userId !== access.accountUserId && !('teamRole' in access && access.teamRole))) return null;
  if (request.method === 'POST' && request.headers.get('origin') !== url.origin) return null;
  return {owner: {workspace: access.userId, member: access.accountUserId}, email: access.email};
}

export async function GET(request: Request) {
  const who = await member(request);
  if (!who) return json({error: 'Sign in with access to this Pacifica workspace.'}, 403);
  if (!netStorageReady()) return json({ready: false, aiReady: aiConfigured(), ...publicNet(await readNet(who.owner))});
  try { return json({ready: true, aiReady: aiConfigured(), ...publicNet(await readNet(who.owner))}); }
  catch { return json({error: 'Cove’s net is unavailable right now.'}, 503); }
}

export async function POST(request: Request) {
  const who = await member(request);
  if (!who) return json({error: 'Sign in with access to this Pacifica workspace.'}, 403);
  if (!netStorageReady()) return json({error: 'Cove’s net needs Pacifica’s secure storage. Connect an email account first.'}, 503);
  let body: Record<string, unknown>;
  try {
    const text = await request.text();
    if (text.length > 8000) return json({error: 'That request is too large.'}, 413);
    body = JSON.parse(text);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error();
  } catch { return json({error: 'Choose a valid action.'}, 400); }
  const action = String(body.action || '');
  try {
    if (action === 'enable' || action === 'disable') {
      await updateControl(who.owner, control => {
        if (action === 'enable' && !control.enabled) control.enabledAt = Date.now();
        control.enabled = action === 'enable';
      });
      if (action === 'enable') await runNet(who.owner, {email: who.email, deadline: Date.now() + 40_000}).catch(() => undefined);
    } else if (action === 'preferences') {
      const raw = body.preferences && typeof body.preferences === 'object' ? body.preferences as Record<string, unknown> : {};
      const next = Object.fromEntries(Object.keys(defaultNetPreferences).filter(key => typeof raw[key] === 'boolean').map(key => [key, raw[key] as boolean])) as Partial<NetPreferences>;
      await updateControl(who.owner, control => { control.preferences = {...control.preferences, ...next}; });
    } else if (action === 'status') {
      const id = String(body.id || ''), status = String(body.status || '');
      if (!/^[a-z-]+:[A-Za-z0-9_-]{10,40}$/.test(id) || !['open', 'done', 'dismissed'].includes(status)) return json({error: 'Choose an item and a status.'}, 400);
      const state = await readNet(who.owner);
      if (!state.items.some(item => item.id === id)) return json({error: 'That item is no longer in your net.'}, 404);
      await updateControl(who.owner, control => { control.decisions[id] = {status: status as 'open' | 'done' | 'dismissed', at: Date.now()}; });
    } else if (action === 'run') {
      const result = await runNet(who.owner, {email: who.email, deadline: Date.now() + 40_000});
      return json({run: result, ...publicNet(await readNet(who.owner))});
    } else return json({error: 'Choose a valid action.'}, 400);
    return json({ready: true, aiReady: aiConfigured(), ...publicNet(await readNet(who.owner))});
  } catch (error) {
    return json({error: error instanceof Error && /^Cove /.test(error.message) ? error.message : 'Cove could not save that. Try again.'}, 503);
  }
}
