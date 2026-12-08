// Contracting module: workflow, authority engine, hierarchy, audit chain and ledger.
// Every record here is synthetic test data held in memory; nothing touches storage or the network.
import test from "node:test";
import assert from "node:assert/strict";
import { run } from "../app/lib/contracting/commands.ts";
import { emptyState } from "../app/lib/contracting/state.ts";
import { evaluate } from "../app/lib/contracting/eligibility.ts";
import { rolesFor } from "../app/lib/contracting/roles.ts";
import { chain, verifyChain } from "../app/lib/contracting/audit.ts";
import { validateEdge, chainOn } from "../app/lib/contracting/hierarchy.ts";
import { packetProblems, seedTemplates, unfilledPlaceholders } from "../app/lib/contracting/templates.ts";
import { allocate, applyRate, chargeback, importStatement, post, reverse, balance } from "../app/lib/contracting/ledger.ts";

const NOW = new Date("2026-12-08T12:00:00Z");
const owner = { userId: "u_owner", email: "owner@example.test", displayName: "Owner", workspaceRole: "owner" };
const spec = { userId: "u_spec", email: "spec@example.test", displayName: "Specialist", workspaceRole: "agent" };
const prod = { userId: "u_prod", email: "prod@example.test", displayName: "Pat Producer", workspaceRole: "agent" };
const other = { userId: "u_other", email: "other@example.test", displayName: "Other", workspaceRole: "agent" };

function exec(state, actor, command) { return run(state, actor, command, NOW).state; }
const answers = { legalName: "Pat Producer", email: "prod@example.test", phone: "555-0100", residentState: "CA", npn: "1234567",
  requestedLines: ["life", "auto"], requestedStates: ["CA"], hasEntity: "no", disclosureRegulatory: "no", disclosureCriminal: "no", disclosureDebt: "no",
  attestTrue: true, attestNoAuthority: true };

