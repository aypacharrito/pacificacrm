import {createHash, randomBytes} from 'node:crypto';
import {isConnectedConfigured, seal, unseal} from './connected/store';
import {ConnectedError} from './connected/types';
import {workspaceRedis} from './workspace-redis';

export type ActivityRow = {id: string; title: string; detail: string; at: number; state: string};
export type ArchonReport = {events: ActivityRow[]; jobs: ActivityRow[]; sources: {events: boolean; jobs: boolean}};
export type ArchonFeed = {paired: boolean; receivedAt: number; report: ArchonReport | null};

const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const nonce = () => randomBytes(32).toString('base64url');

export function archonStoreKey() {
  const owner = process.env.PACIFICA_ARCHON_OWNER_USER_ID?.trim();
  const workspace = process.env.PACIFICA_ARCHON_WORKSPACE_ID?.trim();
  if (!owner || !workspace) throw new ConnectedError(404, 'Workspace unavailable.');
  if (!isConnectedConfigured()) throw new ConnectedError(503, 'Private storage needs the connected-account encryption and storage settings.');
  return 'pacifica:archon:v1:' + digest(JSON.stringify([workspace, owner]));
}

export async function readArchon(): Promise<ArchonFeed> {
  const key = archonStoreKey();
  const values = await workspaceRedis(['HMGET', key, 'device', 'at', 'feed']);
  if (!Array.isArray(values)) throw new Error('Private storage unavailable');
  return {paired: Boolean(values[0]), receivedAt: Number(values[1] || 0),
    report: typeof values[2] === 'string' ? unseal<ArchonReport>(values[2], key) : null};
}

export async function issuePairingCode() {
  const key = archonStoreKey(), code = nonce();
  if (await workspaceRedis(['SET', key + ':pair', digest(code), 'EX', 600]) !== 'OK') throw Error('Pairing unavailable');
  return {code, expiresAt: Date.now() + 600_000};
}

// Redeeming an invitation replaces the device grant and starts a new sequence.
const redeem = `
if redis.call('HGET', KEYS[1], 'redeemed') == ARGV[1] and redis.call('HGET', KEYS[1], 'device') == ARGV[2] then return 1 end
if redis.call('GET', KEYS[2]) ~= ARGV[1] then return 0 end
redis.call('DEL', KEYS[2], KEYS[1])
redis.call('HSET', KEYS[1], 'device', ARGV[2], 'redeemed', ARGV[1])
return 1`;

export async function pairDevice(code: string, deviceHash: unknown) {
  const key = archonStoreKey();
  if (typeof deviceHash !== 'string' || !/^[a-f0-9]{64}$/.test(deviceHash) ||
      await workspaceRedis(['EVAL', redeem, 2, key, key + ':pair', digest(code), deviceHash]) !== 1)
    throw new ConnectedError(401, 'The connection code has expired or was already used.');
}

export async function disconnectDevice() {
  const key = archonStoreKey();
  await workspaceRedis(['DEL', key, key + ':pair']);
}

const jobStates = new Set(['queued','running','needs_review','succeeded','failed','cancelled']);
function cleanRows(input: unknown, jobs: boolean): ActivityRow[] {
  if (!Array.isArray(input) || input.length > 40) throw new ConnectedError(400, 'Invalid activity list.');
  const ids = new Set<string>();
  return input.map(row => {
    if (!row || typeof row.id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(row.id) || ids.has(row.id) ||
        typeof row.title !== 'string' || !row.title.trim() || row.title.length > 120 ||
        typeof row.detail !== 'string' || row.detail.length > 220 || typeof row.state !== 'string' ||
        !/^[a-z_]{1,24}$/.test(row.state) || (jobs && !jobStates.has(row.state)) ||
        !Number.isSafeInteger(row.at) || row.at < 0 || row.at > 8.64e15)
      throw new ConnectedError(400, 'Invalid activity entry.');
    ids.add(row.id);
    return {id: row.id, at: row.at, state: row.state, title: row.title.trim(), detail: row.detail.trim()};
  });
}

export function cleanReport(raw: Record<string, unknown>): ArchonReport {
  const sources = raw.sources as ArchonReport['sources'] | null;
  if (typeof sources?.events !== 'boolean' || typeof sources.jobs !== 'boolean')
    throw new ConnectedError(400, 'Missing source status.');
  return {events: cleanRows(raw.events, false), jobs: cleanRows(raw.jobs, true),
    sources: {events: sources.events, jobs: sources.jobs}};
}

// Check the current credential and ordering in the same operation as the write.
const publish = `
if redis.call('HGET', KEYS[1], 'device') ~= ARGV[1] then return -1 end
local seq = tonumber(redis.call('HGET', KEYS[1], 'seq') or '-1')
if tonumber(ARGV[2]) <= seq then return 0 end
redis.call('HSET', KEYS[1], 'seq', ARGV[2], 'at', ARGV[3], 'feed', ARGV[4])
return 1`;

export async function publishReport(token: string, raw: Record<string, unknown>) {
  const key = archonStoreKey(), credential = digest(token);
  if (await workspaceRedis(['HGET', key, 'device']) !== credential) throw new ConnectedError(401, 'Computer disconnected.');
  const sequence = raw.sequence;
  if (typeof sequence !== 'number' || !Number.isSafeInteger(sequence) || sequence < 1)
    throw new ConnectedError(400, 'Invalid report sequence.');
  const report = cleanReport(raw);
  const saved = await workspaceRedis(['EVAL', publish, 1, key, credential, sequence, Date.now(), seal(report, key)]);
  if (saved === -1) throw new ConnectedError(401, 'Computer disconnected.');
  if (saved !== 0 && saved !== 1) throw Error('Report unavailable');
  return {accepted: saved === 1};
}

export function archonSummary(feed: ArchonFeed, now = Date.now()) {
  if (!feed.report) return feed.paired ? 'Your computer is paired. Waiting for its first Pacifica update.' : 'Connect your computer to see Pacifica activity.';
  const freshest = [...feed.report.jobs, ...feed.report.events].sort((a, b) => b.at - a.at)[0];
  const status = now - feed.receivedAt > 420_000 ? 'Updates are delayed.' : 'Updates are arriving.';
  const coverage = [!feed.report.sources.jobs && 'Task history', !feed.report.sources.events && 'Activity history'].filter(Boolean);
  return [status, freshest ? freshest.title + ' — ' + freshest.state.replaceAll('_', ' ') + '.' : 'No entries in the latest report.',
    coverage.length ? coverage.join(' and ') + ' unavailable.' : ''].filter(Boolean).join(' ');
}
