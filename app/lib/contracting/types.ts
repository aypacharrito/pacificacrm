/**
 * Contracting module: domain types.
 *
 * Every record lives inside one tenant aggregate (one per Pacifica workspace), so a
 * cross-tenant reference is structurally impossible: ids are only resolved inside the
 * caller's own aggregate, which the server picks from the signed-in session.
 *
 * Business dates are date-only strings (YYYY-MM-DD) interpreted in the jurisdiction's
 * context, never converted through a browser time zone. Event times are UTC ISO strings.
 * Intervals are inclusive of the start date and exclusive of the end date.
 */

import type { TemplateVersion } from "./templates";

export type ISODate = string; // YYYY-MM-DD business date
export type ISOTime = string; // UTC timestamp

export const LINES = ["life", "health", "accident", "medicare", "annuity", "auto", "home", "commercial", "specialty"] as const;
export type Line = typeof LINES[number];
export const LINE_FAMILY: Record<Line, "LH" | "PC"> = {
  life: "LH", health: "LH", accident: "LH", medicare: "LH", annuity: "LH",
  auto: "PC", home: "PC", commercial: "PC", specialty: "PC",
};
export const LINE_LABEL: Record<Line, string> = {
  life: "Life", health: "Health", accident: "Accident", medicare: "Medicare", annuity: "Fixed annuity",
  auto: "Personal auto", home: "Homeowners", commercial: "Commercial P&C", specialty: "Specialty",
};
export const STATES = ["AL","AK","AZ","AR","CA","CO","CT","DE","DC","FL","GA","HI","ID","IL","IN","IA","KS","KY","LA","ME","MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ","NM","NY","NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT","VA","WA","WV","WI","WY","PR"] as const;
export type Jurisdiction = typeof STATES[number];

/** Internal contracting roles. Labels map onto Pacifica's existing owner/manager/agent roles. */
export const ROLES = ["applicant", "producer", "subagency_admin", "licensing_specialist", "compliance_officer",
  "contract_admin", "finance_preparer", "finance_approver", "owner", "auditor"] as const;
export type Role = typeof ROLES[number];

export type RoleGrant = {
  id: string; userId: string; role: Role; grantedBy: string; validFrom: ISOTime; validTo?: ISOTime; reason: string;
};

/** Marks any record created from demonstration fixtures. Synthetic evidence can never authorize real activity. */
export type Provenance = { synthetic?: true };

export type DecisionStatus = "not_started" | "in_review" | "decided" | "blocked";
export type OwnerDecision = {
  id: string; title: string; affects: string; accountable: string; status: DecisionStatus;
  decision?: string; evidence?: string; decidedBy?: string; decidedAt?: ISOTime; version: number;
};

export type AgencyEntity = Provenance & {
  id: string; legalName: string; dba?: string; entityType: string; residentState: Jurisdiction; npn?: string; status: "draft" | "active" | "inactive";
};

export type ProducerProfile = Provenance & {
  id: string; userId: string; legalName: string; email: string; npn?: string; residentState?: Jurisdiction;
  /** Agency admission only. Never implies authority to sell anything. */
  admission: "applicant" | "admitted" | "suspended" | "terminated";
  npnMatch?: { method: "manual_official_lookup" | "nipr_pdb"; matchedAt: ISOTime; by: string; nameMatches: boolean; note?: string };
  createdAt: ISOTime;
};

export type ApplicationStatus = "draft" | "submitted" | "review" | "needs_information" | "approved" | "declined" | "withdrawn";
export type ApplicationAnswers = Record<string, string | string[] | boolean>;
export type ApplicationSnapshot = { version: number; questionSet: string; answers: ApplicationAnswers; submittedAt: ISOTime };
export type ApplicationDecision = { at: ISOTime; by: string; from: ApplicationStatus; to: ApplicationStatus; reason: string };
export type Application = Provenance & {
  id: string; producerId: string; questionSet: string; status: ApplicationStatus; draft: ApplicationAnswers;
  snapshots: ApplicationSnapshot[]; decisions: ApplicationDecision[]; reviewerId?: string; updatedAt: ISOTime; version: number;
};

export type LicenseStatus = "reported" | "verified_active" | "inactive" | "expired" | "suspended" | "not_found";
export type License = Provenance & {
  id: string; subjectType: "producer" | "agency"; subjectId: string; jurisdiction: Jurisdiction; licenseNumber: string;
  licenseClass: "resident" | "nonresident"; lines: Line[]; status: LicenseStatus; effectiveDate?: ISODate; expirationDate?: ISODate;
  lastVerificationId?: string; createdBy: string; createdAt: ISOTime;
};

export type VerificationSource = "manual_official_lookup" | "nipr_pdb" | "regulator_letter" | "carrier_notice";
export type VerificationResult = "verified_active" | "inactive" | "expired" | "suspended" | "not_found" | "mismatch" | "source_unavailable";
export type VerificationEvent = Provenance & {
  id: string; licenseId: string; source: VerificationSource; result: VerificationResult; checkedAt: ISOTime; validAsOf: ISODate;
  linesConfirmed: Line[]; expirationDate?: ISODate; reference: string; note?: string; reviewerId: string;
};

export type Insurer = Provenance & { id: string; legalName: string; naic?: string; group?: string; domicile?: Jurisdiction };

export type AuthorityType = "solicit" | "submit_applications" | "quote" | "bind" | "collect_premium" | "appoint_subproducers" | "restricted_resources";
export type AuthorityGrant = { type: AuthorityType; lines: Line[]; jurisdictions: Jurisdiction[]; limits?: string; evidence: string; validFrom: ISODate; validTo?: ISODate };

