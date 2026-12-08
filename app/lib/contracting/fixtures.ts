/**
 * Clearly fictional demonstration records. Every record carries synthetic: true, every name says
 * "(fictional)", and the authority engine caps anything relying on them at review_required.
 * They exercise: needs-information, source-unavailable, partial product approval, training
 * complete but carrier acceptance pending, and expired training.
 */
import { addDays, today } from "./dates";
import type { Actor } from "./roles";
import type { ContractingState } from "./types";

export function buildDemo(state: ContractingState, actor: Actor, now: Date): Partial<ContractingState> {
  const at = now.toISOString();
  const d = today(now);
  const by = actor.userId;
  const S = { synthetic: true as const };
  const ent = { ...S, id: "demo_ent", legalName: "Harbor Demo Agency LLC (fictional)", entityType: "LLC", residentState: "CA" as const, status: "active" as const };
  const lifeCo = { ...S, id: "demo_ins_life", legalName: "Example Mutual Life (fictional)", group: "Example Group (fictional)" };
  const pcCo = { ...S, id: "demo_ins_pc", legalName: "Sample Casualty Company (fictional)" };
  const p = (id: string, name: string, admission: "admitted" | "applicant") => ({ ...S, id, userId: `demo-user-${id}`, legalName: `${name} (fictional)`,
    email: `${id}@example.test`, npn: "0000000" + id.slice(-1).charCodeAt(0) % 10, residentState: "CA" as const, admission, createdAt: at,
    ...(admission === "admitted" ? { npnMatch: { method: "manual_official_lookup" as const, matchedAt: at, by, nameMatches: true } } : {}) });
  const producers = [p("demo_ava", "Ava Test", "admitted"), p("demo_ben", "Ben Sample", "applicant"), p("demo_cam", "Cam Example", "admitted"), p("demo_dee", "Dee Placeholder", "admitted")];
  const verify = (id: string, licenseId: string, result: "verified_active" | "source_unavailable", lines: ("life" | "health" | "medicare" | "auto" | "home")[]) =>
    ({ ...S, id, licenseId, source: "manual_official_lookup" as const, result, checkedAt: at, validAsOf: d, linesConfirmed: result === "verified_active" ? lines : [],
      reference: "Demonstration only: no real lookup was made", reviewerId: by });
  const lic = (id: string, subjectType: "producer" | "agency", subjectId: string, lines: ("life" | "health" | "medicare" | "auto" | "home")[], verification: string, status: "verified_active" | "reported") =>
    ({ ...S, id, subjectType, subjectId, jurisdiction: "CA" as const, licenseNumber: `DEMO-${id.slice(-3).toUpperCase()}`, licenseClass: "resident" as const, lines, status,
      expirationDate: addDays(d, 400), lastVerificationId: verification, createdBy: by, createdAt: at });
  const allLines: ("life" | "health" | "medicare" | "auto" | "home")[] = ["life", "health", "medicare", "auto", "home"];
  const licenses = [
    lic("demo_lic_ent", "agency", ent.id, allLines, "demo_ver_ent", "verified_active"),
    lic("demo_lic_ava", "producer", "demo_ava", ["life", "health", "medicare"], "demo_ver_ava", "verified_active"),
    lic("demo_lic_cam", "producer", "demo_cam", ["auto", "home"], "demo_ver_cam", "reported"),
    lic("demo_lic_dee", "producer", "demo_dee", ["life", "health", "medicare"], "demo_ver_dee", "verified_active"),
  ];
  const verifications = [verify("demo_ver_ent", "demo_lic_ent", "verified_active", allLines), verify("demo_ver_ava", "demo_lic_ava", "verified_active", ["life", "health", "medicare"]),
    verify("demo_ver_cam", "demo_lic_cam", "source_unavailable", []), verify("demo_ver_dee", "demo_lic_dee", "verified_active", ["life", "health", "medicare"])];
  const grant = (type: "solicit" | "submit_applications" | "quote", lines: ("life" | "health" | "medicare" | "auto" | "home")[]) =>
    ({ type, lines, jurisdictions: ["CA" as const], evidence: "Demonstration agreement §2 (fictional)", validFrom: addDays(d, -60) });
  const relationships = [
    { ...S, id: "demo_rel_life", agencyEntityId: ent.id, insurerId: lifeCo.id, agreementRef: "DEMO-AGREEMENT-LH (fictional)", jurisdictions: ["CA" as const],
      lines: ["life", "health", "medicare"] as ("life" | "health" | "medicare")[], status: "active" as const, validFrom: addDays(d, -60), requestChannel: "manual" as const,
      grants: [grant("solicit", ["life", "health", "medicare"]), grant("submit_applications", ["life", "health", "medicare"])] },
    { ...S, id: "demo_rel_pc", agencyEntityId: ent.id, insurerId: pcCo.id, agreementRef: "DEMO-AGREEMENT-PC (fictional)", jurisdictions: ["CA" as const],
      lines: ["auto", "home"] as ("auto" | "home")[], status: "active" as const, validFrom: addDays(d, -60), requestChannel: "manual" as const,
      grants: [grant("solicit", ["auto", "home"]), grant("quote", ["auto", "home"])] },
  ];
  const evidence = { reference: "DEMO-CONF-001 (fictional)", receivedAt: at, description: "Demonstration carrier confirmation (fictional)", recordedBy: by };
  const appointmentRequests = [
    { ...S, id: "demo_apr_ava", producerId: "demo_ava", relationshipId: "demo_rel_life", jurisdiction: "CA" as const, lines: ["life", "health"] as ("life" | "health")[],
      status: "approved" as const, requestedAt: at, submittedAt: at, submissionRef: "Demo submission (fictional)", evidence: [evidence], version: 3,
      history: [{ at, by, to: "eligibility_review" as const, note: "Requested." }, { at, by, to: "submitted" as const, note: "Demo submission." },
        { at, by, to: "approved" as const, note: "Carrier approved life only (partial)." }] },
    { ...S, id: "demo_apr_dee", producerId: "demo_dee", relationshipId: "demo_rel_life", jurisdiction: "CA" as const, lines: ["medicare"] as "medicare"[],
      status: "carrier_review" as const, requestedAt: at, submittedAt: at, submissionRef: "Demo submission (fictional)", evidence: [], version: 3,
      history: [{ at, by, to: "eligibility_review" as const, note: "Requested." }, { at, by, to: "submitted" as const, note: "Demo submission." },
        { at, by, to: "carrier_review" as const, note: "Waiting on the carrier." }] },
  ];
  const appointments = [{ ...S, id: "demo_apt_ava", requestId: "demo_apr_ava", producerId: "demo_ava", insurerId: lifeCo.id, relationshipId: "demo_rel_life",
    jurisdiction: "CA" as const, lines: ["life"] as "life"[], effectiveDate: addDays(d, -10), status: "effective" as const, evidence }];
  const year = Number(d.slice(0, 4));
  const trainingRequirements = [
    { ...S, id: "demo_trq_medicare", title: `Medicare annual certification ${year} (fictional)`, kind: "medicare_annual" as const, jurisdictions: "all" as const,
      lines: ["medicare"] as "medicare"[], planYear: year, requiresCarrierAcceptance: true, ruleSource: "Demonstration rule (fictional)", status: "approved" as const },
    { ...S, id: "demo_trq_life", title: "Example Mutual product training (fictional)", kind: "insurer_training" as const, jurisdictions: ["CA" as const],
      lines: ["life"] as "life"[], insurerId: lifeCo.id, requiresCarrierAcceptance: false, ruleSource: "Demonstration rule (fictional)", status: "approved" as const },
  ];
  const trainingCompletions = [
    { ...S, id: "demo_trc_ava_life", producerId: "demo_ava", requirementId: "demo_trq_life", provider: "Demo Academy (fictional)", completedOn: addDays(d, -20),
      expiresOn: addDays(d, 345), evidence: "Demo certificate", status: "provider_verified" as const, verifiedBy: by },
    { ...S, id: "demo_trc_ava_mc", producerId: "demo_ava", requirementId: "demo_trq_medicare", provider: "Demo Academy (fictional)", completedOn: addDays(d, -5),
      evidence: "Demo certificate", status: "provider_verified" as const, verifiedBy: by },
    { ...S, id: "demo_trc_dee_life", producerId: "demo_dee", requirementId: "demo_trq_life", provider: "Demo Academy (fictional)", completedOn: addDays(d, -400),
      expiresOn: addDays(d, -35), evidence: "Demo certificate", status: "provider_verified" as const, verifiedBy: by },
  ];
  const coverages = ["demo_ava", "demo_cam", "demo_dee"].map(id => ({ ...S, id: `demo_cov_${id}`, subjectType: "producer" as const, subjectId: id, type: "eo" as const,
    insurer: "Demo E&O Carrier (fictional)", policyRef: "DEMO-EO", effectiveDate: addDays(d, -100), expirationDate: addDays(d, 265), evidence: "Demo declarations", verifiedBy: by }));
  const contracts = ["demo_ava", "demo_dee"].map(id => ({ ...S, id: `demo_ctr_${id}`, producerId: id, family: "LH" as const, templateVersionIds: [], termsSha256: "0".repeat(64),
    status: "complete" as const, effectiveDate: addDays(d, -30), signature: { kind: "wet_ink" as const, uploadRef: "Demonstration only", documentSha256: "0".repeat(64), reviewerId: by, reviewedAt: at },
    history: [{ at, by, to: "complete" as const, note: "Demonstration record (fictional): not a real signature." }] }));
  const applications = producers.map(prd => ({ ...S, id: `demo_app_${prd.id}`, producerId: prd.id, questionSet: "producer-application/2026-12-07.1",
    status: prd.admission === "admitted" ? "approved" as const : "needs_information" as const, draft: { legalName: prd.legalName, email: prd.email },
    snapshots: [{ version: 1, questionSet: "producer-application/2026-12-07.1", answers: { legalName: prd.legalName, email: prd.email }, submittedAt: at }],
    decisions: [{ at, by, from: "submitted" as const, to: prd.admission === "admitted" ? "approved" as const : "needs_information" as const,
      reason: prd.admission === "admitted" ? "Demonstration approval (fictional)." : "Please add your E&O declarations page (fictional request)." }], updatedAt: at, version: 2 }));

  return {
    agencyEntities: [...state.agencyEntities, ent], insurers: [...state.insurers, lifeCo, pcCo], producers: [...state.producers, ...producers],
    applications: [...state.applications, ...applications], licenses: [...state.licenses, ...licenses], verifications: [...state.verifications, ...verifications],
    relationships: [...state.relationships, ...relationships], appointmentRequests: [...state.appointmentRequests, ...appointmentRequests],
    appointments: [...state.appointments, ...appointments], trainingRequirements: [...state.trainingRequirements, ...trainingRequirements],
    trainingCompletions: [...state.trainingCompletions, ...trainingCompletions], coverages: [...state.coverages, ...coverages], contracts: [...state.contracts, ...contracts],
  };
}
