import {bounded, connectedOwner, fail, json, objectBody} from '../../../lib/connected/http';
import {pluginBridge, pluginConfig} from '../../../lib/connected/plugin-bridge';
import {quota} from '../../../lib/connected/store';
import {ConnectedError} from '../../../lib/connected/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handle(request: Request) {
  try {
    const owner = await connectedOwner(request);
    const config = pluginConfig(new URL(request.url).origin);
    if (!config) {
      if (request.method === 'GET') return json({configured: false, accounts: []});
      throw new ConnectedError(503, 'A Pacifica administrator needs to set up Pipedream Connect first.');
    }
    const bridge = pluginBridge(config, owner);
    if (request.method === 'GET') {
      await quota(owner, 'plugin-status', 30);
      return json({configured: true, accounts: await bridge.accounts()});
    }
    const body = await objectBody(request);
    await quota(owner, 'plugin-' + (body.action === 'browse' ? 'browse' : 'change'), body.action === 'browse' ? 40 : 10);
    if (body.action === 'browse') return json(await bridge.browse(typeof body.query === 'string' ? body.query.trim() : '', Number(body.page)));
    if (body.action === 'connect') return json(await bridge.connect(bounded(body.slug, 110)));
    if (body.action === 'disconnect') return json(await bridge.disconnect(bounded(body.id, 124)));
    throw new ConnectedError(400, 'Choose a plugin action.');
  } catch (error) {
    // Keep vendor responses, URLs and tokens out of application logs and client errors.
    return fail(error instanceof ConnectedError ? error : new ConnectedError(503, 'Could not reach the plugin service. Try again.'));
  }
}

export const GET = handle;
export const POST = handle;