/** Builds a fully evidenced, non-synthetic CA life scenario through the real commands. */
function eligibleWorld({ freshness = 30 } = {}) {
  let s = emptyState("ws1");
  s = exec(s, owner, { type: "role.grant", userId: spec.userId, role: "licensing_specialist", reason: "Licensing lead" });
  s = exec(s, owner, { type: "role.grant", userId: spec.userId, role: "contract_admin", reason: "Contracts" });
  s = exec(s, owner, { type: "role.grant", userId: spec.userId, role: "compliance_officer", reason: "Compliance" });
  if (freshness) s = exec(s, owner, { type: "settings.update", verificationFreshnessDays: freshness });
  s = exec(s, owner, { type: "entity.save", legalName: "Test Agency LLC", entityType: "LLC", residentState: "CA", status: "active" });
  const ent = s.agencyEntities[0];
  s = exec(s, spec, { type: "license.addAgency", entityId: ent.id, jurisdiction: "CA", licenseNumber: "0E00001", lines: ["life", "auto"] });
  s = exec(s, spec, { type: "license.verify", licenseId: s.licenses[0].id, source: "manual_official_lookup", result: "verified_active",
    validAsOf: "2026-12-01", linesConfirmed: ["life", "auto"], reference: "CDI license lookup 2026-12-01", expirationDate: "2027-12-31" });
  s = exec(s, owner, { type: "insurer.save", legalName: "Test Life Insurance Co" });
  const ins = s.insurers[0];
  s = exec(s, owner, { type: "relationship.save", agencyEntityId: ent.id, insurerId: ins.id, agreementRef: "Executed agreement TL-1", jurisdictions: ["CA"],
    lines: ["life", "health"], status: "active", validFrom: "2026-01-01",
    grants: [{ type: "solicit", lines: ["life", "health"], jurisdictions: ["CA"], evidence: "TL-1 §2", validFrom: "2026-01-01" },
      { type: "submit_applications", lines: ["life"], jurisdictions: ["CA"], evidence: "TL-1 §3", validFrom: "2026-01-01" }] });
  const rel = s.relationships[0];
  s = exec(s, prod, { type: "producer.start" });
  s = exec(s, prod, { type: "application.submit", answers });
  s = exec(s, spec, { type: "application.review", applicationId: s.applications[0].id, to: "approved", reason: "Complete packet", expectedVersion: s.applications[0].version });
  const producer = s.producers[0];
  s = exec(s, spec, { type: "npn.match", producerId: producer.id, nameMatches: true });
  s = exec(s, prod, { type: "license.add", jurisdiction: "CA", licenseNumber: "0P12345", lines: ["life", "health"] });
  const lic = s.licenses.find(l => l.subjectId === producer.id);
  s = exec(s, spec, { type: "license.verify", licenseId: lic.id, source: "manual_official_lookup", result: "verified_active", validAsOf: "2026-12-01",
    linesConfirmed: ["life", "health"], reference: "CDI lookup", expirationDate: "2027-06-30" });
  s.templates = s.templates.map(t => ({ ...t, status: "approved" })); // counsel approval simulated in test only
  s = exec(s, spec, { type: "contract.prepare", producerId: producer.id, family: "LH", termsSha256: "a".repeat(64) });
  s = exec(s, spec, { type: "contract.recordWetSignature", contractId: s.contracts[0].id, uploadRef: "doc_1", documentSha256: "b".repeat(64), effectiveDate: "2026-11-01" });
  s = exec(s, prod, { type: "coverage.add", insurer: "E&O Co", policyRef: "EO-1", effectiveDate: "2026-01-01", expirationDate: "2027-01-01", evidence: "dec page" });
  s = exec(s, spec, { type: "coverage.verify", coverageId: s.coverages[0].id });
  s = exec(s, prod, { type: "appointment.request", relationshipId: rel.id, jurisdiction: "CA", lines: ["life", "health"] });
  let r = s.appointmentRequests[0];
  s = exec(s, spec, { type: "appointment.transition", requestId: r.id, to: "ready_for_submission", expectedVersion: r.version });
  r = s.appointmentRequests[0];
  s = exec(s, spec, { type: "appointment.transition", requestId: r.id, to: "submitted", submissionRef: "Carrier portal case 991", expectedVersion: r.version });
  r = s.appointmentRequests[0];
  s = exec(s, spec, { type: "appointment.recordApproval", requestId: r.id, approvedLines: ["life"], carrierReference: "APPT-77",
    evidenceDescription: "Carrier confirmation email", effectiveDate: "2026-12-01", expectedVersion: r.version });
  return { s, producer, ins, rel, ent };
}
const ask = (s, producer, ins, over = {}) => evaluate(s, { producerId: producer.id, jurisdiction: "CA", line: "life", action: "solicit",
  transactionDate: "2026-12-08", insurerId: ins.id, route: "appointment", ...over }, { now: NOW });
const codes = e => e.reasons.map(r => r.code).sort();

test("A01: a new person gets applicant scope only, with no sales authority", () => {
  let s = emptyState("ws1");
  s = exec(s, prod, { type: "producer.start" });
  assert.deepEqual(rolesFor(s, prod, NOW), ["applicant"]);
  assert.equal(s.producers[0].admission, "applicant");
  assert.throws(() => run(s, prod, { type: "application.review", applicationId: s.applications[0].id, to: "approved", reason: "x", expectedVersion: 1 }, NOW), /role/);
  assert.throws(() => run(s, prod, { type: "role.grant", userId: prod.userId, role: "licensing_specialist", reason: "x" }, NOW), /role/);
  const e = evaluate(s, { producerId: s.producers[0].id, jurisdiction: "CA", line: "life", action: "solicit", transactionDate: "2026-12-08" }, { now: NOW });
  assert.equal(e.decision, "blocked");
  assert.deepEqual(codes(e), ["NOT_ADMITTED"]);
});

