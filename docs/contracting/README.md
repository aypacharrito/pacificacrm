# Contracting module — first increment (M0–M2, core of M4/M5)

Status: **preview, off by default, not deployed.** Built from the December 7, 2026 handoff package
(`CLAUDE_MASTER_PROMPT.md`). Nothing in this module sends anything to a carrier, regulator, producer,
bank or payment provider. All demonstration data is fictional and can never authorize activity.

## 1. Discovery report (M0)

| Item | Finding |
|---|---|
| Repository | `aypacharrito/pacificacrm`, base `main` @ `86e8855`, branch `claude/project-thread-1y43g3`, clean tree |
| Runtime | Node 22, Next 16 App Router served by `vinext` as a Cloudflare Worker (`worker/index.ts`); `vercel.json` still present |
| Identity | Clerk (`app/lib/clerk-access.ts`). Tenant = `access.userId` (workspace owner id); team members carry `pacificaRole` manager/agent in Clerk metadata |
| Data | Primary: Redis REST (Upstash/KV env) holding per-workspace JSON with compare-and-swap Lua (`workspace-storage.ts`). Fallback: Cloudflare D1 binding `DB` with tables created at runtime |
| Feature flags | Platform-wide switches in Redis (`platform-feature-store.ts`), toggled by the platform owner in Settings → Optional tools |
| Tests | `lint` (0 errors / 22 pre-existing warnings), `typecheck`, `test:unit` (404), `test:routes` (22 suites), `test:ui` (146) — **all green at baseline** |
| Not touched | SMS, dialer, cron, outreach, billing, quoting, contacts. No background jobs added |

Reused: Clerk session and workspace tenancy, the Redis store and its CAS pattern, platform feature switches,
the app shell navigation (`CRMClient.tsx`) and the `--ps-*` design tokens.

## 2. What this increment does

- **Contracting** nav item (behind the new `contracting` platform switch, default **off**).
- **Producer side:** start an application (applicant scope only), versioned application with conditional
  and restricted questions, draft/submit/resubmit/withdraw, licenses, E&O, training completions, carrier
  access requests, agreements status, and a **Path to ready** view showing, per carrier/state/product,
  `Allowed / Needs review / Blocked` with plain-English reasons, next action and who owns it.
- **Agency side:** review queue with snapshot diff and mandatory reasons; manual license verification
  (NIPR is refused as "not connected"); NPN identity match; training and E&O verification; carrier
  ready-to-sell acceptance; appointment desk (eligibility review → ready → submitted → carrier review →
  approved/declined/needs information/cancelled) where approval **requires carrier evidence** and can be
  partial by product; owner setup (legal entity, verification freshness policy, staff roles, template
  approvals with counsel reference, fictional demo loader); owner decision register OD-01…OD-14; audit log.
- **Authority engine** (`app/lib/contracting/eligibility.ts`): five independent layers — entity capacity,
  individual license, contract/appointment or reviewed broker route, transaction (training, E&O, holds),
  delegated powers (bind, premium, subproducers…). Missing, stale, unreachable, contradictory, unreviewed
  or synthetic inputs never return `allowed`. Renewal payment eligibility is evaluated separately.
- **Ledger core** (`ledger.ts`, library + tests only, no screens or payouts): integer minor units, exact
  decimal rates with half-even rounding, balanced double entry per currency, idempotent posts, linked
  reversals, additive vs spread overrides with over-allocation refusal, proportional chargebacks,
  idempotent statement import with control totals, unmatched-line queue, and direct-pay lines kept
  informational.
- **Audit:** every change appends a SHA-256 hash-chained entry, written in the same atomic Redis script as
  the state change. Rejected changes write nothing.

## 3. Requirement traceability (this increment)

| Master prompt § / scenario | Implementation | Test |
|---|---|---|
| §5 five layers, allowed/blocked/review_required with reasons | `eligibility.ts` | domain tests "fully evidenced…", A04–A11 |
| §8 applicant scope, application lifecycle, snapshots | `commands.ts` producer/application, `application.ts` | A01, A03 |
| §9 NPN ≠ authority; manual verification; source unavailable | `license.verify`, `npn.match` | A04, A05 |
| §10 38 templates as two families, draft until approved, no default elections | `templates.ts`, `contract.*` | packet test |
| §11 requested ≠ appointed; evidence-backed, partial approval; training vs carrier acceptance | `appointment.*`, `training.*` | A06, A10, A11 |
| §13 hierarchy loops/overlaps, dated history | `hierarchy.ts` | A15, A16 |
| §14 ledger, idempotency, chargebacks, direct pay | `ledger.ts` | A17–A20 |
| §16 deny by default, self-approval refused, restricted fields | `roles.ts`, `view.ts` | self-approval, restricted-disclosure tests |
| A02 tenant isolation, origin checks | `app/api/contracting/route.ts`, `store.ts` | API tests |
| §11 fictional demo can't produce all-clear | `fixtures.ts`, `SYNTHETIC_EVIDENCE` | demo tests |
| Concurrency (two reviewers) | `expectedVersion` + CAS retry | A03 conflict, API retry test |

