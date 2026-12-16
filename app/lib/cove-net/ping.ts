import {connectedRevision, syncAccount} from '../connected/service';
import {gmailWatchers, listGrants} from '../connected/store';
import {netId} from './detect';
import {workspaceRedis} from '../workspace-redis';
import type {Owner} from '../connected/types';
import {runNet} from './run';
import {markAgain, netOwners, netStorageReady, readControl, takeAgain} from './store';

/* Cove's net is event-driven: Gmail push, an incoming text and a finished call each ping it, and it checks right
 * away. An hourly safety pass (the scheduler) only catches a ping that was lost. */

export type PingReason = 'gmail' | 'sms' | 'call' | 'lead' | 'mail-sync';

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

/** Gmail's push names the mailbox; ping the members who connected that mailbox. */
export async function pingMailbox(email: string, reason: PingReason = 'gmail') {
  try {
    const address = email.trim().toLowerCase();
    const owners = await netOwners();
    const matched: Owner[] = [];
    for (const owner of owners.slice(0, 200)) {
      const grants = await listGrants(owner).catch(() => []);
      if (grants.some(grant => grant.email.toLowerCase() === address && grant.enabled.mail)) matched.push(owner);
    }
    await Promise.all(matched.map(owner => pingNet(owner, reason).catch(() => undefined)));
  } catch (error) { console.error('[cove-net] mailbox ping failed', error instanceof Error ? error.message : 'unknown'); }
}

/** Check only the grant revisions published by completed syncs. A failed or busy run leaves its receipt pending. */
export async function pingChangedAccounts(allowed: (workspace: string, member: string) => Promise<boolean>, deadline: number) {
  let pinged = 0;
  for (const owner of (await netOwners()).slice(0, 200)) {
    if (Date.now() >= deadline - 3000) break;
    try {
      const grants = await listGrants(owner);
      const mail = connectedRevision(grants, 'mail'), calendar = connectedRevision(grants, 'calendar');
      const key = 'pacifica:cove-net:v1:connected:' + netId(owner.workspace, owner.member);
      const previous = await workspaceRedis(['GET', key]);
      // New matching rules get one cache-only pass even if provider cursors have not moved.
      const stamp = mail + '.' + calendar + '.invites2';
      if (previous === stamp || !await allowed(owner.workspace, owner.member)) continue;
      // On upgrade, reconcile the existing list with saved calendars without classifying old email.
      const changed = typeof previous === 'string' && previous.split('.')[0] !== mail ? 'mail' : 'calendar';
      const result = await runNet(owner, {changed, deadline});
      if (result.status !== 'done' || result.errors.length) continue;
      await workspaceRedis(['SET', key, stamp, 'EX', 45 * 86400]);
      pinged++;
    } catch { console.error('[cove-net] connected change deferred'); }
  }
  return pinged;
}

/** A Gmail push: sync that mailbox now (so the inbox in Pacifica is current), then let Cove check the new mail. */
export async function syncAndPingMailbox(email: string) {
  const address = email.trim().toLowerCase();
  try {
    const watchers = await gmailWatchers(address);
    await Promise.all(watchers.map(({owner, id}) => syncAccount(owner, id).catch(error =>
      console.info('[cove-net] push sync deferred to the scheduler', error instanceof Error ? error.message.slice(0, 120) : 'unknown'))));
  } catch (error) { console.error('[cove-net] push sync failed', error instanceof Error ? error.message : 'unknown'); }
  await pingMailbox(address, 'gmail');
}
