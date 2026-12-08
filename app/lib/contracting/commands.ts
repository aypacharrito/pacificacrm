/**
 * Every change to contracting data goes through run(): a pure function that checks the
 * caller's roles, validates input, refuses self-approval, and returns the next state plus
 * the audit entries to append atomically with it. No I/O and no external side effects here.
 */
import { cleanAnswers, QUESTION_SET, validateAnswers, visibleAnswers } from "./application";
import { isDate } from "./dates";
import { evaluate, type ProtectedAction } from "./eligibility";
import { validateEdge } from "./hierarchy";
import { allowed, rolesFor, type Actor } from "./roles";
import { packetProblems } from "./templates";
import { buildDemo } from "./fixtures";
import {
  ContractingError, LINES, ROLES, STATES,
  type Application, type ApplicationStatus, type AppointmentStatus, type AuthorityGrant, type AuthorityType, type ContractingState,
  type Jurisdiction, type License, type Line, type ProducerProfile, type Role, type VerificationResult, type VerificationSource,
} from "./types";

export type Command = { type: string; [key: string]: unknown };
export type AuditDraft = { action: string; resource: string; summary: string; reason?: string };
export type Outcome = { state: ContractingState; audit: AuditDraft[]; result?: unknown };

const fail = (code: string, message: string, status = 400): never => { throw new ContractingError(code, message, status); };
const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replaceAll("-", "").slice(0, 20)}`;
function text(v: unknown, label: string, max = 200, required = true): string {
  const s = typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max) : "";
  if (required && !s) fail("INVALID_INPUT", `${label} is required.`);
  return s;
}
function jurisdiction(v: unknown): Jurisdiction {
  return (STATES as readonly string[]).includes(String(v)) ? v as Jurisdiction : fail("INVALID_INPUT", "Choose a valid state.");
}
function lines(v: unknown): Line[] {
  const out = Array.isArray(v) ? [...new Set(v.filter((x): x is Line => (LINES as readonly string[]).includes(String(x))))] : [];
  return out.length ? out : fail("INVALID_INPUT", "Choose at least one line.");
}
function date(v: unknown, label: string, required = true): string | undefined {
  if (!required && (v === undefined || v === "" || v === null)) return undefined;
  return isDate(v) ? v : fail("INVALID_INPUT", `${label} must be a valid date (YYYY-MM-DD).`);
}
function minor(v: unknown, label: string): number | undefined {
  if (v === undefined || v === "" || v === null) return undefined;
  const n = Number(v);
  return Number.isSafeInteger(n) && n >= 0 ? n : fail("INVALID_INPUT", `${label} must be a whole number of cents.`);
}

function ownProducer(state: ContractingState, actor: Actor) {
  return state.producers.find(p => p.userId === actor.userId) ?? fail("NO_PROFILE", "Start your producer application first.", 404);
}
function producerById(state: ContractingState, id: unknown) {
  return state.producers.find(p => p.id === id) ?? fail("NOT_FOUND", "That producer wasn't found.", 404);
}
function notSelf(actor: Actor, producer: ProducerProfile) {
  if (producer.userId === actor.userId) fail("SELF_APPROVAL", "You can't review or verify your own record. Another reviewer has to do it.", 403);
}
function replace<T extends { id: string }>(list: T[], item: T) { return list.map(x => x.id === item.id ? item : x); }

const APPLICATION_TRANSITIONS: Record<ApplicationStatus, ApplicationStatus[]> = {
  draft: [], submitted: ["review", "needs_information", "approved", "declined"], review: ["needs_information", "approved", "declined"],
  needs_information: [], approved: [], declined: [], withdrawn: [],
};
const APPOINTMENT_TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  eligibility_review: ["ready_for_submission", "needs_information", "cancelled"],
  ready_for_submission: ["submitted", "cancelled"],
  submitted: ["carrier_review", "needs_information", "declined", "cancelled"],
  carrier_review: ["needs_information", "declined", "cancelled"],
  needs_information: ["eligibility_review", "ready_for_submission", "submitted", "cancelled"],
  approved: [], declined: [], cancelled: [],
};
const AUTHORITY_TYPES: AuthorityType[] = ["solicit", "submit_applications", "quote", "bind", "collect_premium", "appoint_subproducers", "restricted_resources"];

export function run(state: ContractingState, actor: Actor, command: Command, now = new Date()): Outcome {
  const at = now.toISOString();
  const roles = rolesFor(state, actor, now);
  if (!allowed(roles, command.type)) fail("FORBIDDEN", "Your role can't do that.", 403);
  const s: ContractingState = { ...state };
  const c = command;
  const audit: AuditDraft[] = [];
  const log = (action: string, resource: string, summary: string, reason?: string) => audit.push({ action, resource, summary, ...(reason ? { reason } : {}) });
  let result: unknown;

  switch (c.type) {
    case "producer.start": {
      const existing = s.producers.find(p => p.userId === actor.userId);
      if (existing) { result = { producerId: existing.id }; break; }
      const producer: ProducerProfile = { id: newId("prd"), userId: actor.userId, legalName: actor.displayName || actor.email, email: actor.email, admission: "applicant", createdAt: at };
      const application: Application = { id: newId("app"), producerId: producer.id, questionSet: QUESTION_SET, status: "draft",
        draft: { legalName: producer.legalName, email: actor.email }, snapshots: [], decisions: [], updatedAt: at, version: 1 };
      s.producers = [...s.producers, producer]; s.applications = [...s.applications, application];
      log("producer.start", producer.id, "Started a producer application (applicant scope only).");
      result = { producerId: producer.id };
      break;
    }
    case "application.saveDraft":
    case "application.submit": {
      const producer = ownProducer(s, actor);
      const app = s.applications.find(a => a.producerId === producer.id) ?? fail("NOT_FOUND", "Application not found.", 404);
      if (!["draft", "needs_information"].includes(app.status)) fail("LOCKED", "This application is with a reviewer and can't be edited right now.", 409);
      if (c.expectedVersion !== undefined && c.expectedVersion !== app.version) fail("CONFLICT", "This application changed in another window. Reload and try again.", 409);
      const draft = cleanAnswers(c.answers);
      if (c.type === "application.saveDraft") {
        s.applications = replace(s.applications, { ...app, draft, updatedAt: at, version: app.version + 1 });
        log("application.saveDraft", app.id, "Saved application draft.");
        break;
      }
      const answers = visibleAnswers(draft);
      const errors = validateAnswers(answers);
      if (Object.keys(errors).length) throw Object.assign(new ContractingError("INCOMPLETE", "Some answers need attention."), { fields: errors });
      const snapshot = { version: app.snapshots.length + 1, questionSet: QUESTION_SET, answers, submittedAt: at };
      const next: Application = { ...app, draft: answers, status: "submitted", snapshots: [...app.snapshots, snapshot], updatedAt: at, version: app.version + 1,
        decisions: [...app.decisions, { at, by: actor.userId, from: app.status, to: "submitted", reason: app.status === "needs_information" ? "Resubmitted with corrections." : "Submitted." }] };
      s.applications = replace(s.applications, next);
      s.producers = replace(s.producers, { ...producer, legalName: String(answers.legalName), npn: String(answers.npn), residentState: answers.residentState as Jurisdiction });
      log("application.submit", app.id, `Submitted application version ${snapshot.version}.`);
      break;
    }
    case "application.withdraw": {
      const producer = ownProducer(s, actor);
      const app = s.applications.find(a => a.producerId === producer.id) ?? fail("NOT_FOUND", "Application not found.", 404);
      if (["approved", "declined", "withdrawn"].includes(app.status)) fail("LOCKED", "This application is already closed.", 409);
      s.applications = replace(s.applications, { ...app, status: "withdrawn", updatedAt: at, version: app.version + 1,
        decisions: [...app.decisions, { at, by: actor.userId, from: app.status, to: "withdrawn", reason: text(c.reason, "Reason", 500, false) || "Withdrawn by applicant." }] });
      log("application.withdraw", app.id, "Applicant withdrew the application.");
      break;
    }
    case "application.review": {
      const app = s.applications.find(a => a.id === c.applicationId) ?? fail("NOT_FOUND", "Application not found.", 404);
      const producer = producerById(s, app.producerId);
      notSelf(actor, producer);
      if (c.expectedVersion !== app.version) fail("CONFLICT", "Another reviewer changed this application. Reload to see their decision.", 409);
      const to = c.to as ApplicationStatus;
      if (!APPLICATION_TRANSITIONS[app.status].includes(to)) fail("INVALID_TRANSITION", `An application that is ${app.status.replace("_", " ")} can't move to ${String(to).replace("_", " ")}.`, 409);
      const reason = text(c.reason, "A reason", 1000, to !== "review");
      s.applications = replace(s.applications, { ...app, status: to, reviewerId: actor.userId, updatedAt: at, version: app.version + 1,
        decisions: [...app.decisions, { at, by: actor.userId, from: app.status, to, reason: reason || "Review started." }] });
      if (to === "approved") s.producers = replace(s.producers, { ...producer, admission: "admitted" });
      log("application.review", app.id, `Application moved from ${app.status} to ${to}.`, reason);
      break;
    }
    case "license.add":
    case "license.addAgency": {
      const agency = c.type === "license.addAgency";
      const subjectId = agency ? (s.agencyEntities.find(e => e.id === c.entityId) ?? fail("NOT_FOUND", "Agency entity not found.", 404)).id : ownProducer(s, actor).id;
      const st = jurisdiction(c.jurisdiction);
      const number = text(c.licenseNumber, "License number", 40);
      if (s.licenses.some(l => l.subjectId === subjectId && l.jurisdiction === st && l.licenseNumber === number)) fail("DUPLICATE", "That license is already on file.", 409);
      const license: License = { id: newId("lic"), subjectType: agency ? "agency" : "producer", subjectId, jurisdiction: st, licenseNumber: number,
        licenseClass: c.licenseClass === "nonresident" ? "nonresident" : "resident", lines: lines(c.lines), status: "reported",
        expirationDate: date(c.expirationDate, "Expiration date", false), createdBy: actor.userId, createdAt: at };
      s.licenses = [...s.licenses, license];
      log(c.type, license.id, `Added ${st} ${license.subjectType} license (not yet verified).`);
      result = { licenseId: license.id };
      break;
    }
    case "license.verify": {
      const license = s.licenses.find(l => l.id === c.licenseId) ?? fail("NOT_FOUND", "License not found.", 404);
      if (license.subjectType === "producer") notSelf(actor, producerById(s, license.subjectId));
      const sources: VerificationSource[] = ["manual_official_lookup", "nipr_pdb", "regulator_letter", "carrier_notice"];
      const results: VerificationResult[] = ["verified_active", "inactive", "expired", "suspended", "not_found", "mismatch", "source_unavailable"];
      const source = sources.includes(c.source as VerificationSource) ? c.source as VerificationSource : fail("INVALID_INPUT", "Choose the verification source.");
      if (source === "nipr_pdb") fail("NOT_CONNECTED", "NIPR isn't connected. Record a manual check from the official state lookup instead.", 409);
      const res = results.includes(c.result as VerificationResult) ? c.result as VerificationResult : fail("INVALID_INPUT", "Choose the verification result.");
      const event = { id: newId("ver"), licenseId: license.id, source, result: res, checkedAt: at, validAsOf: date(c.validAsOf, "Checked as of")!,
        linesConfirmed: res === "verified_active" ? lines(c.linesConfirmed) : [], expirationDate: date(c.expirationDate, "Expiration date", false),
        reference: text(c.reference, "Where you checked (URL, report ID, or letter)", 300), note: text(c.note, "Note", 1000, false) || undefined, reviewerId: actor.userId };
      s.verifications = [...s.verifications, event];
      if (res !== "source_unavailable") {
        const status = res === "mismatch" ? "reported" : res;
        s.licenses = replace(s.licenses, { ...license, status, lastVerificationId: event.id, lines: res === "verified_active" ? event.linesConfirmed : license.lines,
          expirationDate: event.expirationDate ?? license.expirationDate });
      } else s.licenses = replace(s.licenses, { ...license, lastVerificationId: event.id });
      log("license.verify", license.id, `Recorded ${source.replaceAll("_", " ")} result: ${res.replaceAll("_", " ")}.`, event.note);
      break;
    }
    case "npn.match": {
      const producer = producerById(s, c.producerId);
      notSelf(actor, producer);
      if (!producer.npn) fail("INVALID_INPUT", "The producer hasn't given an NPN yet.");
      s.producers = replace(s.producers, { ...producer, npnMatch: { method: "manual_official_lookup", matchedAt: at, by: actor.userId,
        nameMatches: c.nameMatches === true, note: text(c.note, "Note", 500, false) || undefined } });
      log("npn.match", producer.id, `Recorded NPN identity match (name ${c.nameMatches === true ? "matches" : "differs"}).`);
      break;
    }
    case "appointment.request": {
      const producer = ownProducer(s, actor);
      if (producer.admission !== "admitted") fail("NOT_ADMITTED", "Your agency application needs to be approved before you can request carrier access.", 409);
      const relationship = s.relationships.find(r => r.id === c.relationshipId && r.status === "active") ?? fail("NOT_AVAILABLE", "That carrier route isn't available through the agency.", 404);
      const st = jurisdiction(c.jurisdiction);
      const ls = lines(c.lines);
      if (!relationship.jurisdictions.includes(st) || ls.some(l => !relationship.lines.includes(l))) fail("OUT_OF_SCOPE", "The agency's agreement with this carrier doesn't cover that state or line.", 409);
      const active = s.appointmentRequests.find(r => r.producerId === producer.id && r.relationshipId === relationship.id && r.jurisdiction === st
        && !["declined", "cancelled", "approved"].includes(r.status));
      if (active) fail("DUPLICATE", "You already have an open request for this carrier and state.", 409);
      const request = { id: newId("apr"), producerId: producer.id, relationshipId: relationship.id, jurisdiction: st, lines: ls, status: "eligibility_review" as const,
        requestedAt: at, history: [{ at, by: actor.userId, to: "eligibility_review" as const, note: "Requested by producer." }], evidence: [], version: 1 };
      s.appointmentRequests = [...s.appointmentRequests, request];
      log("appointment.request", request.id, `Requested ${st} appointment (${ls.join(", ")}). Requested is not appointed.`);
      result = { requestId: request.id };
      break;
    }
    case "appointment.transition": {
      const request = s.appointmentRequests.find(r => r.id === c.requestId) ?? fail("NOT_FOUND", "Request not found.", 404);
      if (c.expectedVersion !== request.version) fail("CONFLICT", "This request changed. Reload and try again.", 409);
      const to = c.to as AppointmentStatus;
      if (!APPOINTMENT_TRANSITIONS[request.status].includes(to)) fail("INVALID_TRANSITION", `Can't move a request from ${request.status.replaceAll("_", " ")} to ${String(to).replaceAll("_", " ")}.`, 409);
      const note = text(c.note, "A note", 1000, ["needs_information", "declined", "cancelled"].includes(to));
      const submissionRef = to === "submitted" ? text(c.submissionRef, "The submission reference or channel record", 200) : request.submissionRef;
      if (to === "declined" && !c.carrierReference) fail("INVALID_INPUT", "Record the carrier's decline reference.");
      const evidence = to === "declined" ? [...request.evidence, { reference: text(c.carrierReference, "Carrier reference"), receivedAt: at, description: note, recordedBy: actor.userId }] : request.evidence;
      s.appointmentRequests = replace(s.appointmentRequests, { ...request, status: to, submissionRef, evidence, ...(to === "submitted" ? { submittedAt: at } : {}),
        history: [...request.history, { at, by: actor.userId, to, note: note || to.replaceAll("_", " ") }], version: request.version + 1 });
      log("appointment.transition", request.id, `Appointment request moved to ${to}.`, note);
      break;
    }
    case "appointment.recordApproval": {
      const request = s.appointmentRequests.find(r => r.id === c.requestId) ?? fail("NOT_FOUND", "Request not found.", 404);
      notSelf(actor, producerById(s, request.producerId));
      if (!["submitted", "carrier_review"].includes(request.status)) fail("INVALID_TRANSITION", "Only a request that was submitted to the carrier can be approved.", 409);
      if (c.expectedVersion !== request.version) fail("CONFLICT", "This request changed. Reload and try again.", 409);
      const relationship = s.relationships.find(r => r.id === request.relationshipId)!;
      const approvedLines = lines(c.approvedLines);
      if (approvedLines.some(l => !request.lines.includes(l))) fail("OUT_OF_SCOPE", "The carrier can only approve lines that were requested.");
      const evidence = { reference: text(c.carrierReference, "The carrier's confirmation reference"), receivedAt: at,
        description: text(c.evidenceDescription, "What the carrier sent (e.g. appointment confirmation email, portal screenshot)", 500), recordedBy: actor.userId };
      const appointment = { id: newId("apt"), requestId: request.id, producerId: request.producerId, insurerId: relationship.insurerId, relationshipId: relationship.id,
        jurisdiction: request.jurisdiction, lines: approvedLines, carrierCode: text(c.carrierCode, "Writing code", 60, false) || undefined,
        effectiveDate: date(c.effectiveDate, "Effective date")!, status: "effective" as const, evidence };
      s.appointments = [...s.appointments, appointment];
      s.appointmentRequests = replace(s.appointmentRequests, { ...request, status: "approved", evidence: [...request.evidence, evidence], version: request.version + 1,
        history: [...request.history, { at, by: actor.userId, to: "approved", note: `Carrier approved ${approvedLines.join(", ")}${approvedLines.length < request.lines.length ? " (partial)" : ""}.` }] });
      log("appointment.recordApproval", appointment.id, `Recorded carrier appointment evidence ${evidence.reference} for ${approvedLines.join(", ")}.`);
      break;
    }
    case "training.requirement": {
      const requirement = { id: newId("trq"), title: text(c.title, "Title"), kind: (["agency_orientation", "product_education", "insurer_training", "medicare_annual", "aml"].includes(String(c.kind)) ? c.kind : fail("INVALID_INPUT", "Choose a training type.")) as "aml",
        jurisdictions: c.jurisdictions === "all" ? "all" as const : (Array.isArray(c.jurisdictions) ? c.jurisdictions.map(jurisdiction) : fail("INVALID_INPUT", "Choose states.")),
        lines: lines(c.lines), insurerId: typeof c.insurerId === "string" && c.insurerId ? c.insurerId : undefined,
        planYear: c.planYear ? Number(c.planYear) : undefined, requiresCarrierAcceptance: c.requiresCarrierAcceptance === true,
        validityDays: c.validityDays ? Number(c.validityDays) : undefined, ruleSource: text(c.ruleSource, "Rule source", 300),
        status: c.approved === true ? "approved" as const : "proposed" as const };
      s.trainingRequirements = [...s.trainingRequirements, requirement];
      log("training.requirement", requirement.id, `Added ${requirement.status} training requirement "${requirement.title}".`);
      break;
    }
    case "training.complete": {
      const producer = ownProducer(s, actor);
      const requirement = s.trainingRequirements.find(t => t.id === c.requirementId) ?? fail("NOT_FOUND", "Training requirement not found.", 404);
      const completion = { id: newId("trc"), producerId: producer.id, requirementId: requirement.id, provider: text(c.provider, "Provider"),
        completedOn: date(c.completedOn, "Completion date")!, expiresOn: date(c.expiresOn, "Expiration date", false), evidence: text(c.evidence, "Certificate reference", 300),
        status: "submitted" as const };
      s.trainingCompletions = [...s.trainingCompletions, completion];
      log("training.complete", completion.id, `Producer reported completing "${requirement.title}" (awaiting verification).`);
      break;
    }
    case "training.verify":
    case "training.carrierAccept": {
      const completion = s.trainingCompletions.find(t => t.id === c.completionId) ?? fail("NOT_FOUND", "Training record not found.", 404);
      notSelf(actor, producerById(s, completion.producerId));
      if (c.type === "training.verify") {
        const status = c.accept === true ? "provider_verified" as const : "rejected" as const;
        s.trainingCompletions = replace(s.trainingCompletions, { ...completion, status, verifiedBy: actor.userId });
        log("training.verify", completion.id, `Training ${status.replace("_", " ")}.`, text(c.note, "Note", 500, false));
      } else {
        if (completion.status !== "provider_verified") fail("INVALID_TRANSITION", "Verify the completion before recording carrier acceptance.", 409);
        s.trainingCompletions = replace(s.trainingCompletions, { ...completion, carrierAcceptedAt: at, carrierAcceptanceRef: text(c.reference, "Carrier ready-to-sell reference") });
        log("training.carrierAccept", completion.id, "Recorded carrier ready-to-sell acceptance.");
      }
      break;
    }
    case "coverage.add": {
      const producer = ownProducer(s, actor);
      const effectiveDate = date(c.effectiveDate, "Effective date")!, expirationDate = date(c.expirationDate, "Expiration date")!;
      if (expirationDate <= effectiveDate) fail("INVALID_INPUT", "Expiration must be after the effective date.");
      const coverage = { id: newId("cov"), subjectType: "producer" as const, subjectId: producer.id, type: "eo" as const, insurer: text(c.insurer, "Insurer"),
        policyRef: text(c.policyRef, "Policy number", 60), perClaimMinor: minor(c.perClaimMinor, "Per-claim limit"), aggregateMinor: minor(c.aggregateMinor, "Aggregate limit"),
        effectiveDate, expirationDate, evidence: text(c.evidence, "Declarations page reference", 300) };
      s.coverages = [...s.coverages, coverage];
      log("coverage.add", coverage.id, "Producer added E&O coverage (awaiting verification).");
      break;
    }
    case "coverage.verify": {
      const coverage = s.coverages.find(x => x.id === c.coverageId) ?? fail("NOT_FOUND", "Coverage not found.", 404);
      if (coverage.subjectType === "producer") notSelf(actor, producerById(s, coverage.subjectId));
      s.coverages = replace(s.coverages, { ...coverage, verifiedBy: actor.userId });
      log("coverage.verify", coverage.id, "Verified E&O declarations.");
      break;
    }
    case "hold.place": {
      const producer = producerById(s, c.producerId);
      const hold = { id: newId("hld"), producerId: producer.id, jurisdictions: c.jurisdictions === "all" || !c.jurisdictions ? "all" as const : (c.jurisdictions as unknown[]).map(jurisdiction),
        lines: c.lines === "all" || !c.lines ? "all" as const : lines(c.lines), reason: text(c.reason, "Reason", 300), placedBy: actor.userId, placedAt: at };
      s.holds = [...s.holds, hold];
      log("hold.place", hold.id, "Placed compliance hold.", hold.reason);
      break;
    }
    case "hold.release": {
      const hold = s.holds.find(h => h.id === c.holdId && !h.releasedAt) ?? fail("NOT_FOUND", "Active hold not found.", 404);
      s.holds = replace(s.holds, { ...hold, releasedAt: at });
      log("hold.release", hold.id, "Released compliance hold.", text(c.reason, "Reason", 300));
      break;
    }
    case "brokerRoute.save": {
      const producer = producerById(s, c.producerId);
      const entity = s.agencyEntities.find(e => e.id === c.agencyEntityId) ?? fail("NOT_FOUND", "Agency entity not found.", 404);
      const route = { id: newId("brk"), producerId: producer.id, agencyEntityId: entity.id, jurisdiction: jurisdiction(c.jurisdiction), lines: lines(c.lines),
        basis: text(c.basis, "The reviewed legal basis", 500), approvedBy: actor.userId, approvedAt: at, validFrom: date(c.validFrom, "Valid from")!, validTo: date(c.validTo, "Valid to", false) };
      s.brokerRoutes = [...s.brokerRoutes, route];
      log("brokerRoute.save", route.id, `Recorded reviewed broker route for ${route.jurisdiction}.`, route.basis);
      break;
    }
    case "template.approve": {
      const template = s.templates.find(t => t.id === c.templateId) ?? fail("NOT_FOUND", "Template not found.", 404);
      if (template.status === "retired") fail("INVALID_TRANSITION", "A retired template can't be approved.", 409);
      const counselRef = text(c.counselReference, "Counsel review reference", 300);
      s.templates = s.templates.map(t => t.id !== template.id ? t : { ...t, status: "approved", approvals: [...t.approvals,
        { at, by: actor.userId, kind: "counsel", reference: counselRef }, { at, by: actor.userId, kind: "owner", reference: "Owner approval in Pacifica" }] });
      log("template.approve", template.id, `Approved ${template.code} version ${template.version}.`, counselRef);
      break;
    }
    case "contract.prepare": {
      const producer = producerById(s, c.producerId);
      if (producer.admission !== "admitted") fail("NOT_ADMITTED", "Admit the producer before preparing agreements.", 409);
      const family = c.family === "PC" ? "PC" as const : c.family === "LH" ? "LH" as const : fail("INVALID_INPUT", "Choose the packet.");
      const elections = Array.isArray(c.elections) ? c.elections.map(String) : [];
      const chosen = s.templates.filter(t => t.family === family && t.status !== "retired" && (!t.optional || elections.includes(t.code))).map(t => t.id);
      const problems = packetProblems(s.templates, family, chosen, elections);
      if (problems.length) throw Object.assign(new ContractingError("PACKET_INCOMPLETE", "This packet can't be prepared yet.", 409), { problems });
      const contract = { id: newId("ctr"), producerId: producer.id, family, templateVersionIds: chosen, termsSha256: text(c.termsSha256, "Populated terms hash", 64),
        status: "internal_approved" as const, history: [{ at, by: actor.userId, to: "internal_approved" as const, note: "Prepared from approved templates." }] };
      s.contracts = [...s.contracts, contract];
      log("contract.prepare", contract.id, `Prepared ${family} packet from ${chosen.length} approved templates.`);
      break;
    }
    case "contract.recordWetSignature": {
      const contract = s.contracts.find(x => x.id === c.contractId) ?? fail("NOT_FOUND", "Agreement not found.", 404);
      notSelf(actor, producerById(s, contract.producerId));
      if (["complete", "voided", "declined", "expired"].includes(contract.status)) fail("INVALID_TRANSITION", "This agreement is closed.", 409);
      const sha = text(c.documentSha256, "SHA-256 of the signed document", 64);
      if (!/^[a-f0-9]{64}$/.test(sha)) fail("INVALID_INPUT", "Enter the 64-character SHA-256 hash of the signed PDF.");
      const signature = { kind: "wet_ink" as const, uploadRef: text(c.uploadRef, "Signed document reference", 300), documentSha256: sha, reviewerId: actor.userId, reviewedAt: at };
      s.contracts = replace(s.contracts, { ...contract, status: "complete", signature, effectiveDate: date(c.effectiveDate, "Effective date")!,
        history: [...contract.history, { at, by: actor.userId, to: "complete", note: "Wet-ink signature reviewed and attributed." }] });
      log("contract.recordWetSignature", contract.id, "Recorded reviewed wet-ink signature.");
      break;
    }
    case "entity.save": {
      const existing = s.agencyEntities.find(e => e.id === c.id);
      const entity = { id: existing?.id ?? newId("ent"), legalName: text(c.legalName, "Legal name"), dba: text(c.dba, "DBA", 200, false) || undefined,
        entityType: text(c.entityType, "Entity type", 60), residentState: jurisdiction(c.residentState), npn: text(c.npn, "NPN", 10, false) || undefined,
        status: (["draft", "active", "inactive"].includes(String(c.status)) ? c.status : "draft") as "draft" };
      s.agencyEntities = existing ? replace(s.agencyEntities, entity) : [...s.agencyEntities, entity];
      log("entity.save", entity.id, `${existing ? "Updated" : "Added"} agency entity ${entity.legalName} (${entity.status}).`);
      break;
    }
    case "insurer.save": {
      const insurer = { id: newId("ins"), legalName: text(c.legalName, "Insurer legal name"), naic: text(c.naic, "NAIC code", 10, false) || undefined, group: text(c.group, "Group", 120, false) || undefined };
      s.insurers = [...s.insurers, insurer];
      log("insurer.save", insurer.id, `Added insurer ${insurer.legalName}.`);
      break;
    }
    case "relationship.save": {
      const entity = s.agencyEntities.find(e => e.id === c.agencyEntityId) ?? fail("NOT_FOUND", "Agency entity not found.", 404);
      const insurer = s.insurers.find(i => i.id === c.insurerId) ?? fail("NOT_FOUND", "Insurer not found.", 404);
      const grants: AuthorityGrant[] = (Array.isArray(c.grants) ? c.grants : []).map((g: Record<string, unknown>) => ({
        type: AUTHORITY_TYPES.includes(g.type as AuthorityType) ? g.type as AuthorityType : fail("INVALID_INPUT", "Unknown authority type."),
        lines: lines(g.lines), jurisdictions: (Array.isArray(g.jurisdictions) ? g.jurisdictions : []).map(jurisdiction),
        evidence: text(g.evidence, "Where the agreement grants this", 300), validFrom: date(g.validFrom, "Grant start")!, validTo: date(g.validTo, "Grant end", false) }));
      const relationship = { id: newId("rel"), agencyEntityId: entity.id, insurerId: insurer.id, upstreamParty: text(c.upstreamParty, "Upstream party", 200, false) || undefined,
        agreementRef: text(c.agreementRef, "The executed agreement reference", 300), jurisdictions: (Array.isArray(c.jurisdictions) ? c.jurisdictions : []).map(jurisdiction),
        lines: lines(c.lines), status: c.status === "active" ? "active" as const : "draft" as const, validFrom: date(c.validFrom, "Valid from")!, validTo: date(c.validTo, "Valid to", false),
        grants, requestChannel: "manual" as const };
      if (!relationship.jurisdictions.length) fail("INVALID_INPUT", "Choose the states the agreement covers.");
      s.relationships = [...s.relationships, relationship];
      log("relationship.save", relationship.id, `Recorded ${relationship.status} relationship with ${insurer.legalName} backed by ${relationship.agreementRef}.`);
      break;
    }
    case "hierarchy.add": {
      const edge = { id: newId("edg"), childId: producerById(s, c.childId).id, parentId: producerById(s, c.parentId).id,
        relation: (["supervision", "economic_override", "carrier_contracting", "servicing", "document_access"].includes(String(c.relation)) ? c.relation : fail("INVALID_INPUT", "Choose the relationship type.")) as "supervision",
        validFrom: date(c.validFrom, "Effective date")!, validTo: date(c.validTo, "End date", false), approvedBy: actor.userId, scope: text(c.scope, "Scope", 200, false) || undefined };
      const problem = validateEdge(s.hierarchy, edge);
      if (problem) fail("HIERARCHY_INVALID", problem, 409);
      s.hierarchy = [...s.hierarchy, edge];
      log("hierarchy.add", edge.id, `Added ${edge.relation.replace("_", " ")} relationship from ${edge.validFrom}.`);
      break;
    }
    case "decision.record": {
      const decision = s.decisions.find(d => d.id === c.decisionId) ?? fail("NOT_FOUND", "Decision not found.", 404);
      if (c.expectedVersion !== decision.version) fail("CONFLICT", "This decision changed. Reload and try again.", 409);
      const status = (["not_started", "in_review", "decided", "blocked"].includes(String(c.status)) ? c.status : fail("INVALID_INPUT", "Choose a status.")) as "decided";
      const updated = { ...decision, status, decision: text(c.decision, "The decision", 2000, status === "decided") || decision.decision,
        evidence: text(c.evidence, "Evidence", 1000, status === "decided") || decision.evidence, decidedBy: actor.userId, decidedAt: at, version: decision.version + 1 };
      s.decisions = s.decisions.map(d => d.id === decision.id ? updated : d);
      log("decision.record", decision.id, `Decision ${decision.id} marked ${status.replace("_", " ")}.`);
      break;
    }
    case "settings.update": {
      const days = Number(c.verificationFreshnessDays);
      if (!Number.isInteger(days) || days < 1 || days > 365) fail("INVALID_INPUT", "Freshness must be between 1 and 365 days.");
      s.settings = { ...s.settings, verificationFreshnessDays: days, freshnessSetBy: actor.userId };
      log("settings.update", "settings", `Verification freshness policy set to ${days} days.`);
      break;
    }
    case "role.grant": {
      const role = c.role as Role;
      if (!ROLES.includes(role) || ["owner", "applicant", "producer"].includes(role)) fail("INVALID_INPUT", "Choose a staff role to grant.");
      const userId = text(c.userId, "Team member", 200);
      if (userId === actor.userId) fail("SELF_APPROVAL", "You can't grant a role to yourself.", 403);
      if (s.roleGrants.some(g => g.userId === userId && g.role === role && !g.validTo)) fail("DUPLICATE", "That person already has this role.", 409);
      const grant = { id: newId("rol"), userId, role, grantedBy: actor.userId, validFrom: at, reason: text(c.reason, "Reason", 300),
        validTo: role === "auditor" ? new Date(now.getTime() + 30 * 86_400_000).toISOString() : undefined };
      s.roleGrants = [...s.roleGrants, grant];
      log("role.grant", grant.id, `Granted ${role.replaceAll("_", " ")}${grant.validTo ? " for 30 days" : ""}.`, grant.reason);
      break;
    }
    case "role.revoke": {
      const grant = s.roleGrants.find(g => g.id === c.grantId && (!g.validTo || g.validTo > at)) ?? fail("NOT_FOUND", "Active role grant not found.", 404);
      s.roleGrants = replace(s.roleGrants, { ...grant, validTo: at });
      log("role.revoke", grant.id, `Revoked ${grant.role.replaceAll("_", " ")}.`, text(c.reason, "Reason", 300, false));
      break;
    }
    case "eligibility.check": {
      const producer = c.producerId ? producerById(s, c.producerId) : ownProducer(s, actor);
      if (producer.userId !== actor.userId && !roles.some(r => ["owner", "licensing_specialist", "compliance_officer"].includes(r))) fail("FORBIDDEN", "You can only check your own eligibility.", 403);
      const evaluation = evaluate(s, { producerId: producer.id, jurisdiction: jurisdiction(c.jurisdiction), line: lines([c.line])[0],
        action: (["internal_preparation", ...AUTHORITY_TYPES].includes(String(c.action)) ? c.action : "solicit") as ProtectedAction,
        transactionDate: date(c.transactionDate ?? at.slice(0, 10), "Date")!, insurerId: typeof c.insurerId === "string" ? c.insurerId : undefined,
        route: c.route === "broker" ? "broker" : "appointment" }, { now });
      log("eligibility.check", producer.id, `Eligibility ${evaluation.decision} for ${evaluation.request.action} ${evaluation.request.line} in ${evaluation.request.jurisdiction}.`);
      return { state: s, audit, result: evaluation };
    }
    case "demo.load": {
      if (s.producers.some(p => !p.synthetic) || s.relationships.some(r => !r.synthetic)) fail("NOT_EMPTY", "Demonstration data can only be loaded into an empty contracting workspace.", 409);
      if (s.producers.some(p => p.synthetic)) fail("DUPLICATE", "Demonstration data is already loaded.", 409);
      Object.assign(s, buildDemo(s, actor, now));
      log("demo.load", "demo", "Loaded clearly labeled fictional demonstration records.");
      break;
    }
    default: fail("UNKNOWN_ACTION", "Unknown action.");
  }
  return { state: { ...s, version: state.version + 1 }, audit, result };
}
