import {syncAccount} from '../connected/service';
import {gmailWatchers, listGrants, loadCache} from '../connected/store';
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

/** After the mail sync stores new messages (Outlook, iCloud, or Gmail without push), ping only the members whose
 *  synced mail actually changed. This reads two small records per member; it does not scan mailboxes. */
export async function pingChangedMailboxes() {
  let pinged = 0;
  for (const owner of (await netOwners()).slice(0, 200)) {
    try {
      const grants = (await listGrants(owner)).filter(grant => grant.enabled.mail);
      let newest = 0;
      for (const grant of grants) for (const row of (await loadCache(owner, grant.id)).mail) newest = Math.max(newest, Number(row.at) || 0);
      if (!newest) continue;
      const key = 'pacifica:cove-net:v1:newest:' + JSON.stringify([owner.workspace, owner.member]);
      const previous = Number(await workspaceRedis(['GETSET', key, String(newest)])) || 0;
      if (previous && newest > previous) { pinged++; await pingNet(owner, 'mail-sync'); }
    } catch (error) { console.error('[cove-net] sync ping failed', error instanceof Error ? error.message : 'unknown'); }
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
