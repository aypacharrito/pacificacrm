/**
 * Effective-dated hierarchy edges. Supervision, economic overrides, carrier contracting,
 * servicing, and document access are separate relations: one never implies another.
 */
import { overlaps } from "./dates";
import type { HierarchyEdge } from "./types";

type Candidate = Pick<HierarchyEdge, "childId" | "parentId" | "relation" | "validFrom" | "validTo" | "scope">;

/** Returns a plain-English problem, or null when the edge is valid. */
export function validateEdge(existing: HierarchyEdge[], edge: Candidate): string | null {
  if (edge.childId === edge.parentId) return "A producer can't report to themselves.";
  if (edge.validTo && edge.validTo <= edge.validFrom) return "The end date must be after the start date.";
  const sameRelation = existing.filter(e => e.relation === edge.relation && (e.scope ?? "") === (edge.scope ?? "")
    && overlaps(e.validFrom, e.validTo, edge.validFrom, edge.validTo));
  if (sameRelation.some(e => e.childId === edge.childId))
    return "This producer already has a parent for this relationship during those dates. End the current one first.";
  // Cycle check: walk up from the proposed parent over edges active in the same window.
  const parents = new Map<string, string[]>();
  for (const e of sameRelation) parents.set(e.childId, [...(parents.get(e.childId) ?? []), e.parentId]);
  const seen = new Set<string>();
  const stack = [edge.parentId];
  while (stack.length) {
    const id = stack.pop()!;
    if (id === edge.childId) return "That change would create a loop in the hierarchy.";
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(parents.get(id) ?? []));
  }
  return null;
}

/** The chain of parents for a producer on a date, nearest first. Used to freeze attribution at sale time. */
export function chainOn(edges: HierarchyEdge[], producerId: string, relation: HierarchyEdge["relation"], date: string) {
  const chain: string[] = [];
  let current = producerId;
  for (let i = 0; i < 50; i++) {
    const edge = edges.find(e => e.relation === relation && e.childId === current && e.validFrom <= date && (!e.validTo || date < e.validTo));
    if (!edge || chain.includes(edge.parentId)) break;
    chain.push(edge.parentId);
    current = edge.parentId;
  }
  return chain;
}
