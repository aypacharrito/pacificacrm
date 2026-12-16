# Pacifica attack pass and hardening (December 16, 2026)

Follow-up to `2026-12-security-audit.md` (PR 94). That audit's 124 checks were not repeated; this pass attacked what was
added since (Vyra/Trading/Arbitrage studios, client balances, legal and tax cases, finance simulator, Instagram
publishing, property feed) and re-tried the riskiest classes against the whole app.

Method: source review as an attacker, plus **read-only probing of the live site** (pacificacrm.com, signed-out
requests only, no writes, no load). Techniques came from public playbooks (OWASP Top 10 / API Top 10, PortSwigger Web
Security Academy topics, Next.js and vinext middleware-bypass advisories, Chrome extension and subdomain-takeover
research). Bedrock's own source library was not readable from this session (it lives in `%LOCALAPPDATA%\Bedrock`), so
it isn't cited here yet.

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

## Still open

- L6 (`@vitejs/plugin-rsc` advisories via vinext), L7 (text/email archive bodies stored as plain JSON), L8 (Telnyx URL
  secret and 5-minute replay window; set `TELNYX_PUBLIC_KEY`), L9 (extension hands-off mode), L10 (bundled `uuid`).
- Recordings saved between 2026-12-18 and this release reaching production would have no owner record: they are
  treated as not owned (not played, and the sweep drops them from the log without deleting them in Telnyx). Deploying
  before then avoids that gap.
- A full script CSP (nonces) would block injected scripts outright; it needs the app's inline bootstraps and Clerk's
  scripts moved to nonces first.
