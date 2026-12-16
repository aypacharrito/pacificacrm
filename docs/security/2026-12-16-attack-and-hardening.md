# Pacifica attack pass and hardening (December 16, 2026)

Follow-up to `2026-12-security-audit.md` (PR 94). That audit's 124 checks were not repeated; this pass attacked what was
added since (Vyra/Trading/Arbitrage studios, client balances, legal and tax cases, finance simulator, Instagram
publishing, property feed) and re-tried the riskiest classes against the whole app.

Method: source review as an attacker, plus **read-only probing of the live site** (pacificacrm.com, signed-out
requests only, no writes, no load). Techniques came from public playbooks (OWASP Top 10 / API Top 10, PortSwigger Web
Security Academy topics, Next.js and vinext middleware-bypass advisories, Chrome extension and subdomain-takeover
research). A second pass (below) used Bedrock's collection
`FlintLoad\Projects\david\pacifica-crm\Cybersecurity_Research_Expanded_2026-12-14` (1,256 sources: catalog, report,
100 research directions and per-source notes).

## Live probe results (all passed)

| Probe | Result |
|---|---|
| Exposed files: `/.env`, `/.git/config`, `/.git/HEAD`, `/package.json`, `wrangler.*`, source maps | 404 |
| Signed-out access to `/api/admin/*`, `/api/ai/*`, `/api/crm/*`, `/api/team/*`, `/api/miner/*`, `/api/phone/*` | 404 from sign-in guard |
| Middleware bypass by path tricks: `%61i`, `%2f`, `//`, trailing `/`, upper-case `/API`, `;x`, `%00` | Blocked: vinext decodes and normalizes the path **before** the middleware runs (checked in `vinext/dist/server/middleware-runtime.js`), so the guard sees the same path the router does; `%00` is a 400 |
| `/api/stripe/status`, `/api/desktop/download`, `/api/calendar/feed` signed out | 403 |
| `/api/health` | Only `ready` + release id |
| Response headers | HSTS, nosniff, X-Frame-Options, CSP (frame-ancestors/object-src/base-uri), Referrer-Policy, Permissions-Policy present |

## Findings fixed in this change

