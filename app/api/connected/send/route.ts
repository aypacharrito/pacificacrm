import {cleanPersonalMail, sendPersonalMail, senders} from '../../../lib/connected/compose';
import {connectedOwner, fail, json, objectBody} from '../../../lib/connected/http';
import {quota} from '../../../lib/connected/store';
import {ConnectedError} from '../../../lib/connected/types';

export const runtime = 'nodejs';
export const maxDuration = 30;

/** Which of the owner's Gmail accounts can send. */
export async function GET(request: Request) {
  try { return json({senders: await senders(await connectedOwner(request))}); }
  catch (error) { return fail(error); }
}

/** Sends one email the owner reviewed on Cove's draft card. Requires confirm: true (the Send press) and a one-time key. */
export async function POST(request: Request) {
  try {
    const owner = await connectedOwner(request);
    await quota(owner, 'send', 10);
    const body = await objectBody(request);
    if (body.confirm !== true) throw new ConnectedError(400, 'Press Send to send this email.');
    return json({sent: await sendPersonalMail(owner, cleanPersonalMail(body))});
  } catch (error) { return fail(error); }
}
