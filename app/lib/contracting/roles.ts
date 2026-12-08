/**
 * Who can do what. Deny by default; every command names the roles allowed to run it, and
 * self-approval is refused separately in the command itself.
 */
import type { ContractingState, Role } from "./types";

export type Actor = { userId: string; email: string; displayName: string; workspaceRole: "owner" | "manager" | "agent" };

/** The Pacifica workspace owner is the agency owner. Everyone else starts as an applicant until granted a role. */
export function rolesFor(state: ContractingState, actor: Actor, now = new Date()): Role[] {
  const at = now.toISOString();
  const granted = state.roleGrants.filter(g => g.userId === actor.userId && g.validFrom <= at && (!g.validTo || at < g.validTo)).map(g => g.role);
  const roles = new Set<Role>(granted);
  if (actor.workspaceRole === "owner") roles.add("owner");
  const producer = state.producers.find(p => p.userId === actor.userId);
  if (producer?.admission === "admitted") roles.add("producer");
  if (!roles.size) roles.add("applicant");
  return [...roles];
}

export const REVIEWERS: Role[] = ["owner", "licensing_specialist", "compliance_officer"];
export const STAFF: Role[] = ["owner", "licensing_specialist", "compliance_officer", "contract_admin", "finance_preparer", "finance_approver", "auditor"];
export const SEES_RESTRICTED: Role[] = ["owner", "compliance_officer"];

export const PERMISSIONS: Record<string, Role[] | "self"> = {
  "producer.start": "self",
  "application.saveDraft": "self",
  "application.submit": "self",
  "application.withdraw": "self",
  "license.add": "self",
  "training.complete": "self",
  "coverage.add": "self",
  "appointment.request": "self",
  "eligibility.check": "self",
  "application.review": REVIEWERS,
  "license.addAgency": ["owner", "licensing_specialist"],
  "license.verify": ["owner", "licensing_specialist"],
  "npn.match": ["owner", "licensing_specialist"],
  "appointment.transition": ["owner", "licensing_specialist"],
  "appointment.recordApproval": ["owner", "licensing_specialist"],
  "training.verify": ["owner", "licensing_specialist", "compliance_officer"],
  "training.carrierAccept": ["owner", "licensing_specialist"],
  "training.requirement": ["owner", "compliance_officer"],
  "coverage.verify": ["owner", "licensing_specialist", "compliance_officer"],
  "hold.place": ["owner", "compliance_officer"],
  "hold.release": ["owner", "compliance_officer"],
  "brokerRoute.save": ["owner", "compliance_officer"],
  "template.approve": ["owner"],
  "contract.prepare": ["owner", "contract_admin"],
  "contract.recordWetSignature": ["owner", "contract_admin"],
  "entity.save": ["owner"],
  "insurer.save": ["owner"],
  "relationship.save": ["owner"],
  "hierarchy.add": ["owner"],
  "decision.record": ["owner"],
  "settings.update": ["owner"],
  "role.grant": ["owner"],
  "role.revoke": ["owner"],
  "demo.load": ["owner"],
};

export function allowed(roles: Role[], action: string) {
  const rule = PERMISSIONS[action];
  if (!rule) return false;
  if (rule === "self") return true; // the command itself restricts to the caller's own records
  return roles.some(r => rule.includes(r));
}

export const isStaff = (roles: Role[]) => roles.some(r => STAFF.includes(r));
