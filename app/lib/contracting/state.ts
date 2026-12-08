import { seedTemplates } from "./templates";
import type { ContractingState, OwnerDecision } from "./types";

/** Owner decisions from 10_Operating_Toolkit_and_Forecast.xlsx, sheet "Owner Decisions". All start not started. */
export const OWNER_DECISIONS: Omit<OwnerDecision, "status" | "version">[] = [
  { id: "OD-01", title: "Legal agency identity", affects: "Agreements, entity licensing, carrier relationships", accountable: "Owner / counsel" },
  { id: "OD-02", title: "CRM ownership and services", affects: "Data roles, technology-company relationship", accountable: "Owner / counsel" },
  { id: "OD-03", title: "Verified license baseline", affects: "Entity and producer authority, freshness policy", accountable: "Licensing lead" },
  { id: "OD-04", title: "Existing distribution authority", affects: "Carrier relationships, appointments, delegated powers", accountable: "Owner / contracting" },
  { id: "OD-05", title: "Initial launch lanes", affects: "Which states, lines, and carrier routes producers can request", accountable: "Owner / practice leads" },
  { id: "OD-06", title: "Worker classification", affects: "Agreement selection (LH-01 / PC-01)", accountable: "Counsel / owner" },
  { id: "OD-07", title: "Compensation economics", affects: "Commission schedules (04, 05, 19), ledger rules", accountable: "Owner / finance" },
  { id: "OD-08", title: "Book and servicing rights", affects: "Book agreements (08), termination (09)", accountable: "Owner / counsel" },
  { id: "OD-09", title: "Advances and recovery", affects: "Optional advance election (06), reserves", accountable: "Owner / finance" },
  { id: "OD-10", title: "Insurance and security", affects: "E&O minimums (15), bonds, LLC security", accountable: "Owner / risk" },
  { id: "OD-11", title: "Named accountable people", affects: "Reviewer roles and dual approval", accountable: "Owner" },
  { id: "OD-12", title: "Forecast and funding", affects: "Planning only; never booked as real results", accountable: "Owner / finance" },
  { id: "OD-13", title: "Outreach release", affects: "Any carrier or producer outreach", accountable: "Owner" },
  { id: "OD-14", title: "Production software release", affects: "Turning this module on in production", accountable: "Owner / technical lead" },
];

export function emptyState(workspaceId: string): ContractingState {
  return {
    schema: 1, version: 0, workspaceId, settings: {}, auditHead: { count: 0, lastHash: "genesis" },
    roleGrants: [], decisions: OWNER_DECISIONS.map(d => ({ ...d, status: "not_started", version: 1 })),
    agencyEntities: [], producers: [], applications: [], licenses: [], verifications: [], insurers: [], relationships: [],
    brokerRoutes: [], appointmentRequests: [], appointments: [], trainingRequirements: [], trainingCompletions: [], coverages: [],
    contracts: [], holds: [], hierarchy: [], templates: seedTemplates(),
  };
}

/** Restores a stored aggregate, filling collections added in later versions. Refuses another tenant's data. */
export function loadState(raw: unknown, workspaceId: string): ContractingState {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return emptyState(workspaceId);
  const value = raw as Partial<ContractingState>;
  if (value.workspaceId !== workspaceId) throw new Error("Contracting data belongs to a different workspace.");
  const base = emptyState(workspaceId);
  const out = { ...base, ...value } as ContractingState;
  for (const key of Object.keys(base) as (keyof ContractingState)[]) {
    if (Array.isArray(base[key]) && !Array.isArray(out[key])) (out as Record<string, unknown>)[key] = base[key];
  }
  return out;
}
