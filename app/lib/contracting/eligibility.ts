/**
 * Authority engine. Evaluates one protected action for one producer against five
 * independent layers, and never returns "allowed" when any input is missing, stale,
 * contradictory, unreviewed, or synthetic.
 *
 *  1. entity     – the agency legal entity's own status and license for the state/line
 *  2. license    – the producer's individual license and line of authority, freshly verified
 *  3. contract   – a signed internal agreement plus an effective appointment or reviewed broker route
 *  4. transaction– training, E&O, and compliance holds as of the transaction date
 *  5. delegation – the specific power (bind, collect premium, …) expressly granted by the carrier
 */
import { daysBetween, notExpired, within } from "./dates";
import {
  LINE_FAMILY, LINE_LABEL,
  type AuthorityType, type ContractingState, type ISODate, type Jurisdiction, type License, type Line, type Provenance,
} from "./types";

export const RULE_VERSION = "contracting-authority/2026-12-08.1";

export type ProtectedAction = "internal_preparation" | AuthorityType;
export const ACTION_LABEL: Record<ProtectedAction, string> = {
  internal_preparation: "prepare internal paperwork",
  solicit: "sell or discuss this product with customers",
  submit_applications: "submit applications",
  quote: "run carrier quotes",
  bind: "bind coverage",
  collect_premium: "handle premium",
  appoint_subproducers: "bring on subproducers",
  restricted_resources: "open carrier-restricted materials",
};

export type EligibilityRequest = {
  producerId: string; jurisdiction: Jurisdiction; line: Line; action: ProtectedAction; transactionDate: ISODate;
  /** Either an insurer (appointment route) or "broker" for a reviewed broker route. */
  insurerId?: string; route?: "appointment" | "broker";
};
export type Layer = "membership" | "entity" | "license" | "contract" | "transaction" | "delegation" | "data";
export type Reason = { layer: Layer; code: string; severity: "block" | "review"; message: string; nextAction: string; owner: "producer" | "agency" | "carrier" };
export type Evaluation = {
  decision: "allowed" | "blocked" | "review_required"; reasons: Reason[]; satisfied: { layer: Layer; message: string }[];
  evidence: string[]; ruleVersion: string; evaluatedAt: string; request: EligibilityRequest;
};

type Options = { now?: Date; acceptSynthetic?: boolean };