test("A03: submit, correct and resubmit keeps every snapshot and decision", () => {
  let s = emptyState("ws1");
  s = exec(s, owner, { type: "role.grant", userId: spec.userId, role: "licensing_specialist", reason: "x" });
  s = exec(s, prod, { type: "producer.start" });
  assert.throws(() => run(s, prod, { type: "application.submit", answers: { ...answers, attestTrue: false } }, NOW), e => e.code === "INCOMPLETE" && Boolean(e.fields.attestTrue));
  assert.throws(() => run(s, prod, { type: "application.submit", answers: { ...answers, disclosureDebt: "yes" } }, NOW), e => Boolean(e.fields.disclosureDetail));
  s = exec(s, prod, { type: "application.submit", answers });
  assert.throws(() => run(s, prod, { type: "application.saveDraft", answers }, NOW), /with a reviewer/);
  const app = s.applications[0];
  s = exec(s, spec, { type: "application.review", applicationId: app.id, to: "needs_information", reason: "Add years licensed", expectedVersion: app.version });
  assert.throws(() => run(s, other, { type: "application.review", applicationId: app.id, to: "approved", reason: "x", expectedVersion: 99 }, NOW), /role/);
  assert.throws(() => run(s, spec, { type: "application.review", applicationId: app.id, to: "approved", reason: "x", expectedVersion: app.version }, NOW), e => e.code === "CONFLICT");
  s = exec(s, prod, { type: "application.submit", answers: { ...answers, yearsLicensed: "6" } });
  const final = s.applications[0];
  assert.equal(final.snapshots.length, 2);
  assert.equal(final.snapshots[0].answers.yearsLicensed, undefined);
  assert.equal(final.snapshots[1].answers.yearsLicensed, "6");
  assert.deepEqual(final.decisions.map(d => d.to), ["submitted", "needs_information", "submitted"]);
});

test("reviewers can't approve, verify or sign off their own records", () => {
  let s = emptyState("ws1");
  s = exec(s, owner, { type: "role.grant", userId: prod.userId, role: "licensing_specialist", reason: "x" });
  s = exec(s, prod, { type: "producer.start" });
  s = exec(s, prod, { type: "application.submit", answers });
  assert.throws(() => run(s, prod, { type: "application.review", applicationId: s.applications[0].id, to: "approved", reason: "me", expectedVersion: s.applications[0].version }, NOW),
    e => e.code === "SELF_APPROVAL");
  s = exec(s, prod, { type: "license.add", jurisdiction: "CA", licenseNumber: "X1", lines: ["life"] });
  assert.throws(() => run(s, prod, { type: "license.verify", licenseId: s.licenses[0].id, source: "manual_official_lookup", result: "verified_active",
    validAsOf: "2026-12-01", linesConfirmed: ["life"], reference: "x" }, NOW), e => e.code === "SELF_APPROVAL");
  assert.throws(() => run(s, owner, { type: "role.grant", userId: owner.userId, role: "finance_approver", reason: "x" }, NOW), e => e.code === "SELF_APPROVAL");
});

test("a fully evidenced, non-synthetic producer is allowed only for the approved product", () => {
  const { s, producer, ins } = eligibleWorld();
  const life = ask(s, producer, ins);
  assert.equal(life.decision, "allowed", JSON.stringify(life.reasons));
  assert.equal(life.ruleVersion.length > 0, true);
  // A10: health was requested but only life approved.
  const health = ask(s, producer, ins, { line: "health" });
  assert.equal(health.decision, "blocked");
  assert.ok(codes(health).includes("NOT_APPOINTED"));
  // Layer 5: binding was never delegated.
  assert.deepEqual(codes(ask(s, producer, ins, { action: "bind" })), ["NOT_DELEGATED"]);
});

test("A04: an NPN match without the needed license keeps activity blocked", () => {
  const { s, producer, ins } = eligibleWorld();
  const e = ask(s, producer, ins, { jurisdiction: "NV" });
  assert.equal(e.decision, "blocked");
  assert.ok(codes(e).includes("NO_LICENSE"));
});

