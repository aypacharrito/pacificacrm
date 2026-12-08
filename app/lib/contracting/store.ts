/**
 * Persistence for the contracting aggregate, in the same Redis store as the CRM workspace.
 * State and its audit entries are written in one atomic script with compare-and-swap, so a
 * concurrent change makes the write retry instead of overwriting another reviewer's decision.
 */
import { workspaceRedis, workspaceRedisConfig } from "../workspace-storage";
import { chain } from "./audit";
import { run, type Command, type Outcome } from "./commands";
import { rolesFor, type Actor } from "./roles";
import { loadState } from "./state";
import { ContractingError, type AuditEvent, type ContractingState } from "./types";

const safeId = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 160);
export const contractingKey = (workspaceId: string) => `pacifica:v2:contracting:${safeId(workspaceId)}`;
export const auditKey = (workspaceId: string) => `pacifica:v2:contracting-audit:${safeId(workspaceId)}`;

const SAVE = "local current=redis.call('GET',KEYS[1]); if (ARGV[3]=='create' and not current) or current==ARGV[1] then "
  + "redis.call('SET',KEYS[1],ARGV[2]); for i=4,#ARGV do redis.call('RPUSH',KEYS[2],ARGV[i]) end; return 1 else return 0 end";

function ensureStorage() {
  if (!workspaceRedisConfig().url) throw new ContractingError("STORAGE_NOT_CONFIGURED", "Contracting storage isn't configured for this environment.", 503);
}

export async function readContracting(workspaceId: string): Promise<{ state: ContractingState; raw: string | null }> {
  ensureStorage();
  const raw = await workspaceRedis(["GET", contractingKey(workspaceId)]);
  if (raw !== null && typeof raw !== "string") throw new ContractingError("DATA_INVALID", "Contracting data couldn't be read.", 500);
  return { state: loadState(raw ? JSON.parse(raw) : null, workspaceId), raw };
}

export async function applyCommand(workspaceId: string, actor: Actor, command: Command, now = new Date()): Promise<Outcome & { events: AuditEvent[] }> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { state, raw } = await readContracting(workspaceId);
    const outcome = run(state, actor, command, now);
    const roles = rolesFor(state, actor, now);
    const { events, head } = await chain(state.auditHead, outcome.audit, actor.userId, roles[0], now.toISOString());
    const next = { ...outcome.state, auditHead: head };
    const saved = await workspaceRedis(["EVAL", SAVE, 2, contractingKey(workspaceId), auditKey(workspaceId), raw ?? "", JSON.stringify(next), raw ? "update" : "create",
      ...events.map(e => JSON.stringify(e))]);
    if (saved === 1) return { ...outcome, state: next, events };
  }
  throw new ContractingError("CONFLICT", "Someone else changed contracting records at the same time. Try again.", 409);
}

export async function readAudit(workspaceId: string, limit = 200): Promise<AuditEvent[]> {
  ensureStorage();
  const rows = await workspaceRedis(["LRANGE", auditKey(workspaceId), -Math.min(Math.max(limit, 1), 1000), -1]);
  return Array.isArray(rows) ? rows.filter((r): r is string => typeof r === "string").map(r => JSON.parse(r) as AuditEvent) : [];
}
