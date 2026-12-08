/** Versioned producer application questions (LH-13 / PC-13), with conditional fields and restricted answers. */
import { LINES, STATES, type ApplicationAnswers } from "./types";

export const QUESTION_SET = "producer-application/2026-12-07.1";

export type Question = {
  id: string; label: string; section: "Identity" | "Licensing" | "Business" | "Disclosures" | "Attestation";
  type: "text" | "email" | "state" | "lines" | "states" | "yesno" | "longtext" | "attest";
  required: boolean | ((a: ApplicationAnswers) => boolean); help?: string;
  /** Restricted answers are hidden from anyone except compliance and the owner. */
  restricted?: boolean; showIf?: (a: ApplicationAnswers) => boolean;
};

const yes = (a: ApplicationAnswers, id: string) => a[id] === true || a[id] === "yes";

export const QUESTIONS: Question[] = [
  { id: "legalName", label: "Full legal name", section: "Identity", type: "text", required: true, help: "As it appears on your state license." },
  { id: "email", label: "Email", section: "Identity", type: "email", required: true },
  { id: "phone", label: "Business phone", section: "Identity", type: "text", required: true },
  { id: "residentState", label: "Resident state", section: "Licensing", type: "state", required: true },
  { id: "npn", label: "National Producer Number (NPN)", section: "Licensing", type: "text", required: true,
    help: "An NPN identifies you. It isn't proof of a current license; the agency verifies that separately." },
  { id: "requestedLines", label: "Lines you want to write", section: "Licensing", type: "lines", required: true },
  { id: "requestedStates", label: "States you want to write in", section: "Licensing", type: "states", required: true },
  { id: "yearsLicensed", label: "Years licensed", section: "Licensing", type: "text", required: false },
  { id: "hasEntity", label: "Do you sell through your own business entity?", section: "Business", type: "yesno", required: true },
  { id: "entityName", label: "Business entity legal name", section: "Business", type: "text", required: a => yes(a, "hasEntity"), showIf: a => yes(a, "hasEntity") },
  { id: "entityNpn", label: "Business entity NPN", section: "Business", type: "text", required: false, showIf: a => yes(a, "hasEntity") },
  { id: "priorCarriers", label: "Current or recent carrier appointments", section: "Business", type: "longtext", required: false,
    help: "List them as you know them. The agency confirms appointments with the carrier." },
  { id: "disclosureRegulatory", label: "Have you ever had a license denied, suspended, revoked, or been subject to regulatory action?", section: "Disclosures", type: "yesno", required: true },
  { id: "disclosureCriminal", label: "Have you ever been convicted of a felony or a misdemeanor involving dishonesty?", section: "Disclosures", type: "yesno", required: true },
  { id: "disclosureDebt", label: "Do you owe unpaid commission chargebacks or debit balances to any carrier or agency?", section: "Disclosures", type: "yesno", required: true },
  { id: "disclosureDetail", label: "Explain each 'yes' answer", section: "Disclosures", type: "longtext", restricted: true,
    required: a => ["disclosureRegulatory", "disclosureCriminal", "disclosureDebt"].some(id => yes(a, id)),
    showIf: a => ["disclosureRegulatory", "disclosureCriminal", "disclosureDebt"].some(id => yes(a, id)),
    help: "Only the compliance team and the agency owner can read this." },
  { id: "attestTrue", label: "I confirm these answers are true and complete to the best of my knowledge.", section: "Attestation", type: "attest", required: true },
  { id: "attestNoAuthority", label: "I understand that being admitted to the agency doesn't authorize me to sell any product until my licenses, agreements, appointments, and training are confirmed.", section: "Attestation", type: "attest", required: true },
];

const visible = (q: Question, a: ApplicationAnswers) => !q.showIf || q.showIf(a);
const required = (q: Question, a: ApplicationAnswers) => typeof q.required === "function" ? q.required(a) : q.required;
const empty = (v: unknown) => v === undefined || v === "" || v === false || (Array.isArray(v) && !v.length);

/** Cleans untrusted input: only known questions, bounded strings, allowed codes. */
export function cleanAnswers(input: unknown): ApplicationAnswers {
  const raw = input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {};
  const out: ApplicationAnswers = {};
  for (const q of QUESTIONS) {
    const v = raw[q.id];
    if (v === undefined || v === null) continue;
    if (q.type === "lines") { if (Array.isArray(v)) out[q.id] = [...new Set(v.filter((x): x is string => (LINES as readonly string[]).includes(String(x))))]; continue; }
    if (q.type === "states") { if (Array.isArray(v)) out[q.id] = [...new Set(v.filter((x): x is string => (STATES as readonly string[]).includes(String(x))))].slice(0, 60); continue; }
    if (q.type === "state") { if ((STATES as readonly string[]).includes(String(v))) out[q.id] = String(v); continue; }
    if (q.type === "yesno") { if (v === "yes" || v === "no") out[q.id] = v; else if (typeof v === "boolean") out[q.id] = v ? "yes" : "no"; continue; }
    if (q.type === "attest") { if (v === true) out[q.id] = true; continue; }
    if (typeof v === "string") out[q.id] = v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").slice(0, q.type === "longtext" ? 4000 : 200).trim();
  }
  return out;
}

export function validateAnswers(a: ApplicationAnswers) {
  const errors: Record<string, string> = {};
  for (const q of QUESTIONS) {
    if (!visible(q, a)) continue;
    if (required(q, a) && empty(a[q.id])) errors[q.id] = q.type === "attest" ? "Please confirm this statement." : "This is required.";
  }
  if (typeof a.email === "string" && a.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email)) errors.email = "Enter a valid email address.";
  if (typeof a.npn === "string" && a.npn && !/^\d{1,10}$/.test(a.npn)) errors.npn = "An NPN is up to 10 digits.";
  return errors;
}

/** Drops answers to hidden conditional questions so stale data isn't submitted. */
export function visibleAnswers(a: ApplicationAnswers): ApplicationAnswers {
  return Object.fromEntries(Object.entries(a).filter(([id]) => { const q = QUESTIONS.find(x => x.id === id); return q && visible(q, a); }));
}

export function redactAnswers(a: ApplicationAnswers, canSeeRestricted: boolean): ApplicationAnswers {
  if (canSeeRestricted) return a;
  return Object.fromEntries(Object.entries(a).map(([id, v]) => QUESTIONS.find(q => q.id === id)?.restricted ? [id, "[restricted]"] : [id, v]));
}

export function diffAnswers(before: ApplicationAnswers, after: ApplicationAnswers) {
  const ids = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...ids].filter(id => JSON.stringify(before[id]) !== JSON.stringify(after[id]))
    .map(id => ({ id, label: QUESTIONS.find(q => q.id === id)?.label ?? id, before: before[id], after: after[id] }));
}