test("A05: an unreachable source or stale check never reads as verified", () => {
  let { s, producer, ins } = eligibleWorld();
  const lic = s.licenses.find(l => l.subjectId === producer.id);
  s = exec(s, spec, { type: "license.verify", licenseId: lic.id, source: "manual_official_lookup", result: "source_unavailable", validAsOf: "2026-12-08", reference: "CDI site down" });
  assert.equal(s.licenses.find(l => l.id === lic.id).status, "verified_active", "history is preserved");
  assert.deepEqual(codes(ask(s, producer, ins)), ["SOURCE_UNAVAILABLE"]);
  assert.equal(ask(s, producer, ins).decision, "review_required");
  const stale = eligibleWorld({ freshness: 5 });
  assert.deepEqual(codes(ask(stale.s, stale.producer, stale.ins)), ["VERIFICATION_STALE", "VERIFICATION_STALE"]);
  const unset = eligibleWorld({ freshness: 0 });
  assert.ok(codes(ask(unset.s, unset.producer, unset.ins)).includes("FRESHNESS_POLICY_UNSET"));
  assert.throws(() => run(s, spec, { type: "license.verify", licenseId: lic.id, source: "nipr_pdb", result: "verified_active", validAsOf: "2026-12-08", linesConfirmed: ["life"], reference: "x" }, NOW),
    e => e.code === "NOT_CONNECTED");
});

test("A06: a signed agency agreement without carrier evidence stays restricted, and the reviewer can't invent approval", () => {
  let { s, producer, ins, rel } = eligibleWorld();
  s = { ...s, appointments: [] };
  const e = ask(s, producer, ins);
  assert.equal(e.decision, "blocked");
  assert.ok(codes(e).includes("NOT_APPOINTED"));
  s = exec(s, prod, { type: "appointment.request", relationshipId: rel.id, jurisdiction: "CA", lines: ["health"] });
  const req = s.appointmentRequests.at(-1);
  assert.throws(() => run(s, spec, { type: "appointment.recordApproval", requestId: req.id, approvedLines: ["health"], carrierReference: "X", evidenceDescription: "y",
    effectiveDate: "2026-12-01", expectedVersion: req.version }, NOW), e => e.code === "INVALID_TRANSITION");
  assert.throws(() => run(s, prod, { type: "appointment.request", relationshipId: rel.id, jurisdiction: "CA", lines: ["health"] }, NOW), e => e.code === "DUPLICATE");
  assert.throws(() => run(s, prod, { type: "appointment.request", relationshipId: rel.id, jurisdiction: "CA", lines: ["auto"] }, NOW), e => e.code === "OUT_OF_SCOPE");
});

test("A09: a reviewed broker route is evaluated without inventing an appointment", () => {
  let { s, producer, ent } = eligibleWorld();
  const none = evaluate(s, { producerId: producer.id, jurisdiction: "CA", line: "life", action: "solicit", transactionDate: "2026-12-08", route: "broker" }, { now: NOW });
  assert.ok(codes(none).includes("NO_BROKER_ROUTE"));
  s = exec(s, spec, { type: "brokerRoute.save", producerId: producer.id, agencyEntityId: ent.id, jurisdiction: "CA", lines: ["life"], basis: "Counsel memo 12 (test)", validFrom: "2026-12-01" });
  const ok = evaluate(s, { producerId: producer.id, jurisdiction: "CA", line: "life", action: "solicit", transactionDate: "2026-12-08", route: "broker" }, { now: NOW });
  assert.equal(ok.decision, "allowed", JSON.stringify(ok.reasons));
  assert.equal(s.appointments.length, 1, "no appointment was created");
  const bind = evaluate(s, { producerId: producer.id, jurisdiction: "CA", line: "life", action: "bind", transactionDate: "2026-12-08", route: "broker" }, { now: NOW });
  assert.deepEqual(codes(bind), ["BROKER_ROUTE_NO_DELEGATION"]);
});

