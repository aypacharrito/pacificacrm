import type {WorkspaceProfile} from "./workspace-profile";

const same = (left:unknown, right:unknown) => JSON.stringify(left) === JSON.stringify(right);

/** Settings a window didn't change must not overwrite newer ones. Each window sends the settings it last loaded or
 *  saved (base) with its save: a setting equal to base wasn't changed there, so the stored value stays. This is what
 *  kept Cove's National General address from being undone by another open Pacifica window saving an older copy. */
export function rebaseProfile(current:WorkspaceProfile, incoming:WorkspaceProfile, base:WorkspaceProfile|null|undefined):WorkspaceProfile {
  if (!base) return incoming;
  const result = {...incoming} as Record<string, unknown>;
  const stored = current as unknown as Record<string, unknown>, before = base as unknown as Record<string, unknown>;
  for (const key of Object.keys(result)) if (same(result[key], before[key]) && key in stored) result[key] = stored[key];
  return result as WorkspaceProfile;
}
