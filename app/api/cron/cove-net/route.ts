import {timingSafeEqual} from 'node:crypto';
import {connectedAutomationAccess} from '../../../lib/clerk-access';
import {concurrent} from '../../../lib/connected/normalize';
import {runNet} from '../../../lib/cove-net/run';
import {netOwners, netStorageReady} from '../../../lib/cove-net/store';

export const runtime = 'nodejs';
export const maxDuration = 60;

/** Hourly recovery, time-based reminders and the daily brief. */
export async function GET(request: Request) {
  const secret = Buffer.from(process.env.CRON_SECRET?.trim() || '');
  const supplied = Buffer.from(request.headers.get('authorization') || '');
  const bearer = Buffer.concat([Buffer.from('Bearer '), secret]);
  if (!secret.length || bearer.length !== supplied.length || !timingSafeEqual(bearer, supplied)) return Response.json({error: 'Unauthorized.'}, {status: 401});
  if (!netStorageReady()) return Response.json({enabled: false}, {headers: {'Cache-Control': 'no-store'}});
  const deadline = Date.now() + 50_000;
  if (new URL(request.url).searchParams.get('changed') === '1') {
    // Retired scheduler calls must never fall through to a full sweep.
    return Response.json({enabled: true, pinged: 0});
  }
  try {
    const owners = await netOwners();
    const results = await concurrent(owners.slice(0, 40), 4, async owner => {
      if (!await connectedAutomationAccess(owner.workspace, owner.member).catch(() => false)) return 'skipped';
      return runNet(owner, {deadline}).then(result => result.status, error => {
        console.error('[cove-net] run failed', error instanceof Error ? error.message : 'unknown');
        return 'failed';
      });
    });
    return Response.json({enabled: true, owners: owners.length, results}, {headers: {'Cache-Control': 'no-store'}});
  } catch (error) {
    console.error('[cove-net] schedule failed', error instanceof Error ? error.message : 'unknown');
    return Response.json({error: 'Cove could not check messages this time.'}, {status: 503});
  }
}