test("A11 / A14: training acceptance and expiry boundaries", () => {
  let { s, producer, ins } = eligibleWorld();
  s = exec(s, spec, { type: "training.requirement", title: "Annual product course", kind: "insurer_training", jurisdictions: ["CA"], lines: ["life"], insurerId: ins.id,
    requiresCarrierAcceptance: true, ruleSource: "Carrier bulletin (test)", approved: true });
  assert.ok(codes(ask(s, producer, ins)).includes("TRAINING_MISSING"));
  s = exec(s, prod, { type: "training.complete", requirementId: s.trainingRequirements[0].id, provider: "Academy", completedOn: "2026-12-02", expiresOn: "2026-12-31", evidence: "cert-1" });
  assert.ok(codes(ask(s, producer, ins)).includes("TRAINING_MISSING"), "self-reported isn't verified");
  s = exec(s, spec, { type: "training.verify", completionId: s.trainingCompletions[0].id, accept: true });
  assert.deepEqual(codes(ask(s, producer, ins)), ["TRAINING_NOT_ACCEPTED"]);
  s = exec(s, spec, { type: "training.carrierAccept", completionId: s.trainingCompletions[0].id, reference: "RTS-1" });
  assert.equal(ask(s, producer, ins).decision, "allowed");
  assert.equal(ask(s, producer, ins, { transactionDate: "2026-12-31" }).decision, "allowed", "valid through its expiration date");
  assert.ok(codes(ask(s, producer, ins, { transactionDate: "2027-01-01" })).includes("TRAINING_EXPIRED"));
  assert.ok(!codes(ask(s, producer, ins, { transactionDate: "2027-01-01" })).includes("EO_MISSING"), "E&O is in force on its expiration date");
  assert.ok(codes(ask(s, producer, ins, { transactionDate: "2027-01-02" })).includes("EO_MISSING"), "and ends the day after");
  assert.equal(s.trainingCompletions.length, 1, "expiry deletes nothing");
  // A proposed (unreviewed) rule can't be relied on or silently skipped.
  s = exec(s, spec, { type: "training.requirement", title: "Draft rule", kind: "aml", jurisdictions: "all", lines: ["life"], ruleSource: "Draft", approved: false });
  assert.deepEqual(codes(ask(s, producer, ins)), ["TRAINING_RULE_UNREVIEWED"]);
});

test("compliance holds block and releasing them restores the prior decision", () => {
  let { s, producer, ins } = eligibleWorld();
  s = exec(s, spec, { type: "hold.place", producerId: producer.id, reason: "Complaint under review" });
  assert.deepEqual(codes(ask(s, producer, ins)), ["COMPLIANCE_HOLD"]);
  s = exec(s, spec, { type: "hold.release", holdId: s.holds[0].id, reason: "Closed" });
  assert.equal(ask(s, producer, ins).decision, "allowed");
});

test("synthetic demonstration records can never produce an all-clear", () => {
  let s = emptyState("ws1");
  s = exec(s, owner, { type: "demo.load" });
  s = exec(s, owner, { type: "settings.update", verificationFreshnessDays: 30 });
  const ava = s.producers.find(p => p.id === "demo_ava");
  const e = evaluate(s, { producerId: ava.id, jurisdiction: "CA", line: "life", action: "solicit", transactionDate: NOW.toISOString().slice(0, 10), insurerId: "demo_ins_life" }, { now: NOW });
  assert.equal(e.decision, "review_required");
  assert.deepEqual(codes(e), ["SYNTHETIC_EVIDENCE"]);
  assert.throws(() => run(s, owner, { type: "demo.load" }, NOW), e => e.code === "DUPLICATE");
  const cam = evaluate(s, { producerId: "demo_cam", jurisdiction: "CA", line: "auto", action: "solicit", transactionDate: "2026-12-08", insurerId: "demo_ins_pc" }, { now: NOW });
  assert.ok(codes(cam).includes("SOURCE_UNAVAILABLE"));
  const dee = evaluate(s, { producerId: "demo_dee", jurisdiction: "CA", line: "life", action: "solicit", transactionDate: "2026-12-08", insurerId: "demo_ins_life" }, { now: NOW });
  assert.ok(codes(dee).includes("NOT_APPOINTED"));
});

test("contract packets need approved templates, required forms, and explicit optional elections", () => {
  const t = seedTemplates();
  assert.equal(t.length, 38);
  assert.ok(t.every(x => x.status === "draft"));
  assert.ok(packetProblems(t, "LH", t.filter(x => x.family === "LH" && !x.optional).map(x => x.id), []).some(p => /approved/.test(p)));
  const approved = t.map(x => ({ ...x, status: "approved" }));
  const required = approved.filter(x => x.family === "PC" && !x.optional).map(x => x.id);
  assert.deepEqual(packetProblems(approved, "PC", required, []), []);
  assert.ok(packetProblems(approved, "PC", [...required, "PC-06@2026-12-07"], [])[0].includes("wasn't elected"));
  assert.ok(packetProblems(approved, "PC", required.slice(1), [])[0].includes("PC-01"));
  assert.deepEqual(unfilledPlaceholders("Between [Agency legal name] and [Producer name]."), ["[Agency legal name]", "[Producer name]"]);
});