export function evaluate(state: ContractingState, request: EligibilityRequest, options: Options = {}): Evaluation {
  const now = options.now ?? new Date();
  const reasons: Reason[] = [];
  const satisfied: Evaluation["satisfied"] = [];
  const evidence: string[] = [];
  let synthetic = false;
  const cite = (record: Provenance & { id: string }) => { evidence.push(record.id); if (record.synthetic) synthetic = true; };
  const block = (layer: Layer, code: string, message: string, nextAction: string, owner: Reason["owner"] = "agency") =>
    reasons.push({ layer, code, severity: "block", message, nextAction, owner });
  const review = (layer: Layer, code: string, message: string, nextAction: string, owner: Reason["owner"] = "agency") =>
    reasons.push({ layer, code, severity: "review", message, nextAction, owner });
  const { jurisdiction: st, line, transactionDate: date } = request;
  const lineName = LINE_LABEL[line];

  const producer = state.producers.find(p => p.id === request.producerId);
  if (!producer) {
    block("membership", "PRODUCER_UNKNOWN", "This producer record doesn't exist in this agency.", "Check the producer and try again.");
    return finish();
  }
  cite(producer);
  if (producer.admission !== "admitted") {
    block("membership", "NOT_ADMITTED", producer.admission === "applicant"
      ? "The agency application hasn't been approved yet." : `Agency membership is ${producer.admission}.`,
    producer.admission === "applicant" ? "Finish and submit the producer application." : "Contact the agency's licensing team.",
    producer.admission === "applicant" ? "producer" : "agency");
    return finish();
  }
  satisfied.push({ layer: "membership", message: "Admitted agency member (admission alone doesn't allow selling)." });
  if (request.action === "internal_preparation") return finish();

  const freshness = state.settings.verificationFreshnessDays;
  const licenseCheck = (license: License, who: "Your" | "The agency's"): boolean => {
    cite(license);
    const event = state.verifications.find(v => v.id === license.lastVerificationId);
    if (!event) {
      block(who === "Your" ? "license" : "entity", "LICENSE_UNVERIFIED", `${who} ${st} license is on file but hasn't been checked against an official source.`,
        "A licensing specialist needs to verify it.", "agency");
      return false;
    }
    cite(event);
    if (event.result === "source_unavailable") {
      review(who === "Your" ? "license" : "entity", "SOURCE_UNAVAILABLE", `The last check of ${who.toLowerCase()} ${st} license couldn't reach the official source.`,
        "Record a manual check from the official lookup.");
      return false;
    }
    if (license.status !== "verified_active") {
      block(who === "Your" ? "license" : "entity", "LICENSE_NOT_ACTIVE", `${who} ${st} license is recorded as ${license.status.replace("_", " ")}.`,
        "Resolve the license status with the state, then ask for a new verification.", who === "Your" ? "producer" : "agency");
      return false;
    }
    if (!license.lines.includes(line) || !event.linesConfirmed.includes(line)) {
      block(who === "Your" ? "license" : "entity", "LINE_NOT_LICENSED", `${who} ${st} license doesn't show ${lineName} as a verified line of authority.`,
        "Add the line of authority with the state, then ask for verification.", who === "Your" ? "producer" : "agency");
      return false;
    }
    if (!notExpired(date, license.expirationDate)) {
      block(who === "Your" ? "license" : "entity", "LICENSE_EXPIRED", `${who} ${st} license expired on ${license.expirationDate}.`,
        "Renew with the state. A renewal filing by itself doesn't extend authority.", who === "Your" ? "producer" : "agency");
      return false;
    }
    if (freshness === undefined) {
      review(who === "Your" ? "license" : "entity", "FRESHNESS_POLICY_UNSET", "The agency hasn't adopted how recent a license check must be.",
        "The owner sets a verification freshness policy in Contracting settings.");
      return false;
    }
    const age = daysBetween(event.validAsOf, date);
    if (age > freshness) {
      review(who === "Your" ? "license" : "entity", "VERIFICATION_STALE", `${who} ${st} license was last confirmed ${age} days before this date; the policy is ${freshness} days.`,
        "Re-verify the license with the official source.");
      return false;
    }
    return true;
  };

  // Layer 1: legal entity capacity.
  const entityRelationship = request.route === "broker" ? undefined : state.relationships.find(r => r.insurerId === request.insurerId && r.status === "active");
  const entityId = request.route === "broker"
    ? state.brokerRoutes.find(b => b.producerId === producer.id && b.jurisdiction === st)?.agencyEntityId
    : entityRelationship?.agencyEntityId ?? state.agencyEntities[0]?.id;
  const entity = state.agencyEntities.find(e => e.id === entityId);
  if (!entity) block("entity", "ENTITY_MISSING", "The agency's legal entity hasn't been set up in Contracting.", "The owner records the agency's legal entity.");
  else {
    cite(entity);
    if (entity.status !== "active") block("entity", "ENTITY_INACTIVE", `${entity.legalName} isn't marked active.`, "The owner confirms the entity's status.");
    else {
      const entityLicense = state.licenses.find(l => l.subjectType === "agency" && l.subjectId === entity.id && l.jurisdiction === st);
      if (!entityLicense) block("entity", "ENTITY_UNLICENSED", `${entity.legalName} has no ${st} business-entity license on file.`, "Record and verify the entity license.");
      else if (licenseCheck(entityLicense, "The agency's")) satisfied.push({ layer: "entity", message: `${entity.legalName} holds a verified ${st} entity license for ${lineName}.` });
    }
  }

  // Layer 2: individual license.
  const licenses = state.licenses.filter(l => l.subjectType === "producer" && l.subjectId === producer.id && l.jurisdiction === st);
  if (!licenses.length) {
    block("license", "NO_LICENSE", `There's no ${st} license on file for you.`, `Add your ${st} license so it can be verified.`, "producer");
  } else if (licenses.length > 1 && new Set(licenses.map(l => l.status)).size > 1) {
    licenses.forEach(cite);
    review("license", "CONFLICTING_LICENSES", `There are ${licenses.length} ${st} license records with different statuses.`, "A licensing specialist resolves the duplicate records.");
  } else if (licenseCheck(licenses[0], "Your")) {
    satisfied.push({ layer: "license", message: `Your ${st} license is verified for ${lineName}.` });
  }
  if (!producer.npnMatch) review("license", "NPN_NOT_MATCHED", "Your NPN hasn't been matched to your identity yet.", "A licensing specialist confirms the NPN match.");
  else if (!producer.npnMatch.nameMatches) review("license", "NPN_NAME_MISMATCH", "The name on the NPN record doesn't match your profile.", "A licensing specialist reviews the name difference.");

  // Layer 3: contractual distribution access.
  const family = LINE_FAMILY[line];
  const contract = state.contracts.find(c => c.producerId === producer.id && c.family === family && c.status === "complete" && c.signature);
  if (!contract) block("contract", "AGREEMENT_INCOMPLETE", `Your ${family === "LH" ? "life & health" : "property & casualty"} producer agreement isn't fully signed.`,
    "Complete the agreement packet.", "producer");
  else if (!within(date, contract.effectiveDate)) { cite(contract); block("contract", "AGREEMENT_NOT_EFFECTIVE", "Your producer agreement isn't in effect on this date.", "Check the agreement's effective date."); }
  else { cite(contract); satisfied.push({ layer: "contract", message: "Your producer agreement is signed and in effect." }); }

  let grants: { type: AuthorityType; lines: Line[]; jurisdictions: Jurisdiction[]; validFrom: ISODate; validTo?: ISODate }[] = [];
  if (request.route === "broker") {
    const route = state.brokerRoutes.find(b => b.producerId === producer.id && b.jurisdiction === st && b.lines.includes(line) && within(date, b.validFrom, b.validTo));
    if (!route) block("contract", "NO_BROKER_ROUTE", `There's no reviewed broker route for ${lineName} in ${st}.`, "Compliance documents the lawful broker basis, or request a carrier appointment.");
    else {
      cite(route);
      satisfied.push({ layer: "contract", message: `Reviewed broker route: ${route.basis}. No insurer appointment is implied.` });
      grants = [{ type: "solicit", lines: route.lines, jurisdictions: [st], validFrom: route.validFrom, validTo: route.validTo },
        { type: "submit_applications", lines: route.lines, jurisdictions: [st], validFrom: route.validFrom, validTo: route.validTo },
        { type: "quote", lines: route.lines, jurisdictions: [st], validFrom: route.validFrom, validTo: route.validTo }];
    }
  } else {
    const insurer = state.insurers.find(i => i.id === request.insurerId);
    const relationship = state.relationships.find(r => r.insurerId === request.insurerId && r.jurisdictions.includes(st) && r.lines.includes(line));
    if (!insurer) block("contract", "INSURER_UNKNOWN", "Choose a carrier the agency has a documented relationship with.", "Pick a carrier from Carrier access.", "producer");
    else if (!relationship) { cite(insurer); block("contract", "NO_RELATIONSHIP", `The agency has no documented route to ${insurer.legalName} for ${lineName} in ${st}.`, "This carrier/state/line isn't available through the agency yet."); }
    else if (relationship.status !== "active" || !within(date, relationship.validFrom, relationship.validTo)) {
      cite(relationship); block("contract", "RELATIONSHIP_INACTIVE", `The agency's ${insurer.legalName} relationship isn't active on this date.`, "The owner reviews the carrier relationship.");
    } else {
      cite(insurer); cite(relationship);
      const appointment = state.appointments.find(a => a.producerId === producer.id && a.insurerId === insurer.id && a.jurisdiction === st && a.lines.includes(line)
        && a.status === "effective" && within(date, a.effectiveDate, a.terminatedDate));
      if (!appointment) {
        const pending = state.appointmentRequests.find(r => r.producerId === producer.id && r.relationshipId === relationship.id && r.jurisdiction === st && r.lines.includes(line)
          && !["declined", "cancelled"].includes(r.status));
        block("contract", "NOT_APPOINTED", pending ? `Your ${insurer.legalName} appointment request is ${pending.status.replaceAll("_", " ")}; the carrier hasn't confirmed an appointment for ${lineName} in ${st}.`
          : `You aren't appointed with ${insurer.legalName} for ${lineName} in ${st}.`,
        pending ? "Wait for the carrier's decision or answer its questions." : "Request an appointment from Carrier access.", pending ? "carrier" : "producer");
      } else {
        cite(appointment);
        satisfied.push({ layer: "contract", message: `Carrier-confirmed ${insurer.legalName} appointment for ${lineName} in ${st} (ref ${appointment.evidence.reference}).` });
        grants = relationship.grants;
      }
    }
  }

  // Layer 4: transaction-specific eligibility.
  const year = Number(date.slice(0, 4));
  const requirements = state.trainingRequirements.filter(t => (t.jurisdictions === "all" || t.jurisdictions.includes(st)) && t.lines.includes(line)
    && (!t.insurerId || t.insurerId === request.insurerId) && (!t.planYear || t.planYear === year));
  let trainingOk = true;
  for (const requirement of requirements) {
    cite(requirement);
    if (requirement.status !== "approved") {
      trainingOk = false;
      review("transaction", "TRAINING_RULE_UNREVIEWED", `"${requirement.title}" is proposed but not yet reviewed, so it can't be waived or relied on.`, "Compliance reviews the training rule.");
      continue;
    }
    const done = state.trainingCompletions.filter(c => c.producerId === producer.id && c.requirementId === requirement.id && c.status === "provider_verified")
      .sort((a, b) => b.completedOn.localeCompare(a.completedOn))[0];
    if (!done) { trainingOk = false; block("transaction", "TRAINING_MISSING", `"${requirement.title}" isn't complete and verified.`, "Complete the training and upload the certificate.", "producer"); continue; }
    cite(done);
    if (done.completedOn > date || !notExpired(date, done.expiresOn)) {
      trainingOk = false; block("transaction", "TRAINING_EXPIRED", `"${requirement.title}" isn't current on this date.`, "Retake or renew the training.", "producer"); continue;
    }
    if (requirement.requiresCarrierAcceptance && !done.carrierAcceptedAt) {
      trainingOk = false; block("transaction", "TRAINING_NOT_ACCEPTED", `"${requirement.title}" is complete, but the carrier hasn't confirmed you're ready to sell.`, "Wait for the carrier's ready-to-sell confirmation.", "carrier");
    }
  }
  if (trainingOk) satisfied.push({ layer: "transaction", message: requirements.length ? "Required training is complete and accepted." : "No adopted training requirement applies." });

  const eo = state.coverages.filter(c => c.subjectType === "producer" && c.subjectId === producer.id && c.type === "eo" && c.verifiedBy
    && c.effectiveDate <= date && notExpired(date, c.expirationDate));
  if (!eo.length) block("transaction", "EO_MISSING", "There's no verified, current E&O coverage on file for this date.", "Upload your E&O declarations page.", "producer");
  else { eo.forEach(cite); satisfied.push({ layer: "transaction", message: "Verified E&O coverage is current." }); }

  const holds = state.holds.filter(h => h.producerId === producer.id && !h.releasedAt && (h.jurisdictions === "all" || h.jurisdictions.includes(st))
    && (h.lines === "all" || h.lines.includes(line)));
  for (const hold of holds) { cite(hold); block("transaction", "COMPLIANCE_HOLD", `A compliance hold applies: ${hold.reason}`, "The compliance team will contact you."); }

  // Layer 5: expressly delegated power.
  const grant = grants.find(g => g.type === request.action && g.lines.includes(line) && g.jurisdictions.includes(st) && within(date, g.validFrom, g.validTo));
  if (grants.length && !grant) {
    block("delegation", request.route === "broker" ? "BROKER_ROUTE_NO_DELEGATION" : "NOT_DELEGATED",
      `The ${request.route === "broker" ? "broker route" : "carrier agreement"} doesn't give the agency authority to ${ACTION_LABEL[request.action]} for ${lineName} in ${st}.`,
      "This action stays unavailable unless a written grant is recorded.");
  } else if (grant) satisfied.push({ layer: "delegation", message: `Written authority to ${ACTION_LABEL[request.action]} is on file.` });

  if (synthetic && !options.acceptSynthetic) review("data", "SYNTHETIC_EVIDENCE", "This check uses demonstration records, which can never authorize real activity.", "Replace demonstration records with real, verified evidence.");
  return finish();

  function finish(): Evaluation {
    const decision = reasons.some(r => r.severity === "block") ? "blocked" : reasons.length ? "review_required" : "allowed";
    return { decision, reasons, satisfied, evidence: [...new Set(evidence)], ruleVersion: RULE_VERSION, evaluatedAt: now.toISOString(), request };
  }
}

/**
 * Renewal payments are evaluated separately from sales authority: an expired license or ended
 * appointment must not erase a lawfully vested renewal. This never auto-approves a payment.
 */
export function evaluateRenewalPayment(state: ContractingState, producerId: string, family: "LH" | "PC") {
  const contract = state.contracts.find(c => c.producerId === producerId && c.family === family && c.signature && ["complete", "voided", "expired"].includes(c.status));
  if (!contract) return { decision: "blocked" as const, message: "No signed compensation agreement is on file, so there's no renewal entitlement to evaluate." };
  return { decision: "review_required" as const, message: "Route to finance: renewal eligibility follows the signed schedule and state law, not current sales authority." };
}