Not yet built (next increments): secure document upload/quarantine (§17 — evidence fields are text
references today), e-signature provider adapter and webhooks (§10 — only reviewed wet-ink completion
exists), CE/renewal cycles (§9), resource library (§12), hierarchy editor UI and termination/transition
(§13), commission import/reconciliation screens, advances and payouts (§14), notifications (§19),
per-tenant flags and a contracting-only access scope for producers who must not see the CRM (§16).

## 4. Decision register (engineering)

| ID | Question | Current handling |
|---|---|---|
| ENG-01 | Storage: relational D1 tables vs the Redis aggregate | One tenant-scoped aggregate per workspace in Redis (matches production storage; atomic with audit). Move to D1 tables once the production D1 binding is confirmed. |
| ENG-02 | Producers are Clerk team members today and can also open the CRM | Contracting itself is role-scoped; restricting applicants from CRM data needs a new access scope (owner decision). |
| ENG-03 | Verification freshness | No default. Until the owner sets days (Agency setup), checks return "needs review". |
| ENG-04 | Flag is platform-wide, not per tenant | Acceptable for a private preview; per-tenant flag before wider release. |
| OD-01…14 | Owner decisions from the toolkit | Seeded as "not started" in Owner decisions; nothing defaults them. |

## 5. Configuration keys (no values)

`KV_REST_API_URL` / `KV_REST_API_TOKEN` or `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` (existing),
Clerk keys (existing), optional `CONTRACTING_ALLOW_DEMO=false` to refuse fictional data. Redis keys:
`pacifica:v2:contracting:<workspace>` and `pacifica:v2:contracting-audit:<workspace>`.

## 6. How to review

1. Settings → Optional tools → turn **Contracting** on (platform owner only). Contracting appears in the nav.
2. Agency setup → **Load fictional demo** (only works before any real producer exists). You'll see Ava
   (life approved, health not), Ben (needs information), Cam (state lookup unavailable), Dee (training
   expired, Medicare pending at the carrier). Every result stays at most "Needs review".
3. Have a team member open Contracting and start an application; review it from the Review queue.
4. Audit log shows every change, newest first.

Screenshots of the real component against the real route handlers (fictional data, local harness):
project files `contracting-portal/01…12-*.png`.

## 7. Release checklist and rollback

- Before enabling for anyone: counsel approves templates; owner records OD-01, OD-03, OD-05, OD-11, sets
  the freshness policy, and grants staff roles; decide ENG-02.
- Deploy is the normal Cloudflare deploy of `main`; no migrations. The flag defaults off.
- Rollback: turn the Contracting switch off. Data and audit stay in Redis untouched; revert the code if needed.
  Do not delete the contracting keys — they hold the audit trail.

## 8. Artifact digest (sha256 prefixes, package dated 2026-12-07)

Read in depth for this increment: `CLAUDE_MASTER_PROMPT.md` (18606832ea8e), `09_Contracting_Portal_Coding_Agent_Prompt.md`
(61a8463a78aa), `01_…Contracting_Package.docx` (8dd950985e2c) and `02_…Contracting_Package.docx` (e562a3a4198b)
for form structure, `10_Operating_Toolkit_and_Forecast.xlsx` (411daf4f952c: Owner Decisions, Authority Register),
`09_Pacifica_Contracting_Portal_Prototype.html` (b90e3dbcc418, structure), `START_HERE.md` (a8f87c65ba40).
Not yet used for code: 03/04/05A–C proposals and presentation, 06 regulatory report (358765903b53),
07 outreach directory and strategy, 08 email templates, 10 launch checklist. No state-specific legal rules
were encoded; rules must be verified against current official sources before any are adopted.

## 9. Checkpoint

Last completed: M1 foundation, M2 intake, core M4 authority, M5 ledger library. Next: document storage with
quarantine (R2/private), signature adapter, CE cycles, commission import UI. No running processes.
