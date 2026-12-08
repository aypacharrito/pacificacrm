/**
 * Contract template registry: the two binders are separate families (LH-01…19, PC-01…19).
 * Every version starts as a draft because the package is marked for counsel and owner review;
 * nothing can be sent until an exact version is approved with recorded evidence.
 */
import type { ISOTime } from "./types";

export const PACKAGE_DATE = "2026-12-07";
export const FORMS: { n: string; title: string; optional?: "election" | "release" }[] = [
  { n: "01", title: "Independent producer agreement" },
  { n: "02", title: "Line-specific producer agreement" },
  { n: "03", title: "Subagency agreement", optional: "election" },
  { n: "04", title: "Commission and compensation agreement" },
  { n: "05", title: "Renewal and residual commission agreement" },
  { n: "06", title: "Chargeback and commission advance agreement", optional: "election" },
  { n: "07", title: "Confidentiality and data protection agreement" },
  { n: "08", title: "Book-of-business and economic rights agreement" },
  { n: "09", title: "Termination, transition, and optional specific release", optional: "release" },
  { n: "10", title: "Compliance acknowledgment" },
  { n: "11", title: "Electronic signature and records consent" },
  { n: "12", title: "Agent code of conduct" },
  { n: "13", title: "Producer onboarding application" },
  { n: "14", title: "Carrier appointment request authorization" },
  { n: "15", title: "Errors and omissions insurance requirements" },
  { n: "16", title: "Customer information protection policy" },
  { n: "17", title: "W-9 and payment onboarding checklist" },
  { n: "18", title: "Agency hierarchy and authority schedule" },
  { n: "19", title: "Commission schedule and compensation amendment" },
];
export const FAMILY_TITLE = { LH: "Life, health, Medicare & annuity", PC: "Property & casualty" } as const;
export const FAMILY_SOURCE = { LH: "01_Life_and_Health_Contracting_Package.docx", PC: "02_Property_and_Casualty_Contracting_Package.docx" } as const;

export type TemplateStatus = "draft" | "in_review" | "approved" | "retired";
export type TemplateVersion = {
  id: string; family: "LH" | "PC"; code: string; title: string; version: string; optional?: "election" | "release";
  status: TemplateStatus; source: string; approvals: { at: ISOTime; by: string; kind: "counsel" | "owner"; reference: string }[];
};

export function seedTemplates(): TemplateVersion[] {
  return (["LH", "PC"] as const).flatMap(family => FORMS.map(form => ({
    id: `${family}-${form.n}@${PACKAGE_DATE}`, family, code: `${family}-${form.n}`, title: form.title, version: PACKAGE_DATE,
    ...(form.optional ? { optional: form.optional } : {}), status: "draft" as const, source: FAMILY_SOURCE[family], approvals: [],
  })));
}

/** Detects unfilled bracketed placeholders such as "[Agency legal name]" in populated terms. */
export function unfilledPlaceholders(text: string) {
  return [...new Set(text.match(/\[[^\]\n]{2,80}\]/g) ?? [])];
}

/** A packet may only include approved versions, every required form, and only elections the producer explicitly chose. */
export function packetProblems(templates: TemplateVersion[], family: "LH" | "PC", chosenIds: string[], elections: string[]) {
  const problems: string[] = [];
  const familyTemplates = templates.filter(t => t.family === family && t.status !== "retired");
  for (const form of FORMS) {
    const code = `${family}-${form.n}`;
    const chosen = familyTemplates.find(t => t.code === code && chosenIds.includes(t.id));
    if (form.optional && !elections.includes(code)) { if (chosen) problems.push(`${code} is optional and wasn't elected.`); continue; }
    if (!chosen) { problems.push(`${code} ${form.title} is missing from the packet.`); continue; }
    if (chosen.status !== "approved") problems.push(`${code} hasn't been approved by counsel and the owner.`);
  }
  return problems;
}
