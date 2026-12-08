/**
 * What each caller may read. Built on the server from the caller's roles; producers and
 * applicants only ever receive their own records plus the agency's requestable catalog.
 */
import { QUESTIONS, redactAnswers } from "./application";
import { evaluate, type Evaluation } from "./eligibility";
import { isStaff, rolesFor, SEES_RESTRICTED, type Actor } from "./roles";
import type { Application, ContractingState, Line, Role } from "./types";

export type Readiness = { insurer: string; insurerId: string; jurisdiction: string; line: Line; evaluation: Evaluation };

export function viewFor(state: ContractingState, actor: Actor, now = new Date()) {
  const roles = rolesFor(state, actor, now);
  const staff = isStaff(roles);
  const restricted = roles.some(r => SEES_RESTRICTED.includes(r));
  const me = state.producers.find(p => p.userId === actor.userId);
  const redactApp = (a: Application): Application => ({ ...a, draft: redactAnswers(a.draft, restricted || a.producerId === me?.id),
    snapshots: a.snapshots.map(s => ({ ...s, answers: redactAnswers(s.answers, restricted || a.producerId === me?.id) })) });
  const questions = QUESTIONS.map(({ required, showIf, ...q }) => ({ ...q, required: typeof required === "boolean" ? required : "conditional" as const, conditional: Boolean(showIf) }));
  const catalog = state.relationships.filter(r => r.status === "active").map(r => ({
    id: r.id, insurerId: r.insurerId, insurer: state.insurers.find(i => i.id === r.insurerId)?.legalName ?? "Unknown insurer",
    jurisdictions: r.jurisdictions, lines: r.lines, synthetic: Boolean(r.synthetic),
  }));
  const readiness = (producerId: string): Readiness[] => {
    const producer = state.producers.find(p => p.id === producerId);
    if (!producer || producer.admission !== "admitted") return [];
    const date = now.toISOString().slice(0, 10);
    return catalog.flatMap(c => c.jurisdictions.flatMap(st => c.lines.map(line => ({ insurer: c.insurer, insurerId: c.insurerId, jurisdiction: st, line,
      evaluation: evaluate(state, { producerId, jurisdiction: st, line, action: "solicit", transactionDate: date, insurerId: c.insurerId, route: "appointment" }, { now }) }))));
  };
  const base = { roles, staff, me: me ?? null, questions, catalog, settings: state.settings, templates: state.templates.map(({ approvals, ...t }) => ({ ...t, approvalCount: approvals.length })) };

  if (staff) {
    return { ...base, readiness: me ? readiness(me.id) : [], producers: state.producers, applications: state.applications.map(redactApp), licenses: state.licenses,
      verifications: state.verifications, insurers: state.insurers, relationships: state.relationships, brokerRoutes: state.brokerRoutes,
      appointmentRequests: state.appointmentRequests, appointments: state.appointments, trainingRequirements: state.trainingRequirements,
      trainingCompletions: state.trainingCompletions, coverages: state.coverages, contracts: state.contracts, holds: state.holds, hierarchy: state.hierarchy,
      agencyEntities: state.agencyEntities, decisions: roles.includes("owner") || roles.includes("auditor") ? state.decisions : [],
      roleGrants: roles.includes("owner") ? state.roleGrants : [] , producerReadiness: Object.fromEntries(state.producers.map(p => [p.id, summarize(readiness(p.id))])) };
  }
  const id = me?.id;
  const own = <T extends { producerId: string }>(list: T[]) => list.filter(x => x.producerId === id);
  const ownLicenses = state.licenses.filter(l => l.subjectType === "producer" && l.subjectId === id);
  return { ...base, readiness: id ? readiness(id) : [], producers: me ? [me] : [], applications: own(state.applications).map(redactApp), licenses: ownLicenses,
    verifications: state.verifications.filter(v => ownLicenses.some(l => l.id === v.licenseId)), insurers: [], relationships: [], brokerRoutes: own(state.brokerRoutes),
    appointmentRequests: own(state.appointmentRequests), appointments: own(state.appointments), trainingRequirements: state.trainingRequirements,
    trainingCompletions: own(state.trainingCompletions), coverages: state.coverages.filter(c => c.subjectType === "producer" && c.subjectId === id), contracts: own(state.contracts),
    holds: own(state.holds), hierarchy: [], agencyEntities: [], decisions: [], roleGrants: [], producerReadiness: {} };
}

export function summarize(items: Readiness[]) {
  return { allowed: items.filter(i => i.evaluation.decision === "allowed").length, review: items.filter(i => i.evaluation.decision === "review_required").length,
    blocked: items.filter(i => i.evaluation.decision === "blocked").length };
}

export type ContractingView = ReturnType<typeof viewFor>;
export type { Role };
