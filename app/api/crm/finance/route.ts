import { accountAllows } from '../../../lib/account-access-policy';
import { getPacificaAccess, isPacificaPlatformOwnerEmail } from '../../../lib/clerk-access';
import { readStoredWorkspace, workspaceRedis, workspaceRedisConfig } from '../../../lib/workspace-storage';
import { requireFinanceAccess, FinanceError } from '../../../lib/finance';
import { financeStore } from '../../../lib/finance-store';
import directory from '../../../lib/finance-directory.json';

export const runtime = 'nodejs';
const reply = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      Vary: 'Cookie, Authorization',
    },
  });
async function handle(request: Request) {
  try {
    if (process.env.PACIFICA_DISABLE_FINANCE_SIM === '1') return reply({ error: 'Simulator paused.' }, 503);
    const a = await getPacificaAccess();
    if (
      !a.allowed ||
      !accountAllows(a, '/api/crm/finance', request.method) ||
      !a.userId ||
      request.headers.get('x-pacifica-workspace') !== a.userId
    )
      return reply({ error: 'Workspace access required.' }, 403);
    if (!workspaceRedisConfig().url) throw Error();
    const platform = isPacificaPlatformOwnerEmail(a.email) && a.accountUserId === a.userId;
    const industry = platform ? '' : (await readStoredWorkspace(a.userId))?.profile.industry || '';
    let admin;
    try {
      admin = requireFinanceAccess(a, request.headers.get('x-pacifica-workspace'), platform, industry);
    } catch {
      return reply(
        { error: 'Finance is restricted to the platform owner or dealership managers and owners.' },
        403,
      );
    }
    const store = await financeStore(a.userId, admin, workspaceRedis);
    if (request.method === 'GET') return reply({ book: store.read(), directory: admin ? directory : [] });
    if (
      !request.headers.get('content-type')?.startsWith('application/json') ||
      Number(request.headers.get('content-length')) > 8192
    )
      return reply({ error: 'Small JSON requests only.' }, 415);
    const body = await request.text();
    if (body.length > 8192) return reply({ error: 'Test data only.' }, 413);
    const input = JSON.parse(body);
    return reply({ book: await store.apply(input.revision, input.command) });
  } catch (e) {
    if (e instanceof FinanceError) return reply({ error: e.message }, 409);
    if (e instanceof SyntaxError || e instanceof TypeError)
      return reply({ error: 'Invalid test data.' }, 400);
    return reply(
      { error: 'Finance storage unavailable. Refresh to verify the last change before retrying.' },
      503,
    );
  }
}
export const GET = handle;
export const POST = handle;
