import {timingSafeEqual} from 'node:crypto';
import {usesCloudflareDatabase} from '../../../lib/workspace-redis';

export const runtime = 'nodejs';
const reply = (body: unknown, status = 200) => Response.json(body, {status, headers: {'Cache-Control': 'private, no-store'}});

/**
 * Copies the whole database out, or back in (scripts/database-copy.mjs), for a backup or a move to another host.
 * Off unless PACIFICA_DATABASE_COPY_KEY (32+ characters) is set; set it for the copy and remove it afterwards.
 * Records sealed by Pacifica stay sealed in the copy. Restoring never replaces a record that already exists.
 */
async function handle(request: Request, path: '/export' | '/restore') {
  const key = process.env.PACIFICA_DATABASE_COPY_KEY?.trim() || '';
  const given = Buffer.from(request.headers.get('authorization') || ''), expected = Buffer.from('Bearer ' + key);
  if (key.length < 32 || given.length !== expected.length || !timingSafeEqual(given, expected)) return reply({error: 'Unauthorized.'}, 401);
  if (!usesCloudflareDatabase()) return reply({error: 'Pacifica is not using the Cloudflare database.'}, 409);
  try {
    const {databaseFetch} = await import('../../../lib/database/binding');
    const body = path === '/export' ? {cursor: Number(new URL(request.url).searchParams.get('cursor')) || 0} : await request.json();
    const response = await databaseFetch(path, body);
    return reply(await response.json(), response.status);
  } catch { return reply({error: 'The database could not be reached.'}, 503); }
}
export const GET = (request: Request) => handle(request, '/export');
export const POST = (request: Request) => handle(request, '/restore');
