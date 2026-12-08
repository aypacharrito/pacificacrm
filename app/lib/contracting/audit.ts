/** Hash-chained, append-only audit entries. Each entry commits to the previous one, so a deleted or edited entry breaks the chain. */
import type { AuditDraft } from "./commands";
import type { AuditEvent, AuditHead, Role } from "./types";

async function sha256(text: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return [...bytes].map(b => b.toString(16).padStart(2, "0")).join("");
}

const body = (e: Omit<AuditEvent, "hash">) => JSON.stringify([e.seq, e.at, e.actorId, e.role, e.action, e.resource, e.summary, e.reason ?? "", e.prevHash]);

export async function chain(head: AuditHead, drafts: AuditDraft[], actorId: string, role: Role, at: string) {
  const events: AuditEvent[] = [];
  let { count, lastHash } = head;
  for (const draft of drafts) {
    const event = { seq: ++count, at, actorId, role, ...draft, prevHash: lastHash };
    lastHash = await sha256(body(event));
    events.push({ ...event, hash: lastHash });
  }
  return { events, head: { count, lastHash } };
}

/** Returns the sequence number of the first broken link, or null when the whole chain verifies. */
export async function verifyChain(events: AuditEvent[]) {
  let prev = "genesis";
  for (const event of events) {
    if (event.prevHash !== prev || event.hash !== await sha256(body(event))) return event.seq;
    prev = event.hash;
  }
  return null;
}