/** The agency's documented route to an insurer. Outreach prospects are never relationships. */
export type CarrierRelationship = Provenance & {
  id: string; agencyEntityId: string; insurerId: string; upstreamParty?: string; agreementRef: string;
  jurisdictions: Jurisdiction[]; lines: Line[]; status: "draft" | "active" | "suspended" | "terminated";
  validFrom: ISODate; validTo?: ISODate; grants: AuthorityGrant[]; requestChannel: "manual" | "carrier_portal" | "upstream_email";
};

export type BrokerRoute = Provenance & {
  id: string; producerId: string; agencyEntityId: string; jurisdiction: Jurisdiction; lines: Line[]; basis: string;
  approvedBy: string; approvedAt: ISOTime; validFrom: ISODate; validTo?: ISODate;
};

export type AppointmentStatus = "eligibility_review" | "ready_for_submission" | "submitted" | "carrier_review" | "needs_information"
  | "approved" | "declined" | "cancelled";
export type CarrierEvidence = { reference: string; receivedAt: ISOTime; description: string; recordedBy: string };
export type AppointmentRequest = Provenance & {
  id: string; producerId: string; relationshipId: string; jurisdiction: Jurisdiction; lines: Line[]; status: AppointmentStatus;
  requestedAt: ISOTime; submittedAt?: ISOTime; submissionRef?: string; history: { at: ISOTime; by: string; to: AppointmentStatus; note: string }[];
  evidence: CarrierEvidence[]; version: number;
};
export type Appointment = Provenance & {
  id: string; requestId: string; producerId: string; insurerId: string; relationshipId: string; jurisdiction: Jurisdiction; lines: Line[];
  carrierCode?: string; effectiveDate: ISODate; terminatedDate?: ISODate; status: "effective" | "suspended" | "terminated"; evidence: CarrierEvidence;
};

export type TrainingKind = "agency_orientation" | "product_education" | "insurer_training" | "medicare_annual" | "aml";
export type TrainingRequirement = Provenance & {
  id: string; title: string; kind: TrainingKind; jurisdictions: Jurisdiction[] | "all"; lines: Line[]; insurerId?: string; planYear?: number;
  requiresCarrierAcceptance: boolean; validityDays?: number; ruleSource: string; status: "proposed" | "approved";
};
export type TrainingCompletion = Provenance & {
  id: string; producerId: string; requirementId: string; provider: string; completedOn: ISODate; expiresOn?: ISODate; evidence: string;
  status: "submitted" | "provider_verified" | "rejected"; verifiedBy?: string; carrierAcceptedAt?: ISOTime; carrierAcceptanceRef?: string;
};

export type Coverage = Provenance & {
  id: string; subjectType: "producer" | "agency"; subjectId: string; type: "eo" | "bond" | "cyber" | "llc_security";
  insurer: string; policyRef: string; perClaimMinor?: number; aggregateMinor?: number; effectiveDate: ISODate; expirationDate: ISODate;
  evidence: string; verifiedBy?: string;
};

export type ContractStatus = "draft" | "internal_approved" | "ready_to_send" | "sent" | "viewed" | "signed_by_producer"
  | "countersigned" | "complete" | "declined" | "expired" | "voided";
export type SignatureEvidence =
  | { kind: "provider"; provider: string; envelopeId: string; documentSha256: string; certificateRef: string; verifiedEventIds: string[] }
  | { kind: "wet_ink"; uploadRef: string; documentSha256: string; reviewerId: string; reviewedAt: ISOTime };
export type ContractInstance = Provenance & {
  id: string; producerId: string; family: "LH" | "PC"; templateVersionIds: string[]; termsSha256: string; status: ContractStatus;
  effectiveDate?: ISODate; signature?: SignatureEvidence; history: { at: ISOTime; by: string; to: ContractStatus; note: string }[];
};

export type Hold = Provenance & {
  id: string; producerId: string; jurisdictions: Jurisdiction[] | "all"; lines: Line[] | "all"; reason: string; placedBy: string; placedAt: ISOTime; releasedAt?: ISOTime;
};

export type HierarchyRelation = "supervision" | "economic_override" | "carrier_contracting" | "servicing" | "document_access";
export type HierarchyEdge = Provenance & {
  id: string; childId: string; parentId: string; relation: HierarchyRelation; validFrom: ISODate; validTo?: ISODate; approvedBy: string; scope?: string;
};

export type Settings = {
  /** Days a successful verification stays fresh. Unset means the owner has not adopted a policy, so checks need review. */
  verificationFreshnessDays?: number; freshnessSetBy?: string;
};

export type AuditHead = { count: number; lastHash: string };
export type AuditEvent = {
  seq: number; at: ISOTime; actorId: string; role: Role; action: string; resource: string; summary: string; reason?: string; prevHash: string; hash: string;
};

export type ContractingState = {
  schema: 1; version: number; workspaceId: string; settings: Settings; auditHead: AuditHead;
  roleGrants: RoleGrant[]; decisions: OwnerDecision[]; agencyEntities: AgencyEntity[]; producers: ProducerProfile[];
  applications: Application[]; licenses: License[]; verifications: VerificationEvent[]; insurers: Insurer[];
  relationships: CarrierRelationship[]; brokerRoutes: BrokerRoute[]; appointmentRequests: AppointmentRequest[]; appointments: Appointment[];
  trainingRequirements: TrainingRequirement[]; trainingCompletions: TrainingCompletion[]; coverages: Coverage[];
  contracts: ContractInstance[]; holds: Hold[]; hierarchy: HierarchyEdge[]; templates: TemplateVersion[];
};

export class ContractingError extends Error {
  constructor(public code: string, message: string, public status = 400) { super(message); }
}
