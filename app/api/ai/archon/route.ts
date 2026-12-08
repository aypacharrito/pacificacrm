import {disconnectDevice, issuePairingCode, readArchon} from '../../../lib/archon-activity';
import {canOpenArchon} from '../../../lib/archon-owner';
import {getPacificaAccess} from '../../../lib/clerk-access';
import {fail, json, objectBody} from '../../../lib/connected/http';
import {ConnectedError} from '../../../lib/connected/types';
import {readComparison, runComparison, saveDotResult} from '../../../lib/cove-comparison';

export const runtime = 'nodejs';
export const maxDuration = 60;

async function ownerOf(request: Request) {
  const access = await getPacificaAccess();
  if (!canOpenArchon(access)) throw new ConnectedError(404, 'Workspace unavailable.');
  if (request.method === 'POST' && request.headers.get('origin') !== new URL(request.url).origin)
    throw new ConnectedError(403, 'Open this action inside Pacifica.');
  return {workspace: access.userId, member: access.accountUserId};
}

export async function GET(request: Request) {
  try {
    await ownerOf(request);
    const params = new URL(request.url).searchParams;
    if (params.get('capability') === '1') return json({privateWorkspace: true});
    const run = params.get('run');
    return json(run ? await readComparison(run) : await readArchon());
  } catch (error) { return fail(error); }
}

export async function POST(request: Request) {
  try {
    const owner = await ownerOf(request);
    const body = await objectBody(request);
    if (body.action === 'pair') return json(await issuePairingCode());
    if (body.action === 'disconnect') { await disconnectDevice(); return json({paired: false}); }
    if (body.action === 'compare' && (body.kind === 'calendar' || body.kind === 'mail'))
      return json(await runComparison(owner, body.kind));
    if (body.action === 'dot' && typeof body.id === 'string') {
      await saveDotResult(body.id, body.text);
      return json({saved: true});
    }
    throw new ConnectedError(400, 'Unknown workspace action.');
  } catch (error) { return fail(error); }
}
