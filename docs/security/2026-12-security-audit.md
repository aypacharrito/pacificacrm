# Pacifica security audit (December 14, 2026)

Scope: the whole `pacificacrm` repository as deployed (Cloudflare Worker with vinext, Clerk sign-in, Upstash Redis / D1
storage, Stripe billing, Telnyx calling and texting, OpenAI for Cove), the Windows app (`desktop/`), and the Pacifica for
Chrome extension (`browser-extension/`). Method: a source review as an attacker would read it, then a pass over publicly
documented attack techniques (OWASP Top 10, OWASP API Top 10, OWASP LLM Top 10, CVE and GitHub advisories, Electron and
Chrome extension security guidance, and public research write-ups) checked one by one against the code. Nothing live was
attacked.

## Findings, by severity

| # | Severity | Finding | Status |
|---|---|---|---|
| C1 | Critical | **Team takeover.** Any paying owner (or a manager, by editing the roster) could "add a teammate" by typing any Pacifica customer's email, including the platform owner's. That rewrote the victim's account to point at the attacker's workspace: the victim lost sight of their own contacts and anything they typed went to the attacker. | Fixed: an account can only be bound if it isn't on another team, has no workspace data, no plan of its own and isn't an admin. Removing never clears another team's binding. The roster can only change through the team route. |
| C2 | Critical | **Remote code execution in React Server Components** (CVE-2026-126187, `react-server-dom-webpack` 19.2.0–19.2.8). Pacifica's server ran 19.2.6. | Fixed: React, React DOM and `react-server-dom-webpack` 19.2.9. |
| H1 | High | **Customer data stored unencrypted at the storage provider.** Contacts, dates of birth, license, policy and VIN numbers, call logs and settings were plain JSON in Upstash Redis / D1. | Fixed in code: every workspace record is sealed with AES-256-GCM, tied to its workspace, before it is stored. **Needs `WORKSPACE_ENCRYPTION_KEY` set in Cloudflare** (see "What David needs to do"). Records written before the key was set stay readable and are sealed on their next save. |
| H2 | High | **Cove could be steered by a stranger's email or text.** Cove reads emails, texts, notes and pages. A planted "open https://…" could open a look-alike site inside Pacifica, change a carrier portal address (where saved passwords are filled) or add a sidebar site. | Fixed: Cove only opens, saves or adds a web address whose site the owner typed in that message. Known sites by name (Instagram, Reports…) still work. |
| H3 | High | **No limit on AI spending.** Any account could call Cove's AI endpoints without limit on the platform's OpenAI key. | Fixed: 40 AI requests a minute and 2,000 a day per account (changeable with `PACIFICA_AI_PER_MINUTE` / `PACIFICA_AI_PER_DAY`). |
| H4 | High | **Chrome extension trusted any page on `localhost`.** Any local dev server or a malicious program's local page could drive Cove in your real Chrome, with your signed-in sites. Saved passwords were filled into whatever page the tab was on at that moment. | Fixed: only `https://pacificacrm.com` can talk to the extension; a saved password is filled only if the tab is on that exact https site at the moment of filling. Extension 1.0.1 (reinstall the new zip). |
| M1 | Medium | **Billing setup was public.** `/api/stripe/status` showed anyone the Stripe key mode and price checks and called Stripe on every hit. | Fixed: platform owner only. |
| M2 | Medium | **Lead feed and lead-source sync crossed workspaces.** The one lead-feed secret could write into any customer's workspace; any customer could push dispositions to your SmartFinancial account. | Fixed: both only act on the platform owner's workspace; the secret is compared in constant time. |
| M3 | Medium | **No browser security headers.** Pages could be framed (clickjacking), no HSTS, no nosniff. | Fixed: HSTS, `X-Content-Type-Options`, `X-Frame-Options`, a CSP with `frame-ancestors 'self'; object-src 'none'; base-uri 'self'`, Referrer-Policy and Permissions-Policy on every response. |
| M4 | Medium | **Public forms and checkout had no per-visitor limit.** A script could flood a workspace with fake leads (and the texts they trigger), test stolen cards against checkout, or mass-create Stripe sessions. | Fixed: per-visitor hourly caps on lead forms, quote forms, checkout and desktop sign-in. |
| M5 | Medium | **Cross-site requests.** Signed-in writes relied only on the browser's SameSite cookie rule. | Fixed: signed-in writes from another site (or a sibling subdomain) are refused. |
| M6 | Medium | **Outdated packages with public advisories:** `next` 16.2.6 (middleware bypass, SSRF, cache poisoning; mostly affects local `next dev` because vinext replaces the runtime) and `ws` 8.18 (memory disclosure, DoS). | Fixed: `next` 16.5.1, `ws` ≥ 8.23. |
| L1 | Low | `/api/health` told anyone which services (billing, AI, Telnyx) were configured. | Fixed: public answer is only ready / degraded; details need the scheduler secret. |
| L2 | Low | Scheduler secrets compared with `===` (timing side channel). | Fixed: constant-time. |
| L3 | Low | AES-GCM decryption accepted short authentication tags. | Fixed: all decryptions require 16-byte tags. |
| L4 | Low | Desktop sign-in link issues its one-time code as soon as the page opens (a "send me your link" phishing pattern). The code only works with the app's own secret, so the risk is low. | Open: recommend a "Sign in to the app on this PC?" confirm button. |
| L5 | Low | Saved carrier passwords use Windows DPAPI. Malware already running as you can decrypt DPAPI data (the same way infostealers read Chrome passwords). | Residual: keep Windows Defender on; optional future step is asking for Windows Hello before filling. |
| L6 | Low | vinext 0.0.50 pins `@vitejs/plugin-rsc` 0.5.23, which has public denial-of-service advisories. | Open: needs a vinext upgrade (larger project). |
| L7 | Low | Text and email history archive (`conversation-history`) is still stored as plain JSON, because Redis merges it server-side. | Open: follow-up to seal message bodies. |
| L8 | Low | Telnyx webhooks also accept a URL secret in the query string (it can end up in logs), and signed webhooks can be replayed within 5 minutes. | Residual: set `TELNYX_PUBLIC_KEY` so signatures are always used. |
| L9 | Low | Extension "hands-off" mode on a trusted site skips every approval, including pay and submit. A prompt-injected page on a trusted site could act without asking. | By design (your setting); keep hands-off off for sites where money moves. |
| L10 | Low | `@telnyx/webrtc` pulls `uuid` < 11.1.1 (bounds check in a function Pacifica doesn't call). | Residual until Telnyx updates. |

## What David needs to do

1. **Set `WORKSPACE_ENCRYPTION_KEY`** in Cloudflare (Workers → pacificacrm → Settings → Variables and Secrets → add as a
   *Secret*). Value: 64 hex characters, for example from `openssl rand -hex 32` or PowerShell
   `-join ((1..32) | % { '{0:x2}' -f (Get-Random -Max 256) })`. Keep a copy in a password manager: **losing it makes
   encrypted workspaces unreadable.** Don't change it later without a migration.
2. Make sure `TELNYX_PUBLIC_KEY` is set (Telnyx portal → Keys & Credentials → Public Key).
3. Reinstall Pacifica for Chrome from the new build (version 1.0.1).

## Techniques checked (124)

Status key: **Fixed** = found and fixed in this change. **Safe** = checked, already defended. **Residual** = known, accepted
or open (see the table above).

### Access control and multi-tenant isolation (OWASP A01, API1/API3/API5)
1. Cross-workspace object access (IDOR/BOLA) through IDs in requests: Safe (workspace always comes from the server-side sign-in).
2. Workspace ID taken from client body/query on session routes: Safe.
3. Invitation / teammate binding takeover (Packetlabs "cross-tenant identity confusion", recursive org takeover): Fixed (C1).
4. Roster mass assignment through the workspace save: Fixed (C1).
5. Removing a member clears a binding owned by another team: Fixed (C1).
6. Agent role editing owner settings: Safe (agent saves keep the stored profile).
7. Read-only / miner-only scopes reaching write routes: Safe (`account-access-policy`).
8. Platform-owner-only routes (admin, miner, phone numbers): Safe.
9. Billing information exposure: Fixed (M1).
10. Function-level authorization on integrations shared across tenants: Fixed (M2).
11. Missing authentication on any of 93 API routes: Safe (each route audited; public ones are webhooks, forms or capability links).
12. Middleware bypass via static-file-looking paths: Safe (matcher includes every `/api` path).
13. Next.js middleware bypass advisories (GHSA-6gpp-xcg3-4w24 family): Fixed / not reachable under vinext (M6).
14. Paused / expired accounts keeping access: Safe (checked per request, 30 s cache).
15. Team seat reuse without the owner paying: Safe.
16. Admin email list abuse (unverified email): Safe (Clerk verifies emails).
17. Payment entitlement keyed by email (Stripe customer email): Residual-low (Clerk email is verified; paying for someone else only helps them).

### Authentication and sessions (OWASP A07, API2)
18. Hosted fallback to a local "owner" when sign-in is misconfigured: Safe (fails closed on every host).
19. Desktop sign-in code interception (PKCE-style verifier): Safe.
20. Desktop sign-in link phishing: Residual (L4).
21. Code brute force on desktop sign-in: Safe (256-bit codes, single use) + Fixed (rate cap, M4).
22. OAuth state / CSRF on Google, Outlook, Gmail callbacks: Safe (sealed, expiring, bound state).
23. OAuth account binding to another workspace's mailbox: Safe ("already belongs to another workspace").
24. Open redirect on login `next`: Safe (allow-list).
25. Clerk advisories CVE-2026-41248 and CVE-2026-42349: Safe (installed versions are past the fixes).
26. Cross-site request forgery with `text/plain` JSON: Fixed (M5) on top of SameSite cookies.
27. Clickjacking of signed-in pages: Fixed (M3).

### Cryptography and sensitive data (OWASP A02/A04)
28. Customer PII stored in plain text at a third party: Fixed in code (H1).
29. Ciphertext swapped between tenants: Fixed (AAD binds each record to its workspace).
30. AES-GCM short-tag forgery: Fixed (L3).
31. IV reuse: Safe (random 96-bit IV per write).
32. Secrets committed to git (Stripe, OpenAI, Telnyx, AWS, GitHub, private keys): Safe (repository and history scanned).
33. Secrets in client bundles (`NEXT_PUBLIC_*`): Safe (only the Clerk publishable key).
34. Connected mailbox / calendar credentials at rest: Safe (AES-256-GCM).
35. Carrier passwords in the desktop app: Safe (DPAPI) / Residual against local malware (L5).
36. Extension password vault: Safe (AES-GCM, non-extractable key).
37. Passwords sent to the AI: Safe (fill goes from vault to page only).
38. Message attachment links guessable: Safe (256-bit tokens, expiring).
39. Calendar feed URL revocation: Safe (nonce).
40. Quote link tokens forged or edited: Safe (AES-GCM).
41. Weak random for security tokens (`Math.random`): Safe (only for non-secret IDs).
42. Timing attacks on shared secrets: Fixed (L2, M2).
43. Text/email history archive at rest: Residual (L7).

### Injection and XSS (OWASP A03)
44. Stored XSS via lead names, notes, messages: Safe (React escaping; no `innerHTML` with data).
45. `javascript:` URLs in links: Safe (React 19 blocks them; URLs validated).
46. HTML email rendering: Safe (sandboxed iframe, CSP, no scripts).
47. SVG / HTML upload served same-origin: Safe (`Content-Security-Policy: sandbox`, `nosniff`).
48. MIME sniffing: Fixed (M3).
49. Content-Disposition header injection: Safe (quotes and newlines stripped).
50. TeXML / XML injection in call answers: Safe (`xmlEscape`).
51. SQL injection in D1: Safe (bound parameters only).
52. Redis command / Lua injection: Safe (arguments passed separately).
53. `<base>` tag hijacking and plugin content: Fixed (M3 CSP).
54. Prototype pollution through JSON merges: Safe (fields copied through allow-listed cleaners).
55. Path traversal in desktop file search/open: Safe (opaque IDs).

### Server-side request forgery (OWASP A10)
56. Carrier logo fetcher used as an open proxy: Safe (fixed carrier list only).
57. Image optimizer fetching other hosts: Safe (site-relative only).
58. CalDAV / mail server URLs: Safe (https, host rules).
59. Lead-source connector URLs: Safe (server configuration only) + Fixed (M2).
60. Next.js SSRF advisories (rewrites, image optimization, server actions): Fixed (M6).

### Webhooks and integrations
61. Forged Telnyx call/text webhooks: Safe (Ed25519 or derived URL secret).
62. Telnyx webhook replay: Residual (L8).
63. Forged Stripe webhooks: Safe (signature verified).
64. Forged Gmail push notifications: Safe (Google JWT, audience and service account checked).
65. Lead feed into other customers' workspaces: Fixed (M2).
66. Jarvis/Doxa integration token: Safe (constant-time).
67. Scheduler routes callable by anyone: Safe (secret) + Fixed (L2).

### Money: billing, phone and AI spend (OWASP API4, API6)
68. Card testing through public checkout: Fixed (M4) on top of Stripe Radar.
69. Price creation from public requests: Fixed (rate cap).
70. Buying phone numbers without paying: Safe (owner of a paid workspace only, one per seat, confirmation required).
71. International / premium toll fraud on calls: Safe (US/Canada only).
72. SMS pumping to international numbers: Safe (US/Canada only, SMS budget).
73. Fake leads triggering automatic texts: Fixed (M4) + daily caps per form.
74. AI cost abuse (denial of wallet): Fixed (H3).
75. Billing portal for another customer: Safe (signed-in, verified email).
76. Subscription status trusted from the client: Safe (checked with Stripe on the server).

### AI / LLM risks (OWASP LLM Top 10)
77. Indirect prompt injection from emails, texts, notes, documents: Fixed for links and settings (H2); outputs otherwise need the owner's click.
78. Excessive agency: sending messages without approval: Safe (drafts need Send).
79. Excessive agency: changing settings without approval: Safe (Save / Undo) + Fixed (H2 web addresses).
80. Phishing link opened inside the app (trusted frame): Fixed (H2).
81. Carrier portal URL swapped to a look-alike: Fixed (H2).
82. Look-alike hosts (`evil-progressive.com`, `progressive.com.evil.io`): Fixed (exact host match).
83. Data exfiltration through rendered markdown images (EchoLeak pattern): Safe (Cove output isn't rendered as markdown images).
84. System prompt / hidden data disclosure: Safe (instructions say not to; no secrets in prompts).
85. Contact edits from injected text: Safe (only when the owner asked in that message, Apply required).
86. Consent / do-not-call fields changed by the AI: Safe (blocked).
87. Agentic browser hijack (Brave's Comet research): Safe with approvals / Residual in hands-off mode (L9).
88. Agent reading one-time codes from email: Safe (codes and CAPTCHAs go to David).
89. Model output used as code: Safe (structured JSON schema, cleaned).
90. Oversized prompts / images: Safe (size limits).

### Desktop app (Electron security checklist)
91. `nodeIntegration` / `contextIsolation` / `sandbox` on every window and view: Safe.
92. Untrusted web content with a preload: Safe (website panel has none; carrier preload is fixed code).
93. `<webview>` tag: Safe (disabled; CVE-2026-102676 not applicable, Electron 44.3).
94. New windows and navigation away from the app: Safe (handlers deny / open in browser).
95. Permission requests (camera, mic, notifications) from web pages: Safe (denied outside Pacifica).
96. IPC from untrusted frames: Safe (sender frame checked).
97. `shell.openExternal` with arbitrary schemes: Safe (http/https only).
98. Custom protocol (`pacifica://`) argument injection: Safe (only the code is read).
99. Insecure updates: Safe-ish (only this repository's GitHub releases over https via electron-updater); Residual: no Windows code-signing certificate is configured, so a stolen GitHub token could ship an update. Recommend signing the installer and protecting the release branch.
100. Downloads written outside the chosen folder: Safe.
101. Remote content loading `http`: Safe (https only).
102. Local credential theft by malware: Residual (L5).

### Chrome extension (Chrome "stay secure" guidance)
103. Web pages driving the extension: Fixed (H4, https Pacifica only).
104. Message sender validation: Safe.
105. Password filled into the wrong origin after a redirect: Fixed (H4).
106. Password filled over plain http: Fixed (H4).
107. Secrets sent to content scripts / Cove: Safe (masked users only).
108. `innerHTML` with page data: Safe (fixed markup only).
109. Commit actions (pay, submit, bind) without approval: Safe (except hands-off, L9).
110. Extension pages CSP: Fixed (explicit policy).
111. `externally_connectable` / web-accessible resources: Safe (none).

### Platform, headers and dependencies (OWASP A05, A06, A08)
112. Missing HSTS: Fixed (M3).
113. Referrer leakage of tokens: Fixed (Referrer-Policy) + Safe (feed URLs send no-referrer).
114. Browser feature abuse (geolocation, USB, payment): Fixed (Permissions-Policy).
115. Service detail disclosure on health pages: Fixed (L1).
116. Verbose error messages with provider secrets: Safe (Stripe keys redacted).
117. React Server Components RCE (CVE-2026-126187, React2Shell family): Fixed (C2).
118. React Server Components DoS / source exposure (Dec 2025 advisories): Safe on 19.2.9.
119. `@vitejs/plugin-rsc` advisories: Residual (L6).
120. `ws`, `nanoid`, `zod`, `postcss`, `sharp` advisories: Fixed or dev-only.
121. Request-scoped data in Worker globals (cross-request leaks): Safe (caches keyed per user).
122. `passThroughOnException` fail-open: Safe (not used).
123. Storage token exposure (Upstash guidance): Safe (server-only env, never logged).
124. Rate limiting per user for storage-backed endpoints (Upstash guidance): Fixed (H3, M4).

## Sources
- OWASP Top 10 for LLM Applications: https://www.hackerone.com/ai/owasp-top-10-llms-2025
- OWASP API Security Top 10 (2023): https://owasp.org/projects/api-security-project
- Tenant invitation identity confusion: https://www.packetlabs.net/md/posts/risk-of-cross-tenant-identity-confusion.md
- Recursive organization takeover through invitations: https://kareemelsadek.github.io/posts/Recursive-OrgTakeover
- Multi-tenant SaaS pentest findings: https://www.softwaresecured.com/post/most-common-vulnerabilities-in-multi-tenant-saas-penetration-testing
- React Flight typed-array RCE (CVE-2026-126187): https://www.stepsecurity.io/blog/cve-2026-126187-react-flight-rce
- React Server Components advisories: https://react.dev/blog/2025/12/03/critical-security-vulnerability-in-react-server-components
- `@vitejs/plugin-rsc` advisories: https://advisories.ecosyste.ms/ecosystems/npm/@vitejs/plugin-rsc
- Clerk CVE-2026-42349: https://advisories.gitlab.com/npm/@clerk/clerk-js/CVE-2026-42349/
- Clerk CVE-2026-41248: https://security.snyk.io/vuln/SNYK-JS-CLERKNEXTJS-16347747
- Electron security checklist: https://electronjs.org/docs/latest/tutorial/security
- Electron CVE-2026-102676: https://advisories.gitlab.com/npm/electron/CVE-2026-102676/
- Chrome extension security: https://developer.chrome.com/docs/extensions/develop/security-privacy/stay-secure
- Brave, Comet prompt injection: https://brave.com/blog/comet-prompt-injection/
- EchoLeak zero-click prompt injection: https://arxiv.org/html/2509.10540v1
- Cloudflare Workers best practices: https://developers.cloudflare.com/workers/best-practices/workers-best-practices/
- Upstash security guide: https://vibe-eval.com/guides/upstash/
- Telnyx, SMS pumping: https://telnyx.com/resources/sms-pumping-fraud
- Stripe, card testing: https://docs.stripe.com/disputes/prevention/card-testing
- Chrome App-Bound encryption bypass (DPAPI risk): https://www.cyberark.com/resources/threat-research/c4-bomb-blowing-up-chromes-appbound-cookie-encryption
- Next.js security releases: https://vercel.com/changelog/nextjs-august-2026-security-release
