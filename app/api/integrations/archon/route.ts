import {pairDevice, publishReport} from '../../../lib/archon-activity';
import {fail, json, objectBody} from '../../../lib/connected/http';
import {ConnectedError} from '../../../lib/connected/types';

export const runtime = 'nodejs';

// The PC may only redeem a single-use code or publish its narrow activity report.
// Reading activity or account data always requires the designated Clerk session.
export async function POST(request: Request) {
  try {
    const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get('authorization') || '')?.[1];
    if (!token) throw new ConnectedError(401, 'Pair this computer from Pacifica.');
    const body = await objectBody(request);
    if (body.action === 'pair') {
      await pairDevice(token, body.deviceHash);
      return json({paired: true});
    }
    if (body.action !== 'publish') throw new ConnectedError(400, 'Unknown computer action.');
    return json(await publishReport(token, body));
  } catch (error) { return fail(error); }
}
