import { getPacificaAccess } from "../../lib/clerk-access";
import { getPlatformFeatures } from "../../lib/platform-feature-store";
import { applyCommand, readAudit, readContracting } from "../../lib/contracting/store";
import { rolesFor, type Actor } from "../../lib/contracting/roles";
import { viewFor } from "../../lib/contracting/view";
import { ContractingError } from "../../lib/contracting/types";

export const runtime = "nodejs";
const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { "Cache-Control": "no-store" } });

/** Resolves the caller from the server session only. Organization, role and ids from the client are never trusted. */
async function caller(): Promise<{ workspaceId: string; actor: Actor } | Response> {
  if (!(await getPlatformFeatures()).contracting) return json({ error: "Contracting is turned off.", code: "DISABLED" }, 404);
  const access = await getPacificaAccess();
  if (!access.allowed || !access.userId || !access.accountUserId) return json({ error: "Sign in to continue.", code: "UNAUTHENTICATED" }, 401);
  const workspaceRole = access.role === "owner" && access.accountUserId === access.userId ? "owner" : access.role === "manager" ? "manager" : "agent";
  return { workspaceId: access.userId, actor: { userId: access.accountUserId, email: access.email, displayName: access.displayName || access.email, workspaceRole } };
}

function failure(error: unknown) {
  if (error instanceof ContractingError) {
    const extra = error as ContractingError & { fields?: unknown; problems?: unknown };
    return json({ error: error.message, code: error.code, ...(extra.fields ? { fields: extra.fields } : {}), ...(extra.problems ? { problems: extra.problems } : {}) }, error.status);
  }
  console.error("[contracting] request failed", error instanceof Error ? error.message : "unknown error");
  return json({ error: "Contracting is temporarily unavailable. Nothing was changed. Try again.", code: "UNAVAILABLE", retry: true }, 503);
}

export async function GET() {
  try {
    const who = await caller();
    if (who instanceof Response) return who;
    const { state } = await readContracting(who.workspaceId);
    const view = viewFor(state, who.actor);
    const audit = view.staff ? await readAudit(who.workspaceId, 100) : [];
    return json({ ...view, audit: audit.reverse(), serverTime: new Date().toISOString() });
  } catch (error) { return failure(error); }
}

export async function POST(request: Request) {
  try {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) return json({ error: "Invalid origin.", code: "FORBIDDEN" }, 403);
    if (!(request.headers.get("content-type") || "").includes("application/json")) return json({ error: "Send JSON.", code: "INVALID_INPUT" }, 415);
    const who = await caller();
    if (who instanceof Response) return who;
    const text = await request.text();
    if (text.length > 64_000) return json({ error: "That request is too large.", code: "INVALID_INPUT" }, 413);
    let command: unknown;
    try { command = JSON.parse(text); } catch { return json({ error: "Send valid JSON.", code: "INVALID_INPUT" }, 400); }
    if (!command || typeof command !== "object" || Array.isArray(command) || typeof (command as { type?: unknown }).type !== "string")
      return json({ error: "Choose an action.", code: "INVALID_INPUT" }, 400);
    const cmd = command as { type: string; [key: string]: unknown };
    if (cmd.type === "demo.load" && process.env.CONTRACTING_ALLOW_DEMO === "false") return json({ error: "Demonstration data is disabled here.", code: "FORBIDDEN" }, 403);
    const outcome = await applyCommand(who.workspaceId, who.actor, cmd);
    const view = viewFor(outcome.state, who.actor);
    return json({ ok: true, result: outcome.result ?? null, roles: rolesFor(outcome.state, who.actor), view });
  } catch (error) { return failure(error); }
}
