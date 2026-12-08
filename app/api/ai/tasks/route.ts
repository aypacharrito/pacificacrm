import {accountAllows} from '../../../lib/account-access-policy';
import {getPacificaAccess} from '../../../lib/clerk-access';
import {cleanTask} from '../../../lib/cove-tasks';
import {changeTasks, readTasks, tasksStorageReady} from '../../../lib/cove-tasks-store';

export const runtime = 'nodejs';

const json = (body: unknown, status = 200) => Response.json(body, {status, headers: {'Cache-Control': 'no-store'}});

async function member(request: Request) {
  const url = new URL(request.url);
  const access = await getPacificaAccess();
  if (!access.allowed || !access.accountUserId || !accountAllows(access, url.pathname, request.method) ||
      (access.userId !== access.accountUserId && !('teamRole' in access && access.teamRole))) return null;
  if (request.method === 'POST' && request.headers.get('origin') !== url.origin) return null;
  return {workspace: access.userId, member: access.accountUserId};
}

/** Cove's follow-ups: the tasks and requests David gave Cove. Without secure storage the browser keeps them. */
export async function GET(request: Request) {
  const owner = await member(request);
  if (!owner) return json({error: 'Sign in with access to this Pacifica workspace.'}, 403);
  if (!tasksStorageReady()) return json({ready: false, tasks: []});
  try { return json({ready: true, tasks: await readTasks(owner)}); }
  catch { return json({error: 'Cove’s follow-ups are unavailable right now.'}, 503); }
}

export async function POST(request: Request) {
  const owner = await member(request);
  if (!owner) return json({error: 'Sign in with access to this Pacifica workspace.'}, 403);
  if (!tasksStorageReady()) return json({ready: false, error: 'Cove’s follow-ups are kept on this device until Pacifica’s secure storage is set up.'}, 503);
  let body: Record<string, unknown>;
  try {
    const text = await request.text();
    if (text.length > 20_000) return json({error: 'That request is too large.'}, 413);
    body = JSON.parse(text);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error();
  } catch { return json({error: 'Choose a valid action.'}, 400); }
  const action = String(body.action || ''), now = Date.now();
  try {
    if (action === 'save') {
      // Adds a task or replaces one with the same id (a request moving from "working" to answered).
      const task = cleanTask({...(body.task as object), updatedAt: now}, now);
      if (!task) return json({error: 'Give the follow-up a title.'}, 400);
      const tasks = await changeTasks(owner, rows => {
        const old = rows.find(row => row.id === task.id);
        return [{...task, createdAt: old?.createdAt ?? task.createdAt}, ...rows.filter(row => row.id !== task.id)];
      });
      return json({ready: true, tasks});
    }
    if (action === 'status' || action === 'remove') {
      const id = String(body.id || ''), status = String(body.status || '');
      if (!/^[A-Za-z0-9_-]{6,60}$/.test(id) || (action === 'status' && !['open', 'done', 'dismissed'].includes(status))) return json({error: 'Choose a follow-up.'}, 400);
      const tasks = await changeTasks(owner, rows => action === 'remove' ? rows.filter(row => row.id !== id)
        : rows.map(row => row.id === id ? {...row, status: status as 'open' | 'done' | 'dismissed', updatedAt: now} : row));
      return json({ready: true, tasks});
    }
    if (action === 'due') {
      const id = String(body.id || ''), due = String(body.due || '');
      if (!/^[A-Za-z0-9_-]{6,60}$/.test(id) || (due && !/^\d{4}-\d\d-\d\d(T\d\d:\d\d)?$/.test(due))) return json({error: 'Choose a follow-up and a day.'}, 400);
      const tasks = await changeTasks(owner, rows => rows.map(row => row.id === id ? {...row, due, status: 'open' as const, updatedAt: now} : row));
      return json({ready: true, tasks});
    }
    return json({error: 'Choose a valid action.'}, 400);
  } catch (error) {
    return json({error: error instanceof Error && /^Cove /.test(error.message) ? error.message : 'Cove could not save that. Try again.'}, 503);
  }
}
