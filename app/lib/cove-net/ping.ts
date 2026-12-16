import type {Owner} from '../connected/types';
import {runNet} from './run';
import {markAgain, netOwners, netStorageReady, readControl, takeAgain} from './store';

/* Cove's net is event-driven: Gmail push, an incoming text and a finished call each ping it, and it checks right
 * away. An hourly safety pass (the scheduler) only catches a ping that was lost. */

export type PingReason = 'sms' | 'call' | 'lead';

export async function pingNet(owner: Owner, reason: PingReason) {
  if (!netStorageReady() || !(await readControl(owner)).enabled) return 'off';
  const deadline = Date.now() + 45_000;
  for (let pass = 0; pass < 3 && Date.now() < deadline - 10_000; pass++) {
    const result = await runNet(owner, {deadline});
    if (result.status === 'busy') { await markAgain(owner); return 'queued'; }
    // Something arrived during this pass: check once more so it isn't left for the safety pass.
    if (!await takeAgain(owner)) return result.status;
  }
  console.info('[cove-net] ping', {reason, passes: 'max'});
  return 'done';
}

/** A text or a call for a workspace pings every member of it who turned the net on. */
export async function pingWorkspace(workspaceId: string, reason: PingReason) {
  try {
    const owners = (await netOwners()).filter(owner => owner.workspace === workspaceId);
    await Promise.all(owners.map(owner => pingNet(owner, reason).catch(error => console.error('[cove-net] ping failed', {reason, error: error instanceof Error ? error.message : 'unknown'}))));
  } catch (error) { console.error('[cove-net] ping failed', {reason, error: error instanceof Error ? error.message : 'unknown'}); }
}