test("A15 / A16: hierarchy rejects loops and overlaps; history is frozen by date", () => {
  const edges = [];
  const add = (childId, parentId, validFrom, validTo) => {
    const edge = { id: `${childId}-${parentId}-${validFrom}`, childId, parentId, relation: "supervision", validFrom, validTo, approvedBy: "o" };
    const problem = validateEdge(edges, edge);
    if (!problem) edges.push(edge);
    return problem;
  };
  assert.equal(add("b", "a", "2026-01-01"), null);
  assert.equal(add("c", "b", "2026-01-01"), null);
  assert.match(add("a", "c", "2026-01-01"), /loop/);
  assert.match(add("a", "a", "2026-01-01"), /themselves/);
  assert.match(add("b", "c", "2026-06-01"), /already has a parent/);
  edges[0].validTo = "2026-07-01";
  assert.equal(add("b", "x", "2026-07-01"), null);
  assert.deepEqual(chainOn(edges, "c", "supervision", "2026-03-01"), ["b", "a"]);
  assert.deepEqual(chainOn(edges, "c", "supervision", "2026-08-01"), ["b", "x"]);
  assert.equal(validateEdge(edges, { childId: "c", parentId: "z", relation: "economic_override", validFrom: "2026-01-01" }), null, "relations are independent");
});

test("audit entries form a hash chain that detects tampering", async () => {
  const first = await chain({ count: 0, lastHash: "genesis" }, [{ action: "a", resource: "r1", summary: "one" }, { action: "b", resource: "r2", summary: "two" }], "u", "owner", "2026-12-08T00:00:00Z");
  const second = await chain(first.head, [{ action: "c", resource: "r3", summary: "three" }], "u", "owner", "2026-12-08T00:01:00Z");
  const all = [...first.events, ...second.events];
  assert.equal(await verifyChain(all), null);
  assert.equal(all.map(e => e.seq).join(), "1,2,3");
  assert.equal(await verifyChain([all[0], { ...all[1], summary: "edited" }, all[2]]), 2);
  assert.equal(await verifyChain([all[0], all[2]]), 3);
});

test("ledger: exact rates, balanced entries, idempotent posts, linked reversals", () => {
  assert.equal(applyRate(10001, "0.5"), 5000, "half-even rounds 5000.5 down");
  assert.equal(applyRate(10003, "0.5"), 5002, "half-even rounds 5001.5 up");
  assert.equal(applyRate(-10003, "0.5"), -5002);
  assert.equal(applyRate(333, "0.333333"), 111);
  assert.throws(() => applyRate(100, "70%"), /exact decimal/);
  let ledger = { transactions: [] };
  const tx = { id: "t1", idempotencyKey: "k1", effectiveDate: "2026-12-01", source: "s", memo: "m",
    entries: [{ account: "carrier_receivable", debit: 1000, credit: 0, currency: "USD" }, { account: "commission_income", debit: 0, credit: 1000, currency: "USD" }] };
  ledger = post(ledger, tx).ledger;
  assert.equal(post(ledger, { ...tx, id: "t1b" }).duplicate, true);
  assert.throws(() => post(ledger, { ...tx, id: "t2", idempotencyKey: "k2", entries: [{ ...tx.entries[0] }, { ...tx.entries[1], credit: 999 }] }), /balance/);
  assert.throws(() => post(ledger, { ...tx, id: "t3", idempotencyKey: "k3", entries: [{ ...tx.entries[0], debit: 10.5 }, tx.entries[1]] }), /whole minor/);
  ledger = reverse(ledger, "t1", "2026-12-02", "correction").ledger;
  assert.equal(balance(ledger, "carrier_receivable", "USD"), 0);
  assert.equal(ledger.transactions.length, 2, "original kept");
  assert.throws(() => reverse(ledger, "t1", "2026-12-02", "again"), /already reversed/);
});

