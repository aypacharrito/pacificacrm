"use client";
/**
 * Contracting: producer onboarding, licensing evidence, carrier access and the agency's review queue.
 * Every status shown here comes from the server; nothing is marked saved, verified or approved
 * until the server confirms it, and permission is re-checked on the server for every action.
 */
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import styles from "./ContractingCenter.module.css";
import { diffAnswers } from "../lib/contracting/application";
import { LINE_LABEL, LINES, STATES, type Line } from "../lib/contracting/types";
import type { ContractingView } from "../lib/contracting/view";
import type { AuditEvent } from "../lib/contracting/types";

type View = ContractingView & { audit: AuditEvent[]; serverTime: string };
type Command = { type: string; [key: string]: unknown };
type ActResult = { ok: true; result: unknown } | { ok: false; error: string; fields?: Record<string, string>; problems?: string[] };
type Tab = "path" | "application" | "licenses" | "carriers" | "training" | "agreements" | "review" | "verify" | "appointments" | "setup" | "decisions" | "audit";

const DECISION = { allowed: ["✓", "Allowed"], review_required: ["!", "Needs review"], blocked: ["✕", "Blocked"] } as const;
const OWNER_LABEL = { producer: "You", agency: "Agency", carrier: "Carrier" } as const;
const words = (s: string) => s.replaceAll("_", " ");
const today = () => new Date().toISOString().slice(0, 10);

export default function ContractingCenter() {
  const [view, setView] = useState<View | null>(null);
  const [loadError, setLoadError] = useState("");
  const [tab, setTab] = useState<Tab>("path");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/contracting", { cache: "no-store", signal });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || "Contracting couldn't load.");
      setView(data); setLoadError("");
    } catch (error) {
      if (!signal?.aborted) setLoadError(error instanceof Error ? error.message : "Contracting couldn't load.");
    }
  }, []);
  useEffect(() => { const controller = new AbortController(); void load(controller.signal); return () => controller.abort(); }, [load]);

  const act = useCallback(async (command: Command, success: string): Promise<ActResult> => {
    setBusy(true); setNotice("");
    try {
      const response = await fetch("/api/contracting", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(command) });
      const data = await response.json().catch(() => ({ error: "The server's answer couldn't be read. Nothing is confirmed; reload to check." }));
      if (!response.ok) { setNotice(data.error); return { ok: false, error: data.error, fields: data.fields, problems: data.problems }; }
      setNotice(success);
      await load();
      return { ok: true, result: data.result };
    } catch {
      const error = "Couldn't reach Pacifica. Nothing is confirmed; check your connection and try again.";
      setNotice(error); return { ok: false, error };
    } finally { setBusy(false); }
  }, [load]);

  if (loadError && !view) return <section className={styles.shell} aria-labelledby="contracting-title">
    <h1 id="contracting-title" className={styles.title}>Contracting</h1>
    <div className={styles.callout} role="alert"><b>Contracting didn&apos;t load.</b><p>{loadError}</p><button type="button" className={styles.primary} onClick={() => void load()}>Try again</button></div>
  </section>;
  if (!view) return <section className={styles.shell} aria-busy="true" aria-labelledby="contracting-title">
    <h1 id="contracting-title" className={styles.title}>Contracting</h1>
    <div className={styles.skeleton} aria-hidden="true"><i /><i /><i /></div><p role="status" className={styles.muted}>Loading your contracting records…</p>
  </section>;

  const isOwner = view.roles.includes("owner");
  const producerTabs: [Tab, string][] = [["path", "Path to ready"], ["application", "Application"], ["licenses", "Licenses"], ["carriers", "Carrier access"], ["training", "Training & E&O"], ["agreements", "Agreements"]];
  const staffTabs: [Tab, string][] = view.staff ? [["review", "Review queue"], ["verify", "Verification"], ["appointments", "Appointments"], ...(isOwner ? [["setup", "Agency setup"], ["decisions", "Owner decisions"]] as [Tab, string][] : []), ["audit", "Audit log"]] : [];
  const tabs = [...(view.me || !view.staff ? producerTabs : []), ...staffTabs];
  const activeTab = tabs.some(([id]) => id === tab) ? tab : tabs[0][0];
  const hasDemo = view.producers.some(p => p.synthetic);

  return <section className={styles.shell} aria-labelledby="contracting-title">
    <header className={styles.header}>
      <div>
        <h1 id="contracting-title" className={styles.title}>Contracting</h1>
        <p className={styles.muted}>Agency admission, licensing evidence, agreements and carrier access. Being admitted to the agency never by itself allows selling.</p>
      </div>
      <p className={styles.roles}><span className={styles.muted}>Your access:</span> {view.roles.map(words).join(", ")}</p>
    </header>
    {hasDemo && <p className={styles.demo} role="note"><b>Demonstration data.</b> Records marked “(fictional)” are invented for review and can never authorize real activity.</p>}
    <nav className={styles.tabs} aria-label="Contracting sections">
      {tabs.map(([id, label]) => <button key={id} type="button" aria-current={activeTab === id ? "page" : undefined} onClick={() => { setTab(id); setNotice(""); }}>{label}</button>)}
    </nav>
    <p className={styles.notice} role="status" aria-live="polite">{notice}</p>
    <div className={styles.body} aria-busy={busy}>
      {activeTab === "path" && <PathToReady view={view} act={act} busy={busy} onGo={setTab} />}
      {activeTab === "application" && <ApplicationForm view={view} act={act} busy={busy} />}
      {activeTab === "licenses" && <Licenses view={view} act={act} busy={busy} />}
      {activeTab === "carriers" && <CarrierAccess view={view} act={act} busy={busy} />}
      {activeTab === "training" && <Training view={view} act={act} busy={busy} />}
      {activeTab === "agreements" && <Agreements view={view} />}
      {activeTab === "review" && <ReviewQueue view={view} act={act} busy={busy} />}
      {activeTab === "verify" && <Verification view={view} act={act} busy={busy} />}
      {activeTab === "appointments" && <AppointmentDesk view={view} act={act} busy={busy} />}
      {activeTab === "setup" && <AgencySetup view={view} act={act} busy={busy} />}
      {activeTab === "decisions" && <Decisions view={view} act={act} busy={busy} />}
      {activeTab === "audit" && <AuditLog view={view} />}
    </div>
  </section>;
}

