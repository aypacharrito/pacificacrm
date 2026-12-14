/**
 * Who may be bound to a workspace as a teammate.
 *
 * Adding a teammate writes `pacificaWorkspaceId` into that person's Clerk account, which moves their sign-in into the
 * inviting workspace. Without these checks any paying owner (or a manager) could type another customer's email and
 * take that customer's sign-in over: the victim would land in the attacker's workspace and lose sight of their own
 * data. A person can therefore only be added while they are not on another team, do not run their own workspace
 * (data or a paid plan) and are not a Pacifica administrator.
 */
export type TeamBindingCheck = {
  workspaceId: string;
  targetId: string;
  /** The target's current `pacificaWorkspaceId` (empty when they are on no team). */
  currentWorkspace: string;
  /** A platform owner or admin email is on the target account. */
  protectedAccount: boolean;
  /** The target already has their own stored workspace with contacts or calls. */
  ownsData: boolean;
  /** The target pays for their own Pacifica plan. */
  pays: boolean;
};

export function teamBindingRefusal(check: TeamBindingCheck): string | null {
  if (!check.targetId || check.targetId === check.workspaceId) return "The workspace owner is already included.";
  if (check.protectedAccount) return "That account can’t be added to a team.";
  const current = cleanWorkspaceId(check.currentWorkspace);
  if (current && current !== check.workspaceId) return "That person is on another Pacifica team. They need to leave it before you can add them.";
  if (current === check.workspaceId) return null; // already on this team: changing their role or seat is fine
  if (check.ownsData) return "That person runs their own Pacifica workspace. Ask them to move their contacts first, or invite a different sign-in.";
  if (check.pays) return "That person has their own Pacifica plan. Ask them to cancel it before joining your team.";
  return null;
}

/** Only clear a teammate's binding when it still points at this workspace, so a removal never unbinds another team. */
export function bindingBelongsTo(currentWorkspace: unknown, workspaceId: string) {
  return cleanWorkspaceId(currentWorkspace) === workspaceId;
}

export function cleanWorkspaceId(value: unknown) {
  return String(value || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 160);
}