| # | Severity | Finding | Fix |
|---|---|---|---|
| N1 | High | **Cross-workspace call recordings (listen and delete).** All workspaces record through the one Telnyx account. Playback only checked that the recording ID appeared on one of *this workspace's* call logs, and call logs are saved back from the browser. A user who learned another customer's recording ID could add it to their own call log and play it, or set an old `startedAt` so the 7-day retention sweep **deleted the other customer's recording** from Telnyx. The "sync" action also looked up recordings for any call ID typed into a log. | New `app/lib/recording-ownership.ts`: Telnyx's own signed `call.recording.saved` event records which workspace owns each recording. Playback, sync and the retention sweep require that record (or proof from Pacifica's server-side call records that the call was on that workspace). A recording someone else owns is never played or deleted; it is just dropped from the forged log. Recordings saved before this release stay playable for their remaining retention days. |
| N2 | Medium | **Chrome extension trusted every `*.pacificacrm.com` subdomain.** Any subdomain (a forgotten preview, or a dangling DNS record someone else claims: "subdomain takeover") could drive Cove in David's real Chrome with all his signed-in sites. | Exact hosts only: `pacificacrm.com`, `www.`, `app.` (bridge, background check and manifest). Extension 1.0.2; the download zip is rebuilt. |
| N3 | Low (was L4) | **Desktop sign-in link minted a code just by being opened**, a "send me your link" phishing pattern. | The page now asks "Sign in to the Pacifica app?" and creates the code only when the signed-in person presses the button (same-site POST to `/api/desktop/handoff`), with a warning to close the tab if someone sent the link. |

## Additional hardening

- `Cross-Origin-Opener-Policy: same-origin-allow-popups`: a carrier site or email link Pacifica opens can't swap the
  Pacifica tab for a look-alike sign-in page through `window.opener` (reverse tabnabbing). Popups Pacifica opens still work.
- `Cross-Origin-Resource-Policy: same-origin` on API answers (except message attachments, the calendar feed and carrier
  logos, which are opened from outside): another site can't pull a signed-in user's JSON into its page as an image or
  script (Spectre-style cross-origin reads).
- CSP `upgrade-insecure-requests` and `X-Permitted-Cross-Domain-Policies: none`.

## Checked this pass and already safe

Instagram OAuth (HMAC-bound state, single-use claim, exact scopes, `redirect: 'error'`), Instagram R2 staging (signed
per-object URLs, SHA-256 verified before Instagram gets a link), client balances and legal/tax cases (owner-only,
workspace header must match, contact identity stamp, sealed records, files served as sandboxed attachments with magic-
byte type checks), finance simulator (role + workspace checks, sealed, size caps), Cove studios (sealed, per-member
keys, AI calls rate-limited by the middleware), property feed (fixed court host, file-name allow-list, `%PDF-` check,
`redirect: 'error'`), admin feature switches (platform owner only + origin check), open redirects on every
`Location` header (fixed paths only), server-side fetches (fixed hosts), `postMessage` between Pacifica and the
extension (source and origin checked both ways), `dangerouslySetInnerHTML` (only the fixed appearance bootstrap),
`npm audit --omit=dev` (only the bundled `uuid` inside `@telnyx/webrtc`, L10, unchanged).

## Second pass: techniques from Bedrock's collection

Every catalog entry in the areas that apply to a hosted web app with an AI assistant and a browser extension (AI & agent,
browser & extension, API & integration, identity & access, application & code security: about 400 entries, plus the
report's seven research priorities) was mapped to a check against Pacifica.

| # | Severity | Bedrock source | Finding | Fix |
|---|---|---|---|---|
| B1 | Medium | X076 hidden pasted instructions, X082/X083 indirect prompt injection, OW061 / OW002 (OWASP prompt-injection and agent cheat sheets), Report priority 1 | **Invisible instructions reached Cove.** Text Cove reads (emails, texts, notes, web pages, scanned documents) could carry instructions in Unicode tag characters, supplementary variation selectors or bidirectional overrides: invisible to David, read by the model ("ASCII smuggling"). | `app/lib/model-input-guard.ts`: every request from Pacifica's AI clients (`aiClient`, document scanning) has those characters removed from all text first. Accents, emoji and other languages are unaffected. |
| B2 | Low | Web Security Academy / OWASP injection references (formula injection class) | **Call-log CSV export didn't neutralize spreadsheet formulas.** Contact names can come from public lead forms; a name like `=HYPERLINK(…)` would run when the export is opened in Excel. The contact export already handled this. | Call-log export uses the same cell function as the contact export. |
| B3 | Low | X022 PDF/JavaScript polyglots in CSP research | Court notice PDFs and call-recording audio were served same-origin without a sandbox policy. | `Content-Security-Policy: sandbox; default-src 'none'` and `nosniff` on both. |

Checked against the collection and already safe: webhook signatures, freshness and duplicate handling (RD245, RD247,
RD248, OW123: Stripe verified and number orders idempotent by session; inbound texts de-duplicated by provider ID; call
events stateful), subdomain takeover (OW107: extension fixed in N2; no wildcard trust remains elsewhere), XS-Leaks
(OW128: COOP and CORP added above), Host-header and cache poisoning (RD137: no code reads `Host`/`X-Forwarded-*`;
private answers are `no-store`), OAuth binding across apps (AC053: sealed, session- and workspace-bound state on Google,
Microsoft, Gmail, Outlook and Instagram), multi-tenant isolation (OW070: workspace always from the server sign-in; the
one gap was N1), Next.js server entry points (OW074: no server actions; each route checks access itself), browser
extension messaging (OW015, PR036-PR038: origin and source checked both ways), password-manager phishing (AC100: the
vault fills only on the exact saved https site), oversized bodies (RD278: public forms capped at 10-12 KB; sign-in is
Clerk's).

## Still open

- L6 (`@vitejs/plugin-rsc` advisories via vinext), L7 (text/email archive bodies stored as plain JSON), L8 (Telnyx URL
  secret and 5-minute replay window; set `TELNYX_PUBLIC_KEY`), L9 (extension hands-off mode), L10 (bundled `uuid`).
- Recordings saved between 2026-12-18 and this release reaching production would have no owner record: they are
  treated as not owned (not played, and the sweep drops them from the log without deleting them in Telnyx). Deploying
  before then avoids that gap.
- A full script CSP (nonces) would block injected scripts outright; it needs the app's inline bootstraps and Clerk's
  scripts moved to nonces first.