test("allocation: additive and spread overrides, residual to the agency, no over-allocation", () => {
  const schedule = { id: "sch1", status: "effective", basis: "carrier_commission_received", producer: "p1", producerRate: "0.70",
    overrides: [{ payee: "mgr", rate: "0.10", model: "additive" }] };
  const alloc = allocate(12345, schedule);
  assert.deepEqual(alloc.map(a => [a.payee, a.amount]), [["p1", 8642], ["mgr", 1234], ["agency", 2469]]);
  assert.equal(alloc.reduce((s, a) => s + a.amount, 0), 12345);
  assert.throws(() => allocate(100, { ...schedule, status: "signed" }), /effective/);
  assert.throws(() => allocate(100, { ...schedule, overrides: [{ payee: "m", rate: "0.40", model: "additive" }] }), /more than/);
  const spread = allocate(10000, { ...schedule, overrides: [{ payee: "mgr", rate: "0.70", parentRate: "0.85", model: "spread" }] });
  assert.deepEqual(spread.map(a => a.amount), [7000, 1500, 1500]);
  assert.throws(() => allocate(100, { ...schedule, overrides: [{ payee: "m", rate: "0.9", parentRate: "0.8", model: "spread" }] }), /negative/);
  // A19: partial chargeback reverses proportionally and never more than the original.
  const cb = chargeback(alloc, 12345, 6000);
  assert.equal(cb.reduce((s, a) => s + a.amount, 0), -6000);
  assert.ok(cb.every((a, i) => Math.abs(a.amount) <= Math.abs(alloc[i].amount)));
  assert.deepEqual(chargeback(alloc, 12345, 12345).map(a => a.amount), alloc.map(a => -a.amount));
  assert.throws(() => chargeback(alloc, 12345, 12346), /exceed/);
});

test("A17 / A18 / A20: statement import is idempotent, keeps unmatched and negative lines, and ignores direct-pay cash", () => {
  let book = { batches: [], ledger: { transactions: [] }, attributions: { "POL-1": { producer: "p1", scheduleId: "sch1" }, "POL-2": { producer: "p1", scheduleId: "sch1" } } };
  const statement = { carrierId: "c1", externalStatementId: "S-2026-11", period: "2026-11", fileSha256: "f".repeat(64), currency: "USD", declaredTotalMinor: 10000 - 2500 + 4000 + 900, declaredRowCount: 4,
    lines: [{ externalLineId: "1", policyRef: "POL-1", transactionType: "new", grossMinor: 10000, payMode: "agency_pay" },
      { externalLineId: "2", policyRef: "POL-2", transactionType: "chargeback", grossMinor: -2500, payMode: "agency_pay" },
      { externalLineId: "3", policyRef: "POL-UNKNOWN", transactionType: "renewal", grossMinor: 4000, payMode: "agency_pay" },
      { externalLineId: "4", policyRef: "POL-1", transactionType: "renewal", grossMinor: 900, payMode: "direct_pay" }] };
  const first = importStatement(book, statement, "2026-12-01");
  book = first.book;
  assert.deepEqual([first.batch.matched, first.batch.unmatched, first.batch.directPayInformational], [["1", "2"], ["3"], ["4"]]);
  assert.equal(balance(book.ledger, "carrier_receivable", "USD"), 7500, "negative line posted; direct pay creates no receivable; unmatched waits");
  const again = importStatement(book, { ...statement }, "2026-12-01");
  assert.equal(again.duplicate, true);
  assert.equal(again.book.ledger.transactions.length, 2);
  const renamed = importStatement(book, { ...statement, fileSha256: "e".repeat(64) }, "2026-12-01");
  assert.equal(renamed.duplicate, true, "same carrier statement id with a different file is still a duplicate");
  const bad = importStatement(book, { ...statement, externalStatementId: "S-x", fileSha256: "d".repeat(64), declaredTotalMinor: 1 }, "2026-12-01");
  assert.equal(bad.batch.status, "control_mismatch");
  assert.equal(bad.book.ledger.transactions.length, 2, "a mismatched batch posts nothing");
});
