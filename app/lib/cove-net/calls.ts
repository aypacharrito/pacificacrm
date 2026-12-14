import {phoneAssignmentForWorkspace} from '../phone-assignments';
import {telnyxCallHistory, telnyxConfigured} from '../telnyx';
import type {NetCall} from './detect';

/* Read-only: the last two days of calls to and from the workspace's business number, so the net can spot missed
 * calls nobody returned. Pacifica saves them from Telnyx's call reports; this never places, ends or changes a call. */
export async function recentCalls(workspaceId: string, email: string, now = Date.now()): Promise<{calls: NetCall[]; configured: boolean}> {
  void email;
  if (!telnyxConfigured()) return {calls: [], configured: false};
  const assignment = await phoneAssignmentForWorkspace(workspaceId).catch(() => null);
  if (!assignment) return {calls: [], configured: false};
  return {calls: await telnyxCallHistory(workspaceId, now), configured: true};
}