type Props = { view: View; act: (c: Command, success: string) => Promise<ActResult>; busy: boolean };

function Decision({ value }: { value: keyof typeof DECISION }) {
  const [glyph, label] = DECISION[value];
  return <span className={`${styles.pill} ${styles[value]}`}><span aria-hidden="true">{glyph}</span> {label}</span>;
}

function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return <div className={styles.empty}><b>{title}</b>{children && <p>{children}</p>}</div>;
}

function Field({ label, error, help, children }: { label: string; error?: string; help?: string; children: (id: string, describedBy?: string) => React.ReactNode }) {
  const id = useId();
  const describedBy = [help ? `${id}-help` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined;
  return <div className={styles.field}>
    <label htmlFor={id}>{label}</label>
    {children(id, describedBy)}
    {help && <small id={`${id}-help`}>{help}</small>}
    {error && <small id={`${id}-error`} className={styles.error}>{error}</small>}
  </div>;
}

function LinePicker({ value, onChange, options = [...LINES], legend }: { value: Line[]; onChange: (v: Line[]) => void; options?: Line[]; legend: string }) {
  return <fieldset className={styles.checks}><legend>{legend}</legend>
    {options.map(line => <label key={line}><input type="checkbox" checked={value.includes(line)} onChange={e => onChange(e.target.checked ? [...value, line] : value.filter(l => l !== line))} /> {LINE_LABEL[line]}</label>)}
  </fieldset>;
}

function StateSelect({ id, value, onChange, describedBy, options = [...STATES] }: { id: string; value: string; onChange: (v: string) => void; describedBy?: string; options?: string[] }) {
  return <select id={id} value={value} aria-describedby={describedBy} onChange={e => onChange(e.target.value)}>
    <option value="">Choose…</option>{options.map(s => <option key={s}>{s}</option>)}
  </select>;
}

// ---- Producer screens --------------------------------------------------------------------

function PathToReady({ view, act, busy, onGo }: Props & { onGo: (t: Tab) => void }) {
  const me = view.me;
  if (!me) return <div className={styles.callout}><b>Join the agency as a producer</b>
    <p>Start a producer application. You&apos;ll be able to save a draft and come back; nothing is sent to a carrier or state from here.</p>
    <button type="button" className={styles.primary} disabled={busy} onClick={() => void act({ type: "producer.start" }, "Application started.").then(r => r.ok && onGo("application"))}>Start my application</button>
  </div>;
  const app = view.applications[0];
  const steps: [string, boolean, string, Tab][] = [
    ["Agency application", me.admission === "admitted", me.admission === "admitted" ? "Admitted to the agency" : app ? `Application ${words(app.status)}` : "Not started", "application"],
    ["Licenses verified", view.licenses.some(l => l.status === "verified_active"), `${view.licenses.filter(l => l.status === "verified_active").length} of ${view.licenses.length} verified`, "licenses"],
    ["Agreements signed", view.contracts.some(c => c.status === "complete"), view.contracts.length ? view.contracts.map(c => `${c.family}: ${words(c.status)}`).join(" · ") : "Not prepared yet", "agreements"],
    ["E&O on file", view.coverages.some(c => c.verifiedBy), view.coverages.length ? (view.coverages.some(c => c.verifiedBy) ? "Verified" : "Waiting for verification") : "Not added", "training"],
    ["Carrier appointments", view.appointments.some(a => a.status === "effective"), `${view.appointments.length} confirmed · ${view.appointmentRequests.filter(r => !["approved", "declined", "cancelled"].includes(r.status)).length} pending`, "carriers"],
  ];
  return <>
    <ol className={styles.steps}>
      {steps.map(([label, done, detail, target]) => <li key={label}>
        <span className={done ? styles.stepDone : styles.stepOpen} aria-hidden="true">{done ? "✓" : ""}</span>
        <div><b>{label}</b><span className={styles.muted}>{done ? "Done · " : "Open · "}{detail}</span></div>
        <button type="button" aria-label={`Open ${label}`} onClick={() => onGo(target)}>Open</button>
      </li>)}
    </ol>
    <h2 className={styles.h2}>What you can do today</h2>
    {me.admission !== "admitted" ? <Empty title="Selling stays unavailable until the agency approves your application.">Once you&apos;re admitted, each carrier, state and product is checked separately here.</Empty>
      : !view.readiness.length ? <Empty title="The agency hasn't published carrier routes yet.">When it does, each one appears here with exactly what&apos;s missing.</Empty>
        : <ReadinessTable items={view.readiness} />}
    <p className={styles.small}>Checked {new Date(view.serverTime).toLocaleString()}. Pacifica checks again on the server at the moment you take any protected action.</p>
  </>;
}

function ReadinessTable({ items }: { items: View["readiness"] }) {
  return <div className={styles.list}>
    {items.map(item => <details key={`${item.insurerId}-${item.jurisdiction}-${item.line}`} className={styles.row}>
      <summary><span><b>{item.insurer}</b><span className={styles.muted}>{LINE_LABEL[item.line]} · {item.jurisdiction}</span></span><Decision value={item.evaluation.decision} /></summary>
      {item.evaluation.reasons.length > 0 && <ul className={styles.reasons}>
        {item.evaluation.reasons.map((r, i) => <li key={i}><b>{r.message}</b><span>Next: {r.nextAction} <em>({OWNER_LABEL[r.owner]})</em></span></li>)}
      </ul>}
      {item.evaluation.satisfied.length > 0 && <ul className={styles.satisfied}>{item.evaluation.satisfied.map((s, i) => <li key={i}><span aria-hidden="true">✓</span> {s.message}</li>)}</ul>}
    </details>)}
  </div>;
}

function ApplicationForm({ view, act, busy }: Props) {
  const app = view.applications[0];
  const [answers, setAnswers] = useState<Record<string, unknown>>(() => app?.draft ?? {});
  const [errors, setErrors] = useState<Record<string, string>>({});
  if (!app) return <Empty title="No application yet.">Start one from Path to ready.</Empty>;
  const editable = app.status === "draft" || app.status === "needs_information";
  const yes = (id: string) => answers[id] === "yes";
  const lastDecision = app.decisions.at(-1);
  const sections = [...new Set(view.questions.map(q => q.section))];
  const visible = (q: View["questions"][number]) => !q.conditional || (q.id.startsWith("entity") ? yes("hasEntity") : ["disclosureRegulatory", "disclosureCriminal", "disclosureDebt"].some(yes));
  const set = (id: string, value: unknown) => setAnswers(a => ({ ...a, [id]: value }));
  async function submit(kind: "save" | "submit") {
    const r = await act({ type: kind === "save" ? "application.saveDraft" : "application.submit", answers, expectedVersion: app.version },
      kind === "save" ? "Draft saved." : "Application submitted. A reviewer will look at it next.");
    setErrors(!r.ok && r.fields ? r.fields : {});
  }
  return <>
    <div className={styles.callout}>
      <b>Status: {words(app.status)}</b>
      {app.status === "needs_information" && lastDecision && <p>The reviewer asked: “{lastDecision.reason}”. Update your answers and submit again; your earlier submission is kept.</p>}
      {!editable && app.status !== "withdrawn" && <p>Your answers are with the agency. You&apos;ll be able to edit if a reviewer asks for changes.</p>}
      <p className={styles.small}>Question set {app.questionSet} · {app.snapshots.length} submitted version{app.snapshots.length === 1 ? "" : "s"}</p>
    </div>
    <form className={styles.form} onSubmit={e => { e.preventDefault(); void submit("submit"); }} noValidate>
      {sections.map(section => <fieldset key={section} className={styles.section} disabled={!editable || busy}>
        <legend>{section}</legend>
        {view.questions.filter(q => q.section === section && visible(q)).map(q => q.type === "lines"
          ? <div key={q.id}><LinePicker legend={q.label} value={(answers[q.id] as Line[]) ?? []} onChange={v => set(q.id, v)} />{errors[q.id] && <small className={styles.error}>{errors[q.id]}</small>}</div>
          : q.type === "attest"
            ? <label key={q.id} className={styles.attest}><input type="checkbox" checked={answers[q.id] === true} onChange={e => set(q.id, e.target.checked)} aria-invalid={Boolean(errors[q.id])} /> <span>{q.label}{errors[q.id] && <small className={styles.error}> {errors[q.id]}</small>}</span></label>
            : <Field key={q.id} label={q.label + (q.required === true ? "" : q.required === "conditional" ? "" : " (optional)")} error={errors[q.id]} help={q.help}>
              {(id, d) => q.type === "yesno"
                ? <select id={id} aria-describedby={d} aria-invalid={Boolean(errors[q.id])} value={String(answers[q.id] ?? "")} onChange={e => set(q.id, e.target.value)}><option value="">Choose…</option><option value="no">No</option><option value="yes">Yes</option></select>
                : q.type === "state" ? <StateSelect id={id} describedBy={d} value={String(answers[q.id] ?? "")} onChange={v => set(q.id, v)} />
                  : q.type === "states" ? <input id={id} aria-describedby={d} value={((answers[q.id] as string[]) ?? []).join(", ")} placeholder="CA, NV" onChange={e => set(q.id, e.target.value.toUpperCase().split(/[\s,]+/).filter(Boolean))} />
                    : q.type === "longtext" ? <textarea id={id} aria-describedby={d} aria-invalid={Boolean(errors[q.id])} rows={3} value={String(answers[q.id] ?? "")} onChange={e => set(q.id, e.target.value)} />
                      : <input id={id} type={q.type === "email" ? "email" : "text"} aria-describedby={d} aria-invalid={Boolean(errors[q.id])} value={String(answers[q.id] ?? "")} onChange={e => set(q.id, e.target.value)} />}
            </Field>)}
      </fieldset>)}
      {editable && <footer className={styles.actions}>
        <button type="button" disabled={busy} onClick={() => void submit("save")}>Save draft</button>
        <button type="submit" className={styles.primary} disabled={busy}>{app.status === "needs_information" ? "Resubmit" : "Submit application"}</button>
      </footer>}
      {!["approved", "declined", "withdrawn"].includes(app.status) && <button type="button" className={styles.link} disabled={busy}
        onClick={() => void act({ type: "application.withdraw" }, "Application withdrawn.")}>Withdraw my application</button>}
    </form>
  </>;
}

function Licenses({ view, act, busy }: Props) {
  const [form, setForm] = useState({ jurisdiction: "", licenseNumber: "", licenseClass: "resident", expirationDate: "", lines: [] as Line[] });
  if (!view.me) return <Empty title="Start your application first." />;
  return <>
    {!view.licenses.length ? <Empty title="No licenses on file.">Add each state license. An NPN identifies you, but each license is verified separately against the state.</Empty>
      : <div className={styles.list}>{view.licenses.map(l => {
        const v = view.verifications.find(x => x.id === l.lastVerificationId);
        return <div key={l.id} className={styles.row}><span><b>{l.jurisdiction} {words(l.licenseClass)} · {l.licenseNumber}</b>
          <span className={styles.muted}>{l.lines.map(x => LINE_LABEL[x]).join(", ")}{l.expirationDate ? ` · expires ${l.expirationDate}` : ""}</span>
          <span className={styles.small}>{v ? `Last checked ${v.validAsOf} via ${words(v.source)}: ${words(v.result)}` : "Not yet checked by the agency"}</span></span>
          <span className={styles.status}>{words(l.status)}</span></div>;
      })}</div>}
    <form className={styles.form} onSubmit={e => { e.preventDefault(); void act({ type: "license.add", ...form }, "License added. It shows as reported until the agency verifies it.").then(r => r.ok && setForm({ jurisdiction: "", licenseNumber: "", licenseClass: "resident", expirationDate: "", lines: [] })); }}>
      <h2 className={styles.h2}>Add a license</h2>
      <div className={styles.grid}>
        <Field label="State">{(id) => <StateSelect id={id} value={form.jurisdiction} onChange={v => setForm({ ...form, jurisdiction: v })} />}</Field>
        <Field label="License number">{(id) => <input id={id} value={form.licenseNumber} onChange={e => setForm({ ...form, licenseNumber: e.target.value })} />}</Field>
        <Field label="Type">{(id) => <select id={id} value={form.licenseClass} onChange={e => setForm({ ...form, licenseClass: e.target.value })}><option value="resident">Resident</option><option value="nonresident">Nonresident</option></select>}</Field>
        <Field label="Expiration date (optional)">{(id) => <input id={id} type="date" value={form.expirationDate} onChange={e => setForm({ ...form, expirationDate: e.target.value })} />}</Field>
      </div>
      <LinePicker legend="Lines of authority on this license" value={form.lines} onChange={lines => setForm({ ...form, lines })} />
      <footer className={styles.actions}><button type="submit" className={styles.primary} disabled={busy}>Add license</button></footer>
    </form>
  </>;
}

function CarrierAccess({ view, act, busy }: Props) {
  const [pick, setPick] = useState<{ relationshipId: string; jurisdiction: string; lines: Line[] }>({ relationshipId: "", jurisdiction: "", lines: [] });
  const route = view.catalog.find(c => c.id === pick.relationshipId);
  const admitted = view.me?.admission === "admitted";
  return <>
    <p className={styles.callout}><b>Requested isn&apos;t appointed.</b> The agency prepares and submits requests; only the carrier&apos;s confirmation makes an appointment effective, and it may approve some products and not others.</p>
    <h2 className={styles.h2}>Your requests</h2>
    {!view.appointmentRequests.length ? <Empty title="No carrier requests yet." /> : <div className={styles.list}>{view.appointmentRequests.map(r => {
      const c = view.catalog.find(x => x.id === r.relationshipId);
      const appt = view.appointments.filter(a => a.requestId === r.id);
      return <details key={r.id} className={styles.row}><summary><span><b>{c?.insurer ?? "Carrier"}</b><span className={styles.muted}>{r.jurisdiction} · {r.lines.map(l => LINE_LABEL[l]).join(", ")}</span></span><span className={styles.status}>{words(r.status)}</span></summary>
        {appt.map(a => <p key={a.id} className={styles.small}>Carrier confirmed {a.lines.map(l => LINE_LABEL[l]).join(", ")} effective {a.effectiveDate} (ref {a.evidence.reference}).</p>)}
        <ol className={styles.history}>{r.history.map((h, i) => <li key={i}><time>{new Date(h.at).toLocaleDateString()}</time> {words(h.to)}: {h.note}</li>)}</ol>
      </details>;
    })}</div>}
    <h2 className={styles.h2}>Request carrier access</h2>
    {!admitted ? <Empty title="Available after the agency admits you." />
      : !view.catalog.length ? <Empty title="No carrier routes are available through the agency yet.">Carriers appear here only when the agency has a documented agreement covering them.</Empty>
        : <form className={styles.form} onSubmit={e => { e.preventDefault(); void act({ type: "appointment.request", ...pick }, "Request sent to the agency's licensing team. Nothing has been sent to the carrier yet.").then(r => r.ok && setPick({ relationshipId: "", jurisdiction: "", lines: [] })); }}>
          <div className={styles.grid}>
            <Field label="Carrier">{id => <select id={id} value={pick.relationshipId} onChange={e => setPick({ relationshipId: e.target.value, jurisdiction: "", lines: [] })}><option value="">Choose…</option>{view.catalog.map(c => <option key={c.id} value={c.id}>{c.insurer}</option>)}</select>}</Field>
            <Field label="State">{id => <StateSelect id={id} value={pick.jurisdiction} options={route?.jurisdictions ?? []} onChange={v => setPick({ ...pick, jurisdiction: v })} />}</Field>
          </div>
          {route && <LinePicker legend="Products" options={route.lines} value={pick.lines} onChange={lines => setPick({ ...pick, lines })} />}
          <footer className={styles.actions}><button type="submit" className={styles.primary} disabled={busy || !route}>Request access</button></footer>
        </form>}
  </>;
}

function Training({ view, act, busy }: Props) {
  const [done, setDone] = useState({ requirementId: "", provider: "", completedOn: "", expiresOn: "", evidence: "" });
  const [eo, setEo] = useState({ insurer: "", policyRef: "", effectiveDate: "", expirationDate: "", evidence: "" });
  if (!view.me) return <Empty title="Start your application first." />;
  return <>
    <h2 className={styles.h2}>Training</h2>
    {!view.trainingRequirements.length ? <Empty title="The agency hasn't adopted any training requirements yet." /> : <div className={styles.list}>{view.trainingRequirements.map(t => {
      const c = view.trainingCompletions.filter(x => x.requirementId === t.id).sort((a, b) => b.completedOn.localeCompare(a.completedOn))[0];
      const state = !c ? "Not started" : c.status === "rejected" ? "Rejected: resubmit" : c.status === "submitted" ? "Waiting for verification"
        : c.expiresOn && c.expiresOn < today() ? `Expired ${c.expiresOn}` : t.requiresCarrierAcceptance && !c.carrierAcceptedAt ? "Complete · carrier acceptance pending" : "Current";
      return <div key={t.id} className={styles.row}><span><b>{t.title}</b><span className={styles.muted}>{t.lines.map(l => LINE_LABEL[l]).join(", ")}{t.planYear ? ` · plan year ${t.planYear}` : ""}{t.status === "proposed" ? " · rule under review" : ""}</span></span><span className={styles.status}>{state}</span></div>;
    })}</div>}
    <form className={styles.form} onSubmit={e => { e.preventDefault(); void act({ type: "training.complete", ...done }, "Training recorded. The agency verifies it next.").then(r => r.ok && setDone({ requirementId: "", provider: "", completedOn: "", expiresOn: "", evidence: "" })); }}>
      <h3 className={styles.h3}>Report a completed course</h3>
      <div className={styles.grid}>
        <Field label="Requirement">{id => <select id={id} value={done.requirementId} onChange={e => setDone({ ...done, requirementId: e.target.value })}><option value="">Choose…</option>{view.trainingRequirements.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}</select>}</Field>
        <Field label="Provider">{id => <input id={id} value={done.provider} onChange={e => setDone({ ...done, provider: e.target.value })} />}</Field>
        <Field label="Completed on">{id => <input id={id} type="date" value={done.completedOn} onChange={e => setDone({ ...done, completedOn: e.target.value })} />}</Field>
        <Field label="Expires on (optional)">{id => <input id={id} type="date" value={done.expiresOn} onChange={e => setDone({ ...done, expiresOn: e.target.value })} />}</Field>
        <Field label="Certificate reference" help="The certificate number or file name. Secure document upload comes in a later release.">{(id, d) => <input id={id} aria-describedby={d} value={done.evidence} onChange={e => setDone({ ...done, evidence: e.target.value })} />}</Field>
      </div>
      <footer className={styles.actions}><button type="submit" className={styles.primary} disabled={busy}>Record completion</button></footer>
    </form>
    <h2 className={styles.h2}>Errors & omissions coverage</h2>
    {!view.coverages.length ? <Empty title="No E&O on file." /> : <div className={styles.list}>{view.coverages.map(c => <div key={c.id} className={styles.row}><span><b>{c.insurer} · {c.policyRef}</b><span className={styles.muted}>{c.effectiveDate} to {c.expirationDate}</span></span><span className={styles.status}>{c.verifiedBy ? "Verified" : "Waiting for verification"}</span></div>)}</div>}
    <form className={styles.form} onSubmit={e => { e.preventDefault(); void act({ type: "coverage.add", ...eo }, "E&O added. The agency verifies it next.").then(r => r.ok && setEo({ insurer: "", policyRef: "", effectiveDate: "", expirationDate: "", evidence: "" })); }}>
      <div className={styles.grid}>
        <Field label="E&O insurer">{id => <input id={id} value={eo.insurer} onChange={e => setEo({ ...eo, insurer: e.target.value })} />}</Field>
        <Field label="Policy number">{id => <input id={id} value={eo.policyRef} onChange={e => setEo({ ...eo, policyRef: e.target.value })} />}</Field>
        <Field label="Effective">{id => <input id={id} type="date" value={eo.effectiveDate} onChange={e => setEo({ ...eo, effectiveDate: e.target.value })} />}</Field>
        <Field label="Expires">{id => <input id={id} type="date" value={eo.expirationDate} onChange={e => setEo({ ...eo, expirationDate: e.target.value })} />}</Field>
        <Field label="Declarations page reference">{id => <input id={id} value={eo.evidence} onChange={e => setEo({ ...eo, evidence: e.target.value })} />}</Field>
      </div>
      <footer className={styles.actions}><button type="submit" className={styles.primary} disabled={busy}>Add E&O</button></footer>
    </form>
  </>;
}

function Agreements({ view }: { view: View }) {
  const pending = view.templates.filter(t => t.status !== "approved").length;
  return <>
    {!view.contracts.length ? <Empty title="No agreements prepared for you yet.">The agency prepares your packet after admission. Optional advances, subagency terms and releases are never selected for you.</Empty>
      : <div className={styles.list}>{view.contracts.map(c => <div key={c.id} className={styles.row}><span><b>{c.family === "LH" ? "Life & health" : "Property & casualty"} packet</b>
        <span className={styles.muted}>{c.signature ? (c.signature.kind === "wet_ink" ? "Wet-ink signature reviewed" : `Signed via ${c.signature.provider}`) : "Not signed"}{c.effectiveDate ? ` · effective ${c.effectiveDate}` : ""}</span></span><span className={styles.status}>{words(c.status)}</span></div>)}</div>}
    <p className={styles.small}>{pending} of {view.templates.length} agreement templates are still awaiting counsel and owner approval. A packet can only be prepared from approved versions.</p>
  </>;
}

// ---- Staff screens -----------------------------------------------------------------------

function nameOf(view: View, producerId: string) { return view.producers.find(p => p.id === producerId)?.legalName ?? "Unknown producer"; }

function ReviewQueue({ view, act, busy }: Props) {
  const queue = view.applications.filter(a => ["submitted", "review"].includes(a.status));
  const [reason, setReason] = useState<Record<string, string>>({});
  if (!queue.length) return <Empty title="No applications are waiting for review." />;
  return <div className={styles.list}>{queue.map(a => {
    const last = a.snapshots.at(-1), prior = a.snapshots.at(-2);
    const changes = last && prior ? diffAnswers(prior.answers, last.answers) : [];
    const decide = (to: string, msg: string) => void act({ type: "application.review", applicationId: a.id, to, reason: reason[a.id] ?? "", expectedVersion: a.version }, msg);
    return <details key={a.id} className={styles.row} open>
      <summary><span><b>{nameOf(view, a.producerId)}</b><span className={styles.muted}>Version {last?.version} · submitted {last ? new Date(last.submittedAt).toLocaleString() : ""}</span></span><span className={styles.status}>{words(a.status)}</span></summary>
      {changes.length > 0 && <div className={styles.callout}><b>Changed since the last submission</b><ul>{changes.map(c => <li key={c.id}>{c.label}: “{String(c.before ?? "")}” → “{String(c.after ?? "")}”</li>)}</ul></div>}
      <dl className={styles.answers}>{Object.entries(last?.answers ?? {}).map(([k, v]) => <div key={k}><dt>{view.questions.find(q => q.id === k)?.label ?? k}</dt><dd>{Array.isArray(v) ? v.join(", ") : v === true ? "Confirmed" : String(v)}</dd></div>)}</dl>
      <Field label="Reason (required for every decision)">{id => <textarea id={id} rows={2} value={reason[a.id] ?? ""} onChange={e => setReason({ ...reason, [a.id]: e.target.value })} />}</Field>
      <footer className={styles.actions}>
        <button type="button" disabled={busy} onClick={() => decide("needs_information", "Sent back to the applicant for corrections.")}>Ask for changes</button>
        <button type="button" disabled={busy} onClick={() => decide("declined", "Application declined.")}>Decline</button>
        <button type="button" className={styles.primary} disabled={busy} onClick={() => decide("approved", "Admitted to the agency. Selling still depends on licenses, agreements and appointments.")}>Admit to agency</button>
      </footer>
    </details>;
  })}</div>;
}

function Verification({ view, act, busy }: Props) {
  const [form, setForm] = useState<Record<string, { result: string; validAsOf: string; reference: string; expirationDate: string; lines: Line[] }>>({});
  const open = view.licenses.filter(l => l.status === "reported" || !l.lastVerificationId);
  const npn = view.producers.filter(p => p.admission === "admitted" && p.npn && !p.npnMatch);
  const training = view.trainingCompletions.filter(t => t.status === "submitted" || (t.status === "provider_verified" && !t.carrierAcceptedAt && view.trainingRequirements.find(r => r.id === t.requirementId)?.requiresCarrierAcceptance));
  const eo = view.coverages.filter(c => !c.verifiedBy);
  const subject = (l: View["licenses"][number]) => l.subjectType === "agency" ? view.agencyEntities.find(e => e.id === l.subjectId)?.legalName ?? "Agency" : nameOf(view, l.subjectId);
  if (!open.length && !npn.length && !training.length && !eo.length) return <Empty title="Nothing is waiting for verification." />;
  return <>
    {open.length > 0 && <h2 className={styles.h2}>Licenses</h2>}
    <p className={styles.small}>NIPR isn&apos;t connected, so record what the official state lookup shows. Don&apos;t bypass a lookup&apos;s human-verification checks.</p>
    <div className={styles.list}>{open.map(l => {
      const f = form[l.id] ?? { result: "verified_active", validAsOf: today(), reference: "", expirationDate: l.expirationDate ?? "", lines: l.lines };
      const set = (patch: Partial<typeof f>) => setForm({ ...form, [l.id]: { ...f, ...patch } });
      return <form key={l.id} className={styles.row} onSubmit={e => { e.preventDefault(); void act({ type: "license.verify", licenseId: l.id, source: "manual_official_lookup", linesConfirmed: f.lines, ...f }, "Verification recorded."); }}>
        <span><b>{subject(l)}: {l.jurisdiction} · {l.licenseNumber}</b><span className={styles.muted}>Reported lines: {l.lines.map(x => LINE_LABEL[x]).join(", ")}</span></span>
        <div className={styles.grid}>
          <Field label="Result">{id => <select id={id} value={f.result} onChange={e => set({ result: e.target.value })}>{["verified_active", "inactive", "expired", "suspended", "not_found", "mismatch", "source_unavailable"].map(r => <option key={r} value={r}>{words(r)}</option>)}</select>}</Field>
          <Field label="Checked as of">{id => <input id={id} type="date" value={f.validAsOf} onChange={e => set({ validAsOf: e.target.value })} />}</Field>
          <Field label="Where you checked">{id => <input id={id} placeholder="Official lookup URL or report ID" value={f.reference} onChange={e => set({ reference: e.target.value })} />}</Field>
          <Field label="Expiration shown">{id => <input id={id} type="date" value={f.expirationDate} onChange={e => set({ expirationDate: e.target.value })} />}</Field>
        </div>
        {f.result === "verified_active" && <LinePicker legend="Lines confirmed by the source" value={f.lines} onChange={lines => set({ lines })} />}
        <footer className={styles.actions}><button type="submit" className={styles.primary} disabled={busy}>Record check</button></footer>
      </form>;
    })}</div>
    {npn.length > 0 && <><h2 className={styles.h2}>NPN identity matches</h2><div className={styles.list}>{npn.map(p => <div key={p.id} className={styles.row}><span><b>{p.legalName}</b><span className={styles.muted}>NPN {p.npn}</span></span>
      <span className={styles.actions}><button type="button" disabled={busy} onClick={() => void act({ type: "npn.match", producerId: p.id, nameMatches: false }, "Recorded a name difference for review.")}>Name differs</button>
        <button type="button" className={styles.primary} disabled={busy} onClick={() => void act({ type: "npn.match", producerId: p.id, nameMatches: true }, "NPN match recorded.")}>Name matches</button></span></div>)}</div></>}
    {training.length > 0 && <><h2 className={styles.h2}>Training</h2><div className={styles.list}>{training.map(t => {
      const req = view.trainingRequirements.find(r => r.id === t.requirementId);
      return <div key={t.id} className={styles.row}><span><b>{nameOf(view, t.producerId)}: {req?.title}</b><span className={styles.muted}>{t.provider} · completed {t.completedOn} · {t.evidence}</span></span>
        <span className={styles.actions}>{t.status === "submitted" ? <><button type="button" disabled={busy} onClick={() => void act({ type: "training.verify", completionId: t.id, accept: false }, "Training rejected.")}>Reject</button>
          <button type="button" className={styles.primary} disabled={busy} onClick={() => void act({ type: "training.verify", completionId: t.id, accept: true }, "Training verified.")}>Verify</button></>
          : req?.requiresCarrierAcceptance ? <button type="button" disabled={busy} onClick={() => { const reference = window.prompt("Carrier ready-to-sell reference"); if (reference) void act({ type: "training.carrierAccept", completionId: t.id, reference }, "Carrier acceptance recorded."); }}>Record carrier acceptance</button> : null}</span></div>;
    })}</div></>}
    {eo.length > 0 && <><h2 className={styles.h2}>E&O</h2><div className={styles.list}>{eo.map(c => <div key={c.id} className={styles.row}><span><b>{nameOf(view, c.subjectId)}: {c.insurer}</b><span className={styles.muted}>{c.policyRef} · {c.effectiveDate} to {c.expirationDate} · {c.evidence}</span></span>
      <button type="button" className={styles.primary} disabled={busy} onClick={() => void act({ type: "coverage.verify", coverageId: c.id }, "E&O verified.")}>Verify declarations</button></div>)}</div></>}
  </>;
}

function AppointmentDesk({ view, act, busy }: Props) {
  const [ev, setEv] = useState<Record<string, { carrierReference: string; evidenceDescription: string; effectiveDate: string; approvedLines: Line[]; submissionRef: string; note: string }>>({});
  const open = view.appointmentRequests.filter(r => !["approved", "declined", "cancelled"].includes(r.status));
  if (!open.length) return <Empty title="No open appointment requests." />;
  return <div className={styles.list}>{open.map(r => {
    const rel = view.relationships.find(x => x.id === r.relationshipId);
    const insurer = view.insurers.find(i => i.id === rel?.insurerId)?.legalName ?? "Carrier";
    const f = ev[r.id] ?? { carrierReference: "", evidenceDescription: "", effectiveDate: "", approvedLines: r.lines, submissionRef: "", note: "" };
    const set = (patch: Partial<typeof f>) => setEv({ ...ev, [r.id]: { ...f, ...patch } });
    const move = (to: string, msg: string) => void act({ type: "appointment.transition", requestId: r.id, to, note: f.note, submissionRef: f.submissionRef, carrierReference: f.carrierReference, expectedVersion: r.version }, msg);
    return <details key={r.id} className={styles.row} open>
      <summary><span><b>{nameOf(view, r.producerId)} → {insurer}</b><span className={styles.muted}>{r.jurisdiction} · {r.lines.map(l => LINE_LABEL[l]).join(", ")} · via {rel?.requestChannel ?? "manual"} channel</span></span><span className={styles.status}>{words(r.status)}</span></summary>
      <div className={styles.grid}>
        <Field label="Note">{id => <input id={id} value={f.note} onChange={e => set({ note: e.target.value })} />}</Field>
        {r.status === "ready_for_submission" && <Field label="Submission reference" help="Where and how you submitted it (portal case number, email date).">{(id, d) => <input id={id} aria-describedby={d} value={f.submissionRef} onChange={e => set({ submissionRef: e.target.value })} />}</Field>}
      </div>
      <footer className={styles.actions}>
        {r.status === "eligibility_review" && <button type="button" disabled={busy} onClick={() => move("ready_for_submission", "Packet marked ready for submission.")}>Packet complete</button>}
        {r.status === "ready_for_submission" && <button type="button" disabled={busy} onClick={() => move("submitted", "Recorded as submitted to the carrier.")}>I submitted it to the carrier</button>}
        {r.status === "submitted" && <button type="button" disabled={busy} onClick={() => move("carrier_review", "Marked as under carrier review.")}>Carrier is reviewing</button>}
        {r.status !== "needs_information" && <button type="button" disabled={busy} onClick={() => move("needs_information", "Marked as needing information.")}>Needs information</button>}
        {r.status === "needs_information" && <button type="button" disabled={busy} onClick={() => move("eligibility_review", "Returned to eligibility review.")}>Back to review</button>}
        <button type="button" disabled={busy} onClick={() => move("cancelled", "Request cancelled.")}>Cancel request</button>
      </footer>
      {["submitted", "carrier_review"].includes(r.status) && <form className={styles.subform} onSubmit={e => { e.preventDefault(); void act({ type: "appointment.recordApproval", requestId: r.id, expectedVersion: r.version, ...f }, "Carrier appointment recorded with its evidence."); }}>
        <h3 className={styles.h3}>Record the carrier&apos;s decision</h3>
        <p className={styles.small}>Only record what the carrier actually sent. You can&apos;t approve a request you or the producer made up.</p>
        <div className={styles.grid}>
          <Field label="Carrier reference">{id => <input id={id} value={f.carrierReference} onChange={e => set({ carrierReference: e.target.value })} />}</Field>
          <Field label="What the carrier sent">{id => <input id={id} placeholder="Appointment confirmation email of 12/8" value={f.evidenceDescription} onChange={e => set({ evidenceDescription: e.target.value })} />}</Field>
          <Field label="Effective date">{id => <input id={id} type="date" value={f.effectiveDate} onChange={e => set({ effectiveDate: e.target.value })} />}</Field>
        </div>
        <LinePicker legend="Products the carrier approved" options={r.lines} value={f.approvedLines} onChange={approvedLines => set({ approvedLines })} />
        <footer className={styles.actions}>
          <button type="button" disabled={busy || !f.carrierReference} onClick={() => move("declined", "Carrier decline recorded.")}>Carrier declined</button>
          <button type="submit" className={styles.primary} disabled={busy}>Record approval</button>
        </footer>
      </form>}
    </details>;
  })}</div>;
}

function AgencySetup({ view, act, busy }: Props) {
  const entity = view.agencyEntities.find(e => !e.synthetic) ?? view.agencyEntities[0];
  const [ent, setEnt] = useState({ legalName: entity?.legalName ?? "", dba: entity?.dba ?? "", entityType: entity?.entityType ?? "", residentState: entity?.residentState ?? "CA", status: entity?.status ?? "draft" });
  const [days, setDays] = useState(String(view.settings.verificationFreshnessDays ?? ""));
  const [grant, setGrant] = useState({ userId: "", role: "licensing_specialist", reason: "" });
  const [counsel, setCounsel] = useState("");
  const hasRealData = view.producers.some(p => !p.synthetic);
  const grouped = useMemo(() => (["LH", "PC"] as const).map(f => [f, view.templates.filter(t => t.family === f)] as const), [view.templates]);
  return <>
    <h2 className={styles.h2}>Agency legal entity</h2>
    <p className={styles.small}>Owner decision OD-01. Use the exact legal name on the state&apos;s records.</p>
    <form className={styles.form} onSubmit={e => { e.preventDefault(); void act({ type: "entity.save", id: entity?.synthetic ? undefined : entity?.id, ...ent }, "Agency entity saved."); }}>
      <div className={styles.grid}>
        <Field label="Legal name">{id => <input id={id} value={ent.legalName} onChange={e => setEnt({ ...ent, legalName: e.target.value })} />}</Field>
        <Field label="DBA (optional)">{id => <input id={id} value={ent.dba} onChange={e => setEnt({ ...ent, dba: e.target.value })} />}</Field>
        <Field label="Entity type">{id => <input id={id} placeholder="LLC, corporation…" value={ent.entityType} onChange={e => setEnt({ ...ent, entityType: e.target.value })} />}</Field>
        <Field label="Resident state">{id => <StateSelect id={id} value={ent.residentState} onChange={v => setEnt({ ...ent, residentState: v as typeof ent.residentState })} />}</Field>
        <Field label="Status">{id => <select id={id} value={ent.status} onChange={e => setEnt({ ...ent, status: e.target.value as typeof ent.status })}><option value="draft">Draft</option><option value="active">Active</option><option value="inactive">Inactive</option></select>}</Field>
      </div>
      <footer className={styles.actions}><button type="submit" className={styles.primary} disabled={busy}>Save entity</button></footer>
    </form>
    <h2 className={styles.h2}>Verification freshness</h2>
    <form className={styles.form} onSubmit={e => { e.preventDefault(); void act({ type: "settings.update", verificationFreshnessDays: Number(days) }, "Freshness policy saved."); }}>
      <Field label="A license check stays current for (days)" help={view.settings.verificationFreshnessDays ? `Current policy: ${view.settings.verificationFreshnessDays} days.` : "Not set. Until you adopt a policy, every license check shows as needing review."}>
        {(id, d) => <input id={id} aria-describedby={d} inputMode="numeric" value={days} onChange={e => setDays(e.target.value)} />}</Field>
      <footer className={styles.actions}><button type="submit" className={styles.primary} disabled={busy}>Save policy</button></footer>
    </form>
    <h2 className={styles.h2}>Staff roles</h2>
    <div className={styles.list}>{view.roleGrants.filter(g => !g.validTo || g.validTo > new Date().toISOString()).map(g => <div key={g.id} className={styles.row}><span><b>{view.producers.find(p => p.userId === g.userId)?.legalName ?? g.userId}</b><span className={styles.muted}>{words(g.role)}{g.validTo ? ` until ${new Date(g.validTo).toLocaleDateString()}` : ""} · {g.reason}</span></span>
      <button type="button" disabled={busy} onClick={() => void act({ type: "role.revoke", grantId: g.id, reason: "Revoked by owner" }, "Role revoked.")}>Revoke</button></div>)}</div>
    <form className={styles.form} onSubmit={e => { e.preventDefault(); void act({ type: "role.grant", ...grant }, "Role granted.").then(r => r.ok && setGrant({ userId: "", role: "licensing_specialist", reason: "" })); }}>
      <div className={styles.grid}>
        <Field label="Team member" help="People appear here after they open Contracting once.">{(id, d) => <select id={id} aria-describedby={d} value={grant.userId} onChange={e => setGrant({ ...grant, userId: e.target.value })}><option value="">Choose…</option>{view.producers.filter(p => !p.synthetic).map(p => <option key={p.userId} value={p.userId}>{p.legalName}</option>)}</select>}</Field>
        <Field label="Role">{id => <select id={id} value={grant.role} onChange={e => setGrant({ ...grant, role: e.target.value })}>{["licensing_specialist", "compliance_officer", "contract_admin", "finance_preparer", "finance_approver", "subagency_admin", "auditor"].map(r => <option key={r} value={r}>{words(r)}{r === "auditor" ? " (30 days)" : ""}</option>)}</select>}</Field>
        <Field label="Reason">{id => <input id={id} value={grant.reason} onChange={e => setGrant({ ...grant, reason: e.target.value })} />}</Field>
      </div>
      <footer className={styles.actions}><button type="submit" className={styles.primary} disabled={busy}>Grant role</button></footer>
    </form>
    <h2 className={styles.h2}>Agreement templates</h2>
    <p className={styles.small}>Imported from the two contracting binders as separate families. Approve an exact version only after counsel has reviewed it.</p>
    <Field label="Counsel review reference (used when you approve a template)">{id => <input id={id} value={counsel} onChange={e => setCounsel(e.target.value)} />}</Field>
    {grouped.map(([family, list]) => <details key={family} className={styles.row}><summary><span><b>{family === "LH" ? "Life, health, Medicare & annuity" : "Property & casualty"}</b><span className={styles.muted}>{list.filter(t => t.status === "approved").length} of {list.length} approved · version {list[0]?.version}</span></span></summary>
      <ul className={styles.templates}>{list.map(t => <li key={t.id}><span>{t.code} {t.title}{t.optional ? " (optional election)" : ""}</span><span className={styles.status}>{words(t.status)}</span>
        {t.status !== "approved" && <button type="button" aria-label={`Approve ${t.code}`} disabled={busy || !counsel} onClick={() => void act({ type: "template.approve", templateId: t.id, counselReference: counsel }, `${t.code} approved.`)}>Approve</button>}</li>)}</ul></details>)}
    <h2 className={styles.h2}>Demonstration data</h2>
    <p className={styles.small}>Loads four fictional producers and two fictional carriers to walk through blocked, pending and partial-approval states. Only available while no real producer records exist.</p>
    <button type="button" disabled={busy || hasRealData || view.producers.some(p => p.synthetic)} onClick={() => void act({ type: "demo.load" }, "Fictional demonstration records loaded.")}>Load fictional demo</button>
  </>;
}

function Decisions({ view, act, busy }: Props) {
  const [edit, setEdit] = useState<Record<string, { status: string; decision: string; evidence: string }>>({});
  return <>
    <p className={styles.small}>From the operating toolkit. Affected features stay restricted until the matching decision is recorded with evidence.</p>
    <div className={styles.list}>{view.decisions.map(d => {
      const f = edit[d.id] ?? { status: d.status, decision: d.decision ?? "", evidence: d.evidence ?? "" };
      return <details key={d.id} className={styles.row}><summary><span><b>{d.id} · {d.title}</b><span className={styles.muted}>{d.affects} · {d.accountable}</span></span><span className={styles.status}>{words(d.status)}</span></summary>
        <form className={styles.subform} onSubmit={e => { e.preventDefault(); void act({ type: "decision.record", decisionId: d.id, expectedVersion: d.version, ...f }, `${d.id} saved.`); }}>
          <div className={styles.grid}>
            <Field label="Status">{id => <select id={id} value={f.status} onChange={e => setEdit({ ...edit, [d.id]: { ...f, status: e.target.value } })}>{["not_started", "in_review", "decided", "blocked"].map(s => <option key={s} value={s}>{words(s)}</option>)}</select>}</Field>
            <Field label="Decision">{id => <textarea id={id} rows={2} value={f.decision} onChange={e => setEdit({ ...edit, [d.id]: { ...f, decision: e.target.value } })} />}</Field>
            <Field label="Evidence">{id => <input id={id} value={f.evidence} onChange={e => setEdit({ ...edit, [d.id]: { ...f, evidence: e.target.value } })} />}</Field>
          </div>
          <footer className={styles.actions}><button type="submit" className={styles.primary} disabled={busy}>Save</button></footer>
        </form></details>;
    })}</div>
  </>;
}

function AuditLog({ view }: { view: View }) {
  if (!view.audit.length) return <Empty title="No contracting activity yet." />;
  return <div className={styles.tableWrap}><table className={styles.table}>
    <caption className="sr-only">Contracting audit log, newest first</caption>
    <thead><tr><th scope="col">#</th><th scope="col">When</th><th scope="col">Who</th><th scope="col">What</th></tr></thead>
    <tbody>{view.audit.map(e => <tr key={e.seq}><td>{e.seq}</td><td><time dateTime={e.at}>{new Date(e.at).toLocaleString()}</time></td><td>{view.producers.find(p => p.userId === e.actorId)?.legalName ?? words(e.role)}</td><td>{e.summary}{e.reason ? <span className={styles.muted}> · {e.reason}</span> : null}</td></tr>)}</tbody>
  </table></div>;
}
