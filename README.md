# Pacifica

Pacifica is a lead-sales command center with a CRM, Twilio auto dialer, quote workspace, lead outcomes, follow-ups, pipeline stages, and live reporting.

## What is already built

- Browser calling over Wi-Fi with the Twilio Voice SDK
- Microphone permission preflight, Twilio error codes, and signaling timeouts
- Microphone, speaker, and ring-device selectors with live tests
- Persistent call logs with outcome/duration filters and CSV export
- Local number-health risk signals and Twilio Trust Hub guidance
- Permanent manual keypad with in-call touch tones
- CSV, TSV, and TXT contact import
- Camera or drag-and-drop document capture that rotates difficult license and policy photos into a reviewable lead draft
- Power-dialing queue that skips closed and do-not-call records
- Contact drawer with stage, outcome, follow-up, notes, and DNC controls
- New Lead, Follow-up, Appointment, and Closed pipeline
- Active-client book of business with renewal and birthday reminders
- CRM search and stage filters
- Live reports based on saved contact data
- Optional insurance quote intake linked to CRM contacts
- Provider-status checks for life and personal-lines quoting APIs
- Side-by-side carrier-offer comparison with lowest-premium highlighting
- Manual carrier-result entry so agents can compare offers before API activation
- Responsive desktop and mobile interface
- Account-scoped cloud storage with a browser cache
- Stripe Checkout subscriptions for Solo, Team, and Agency plans
- Customer Compliance Agreement and sequential-dialing guardrails
- Pacifica AI command center for prioritization, call preparation, follow-up drafting, and human-approved CRM updates
- Public `/landing` sales page with transparent $25, $125, and $315 monthly plans and a dated competitor price comparison

## Run locally

Requirements: Node.js 22.15 or newer within the Node 22 release line.

```bash
npm ci
cp .env.example .env.local
npm run dev:next
```

On Windows, copy `.env.example` to `.env.local` manually instead of using the `cp` command.

## Twilio setup

Create these six environment variables locally and in the hosting dashboard:

```text
TWILIO_ACCOUNT_SID
TWILIO_AUTH_TOKEN
TWILIO_API_KEY_SID
TWILIO_API_KEY_SECRET
TWILIO_TWIML_APP_SID
TWILIO_PHONE_NUMBER
```

In Twilio, create a TwiML App and set its Voice Request URL to:

```text
https://YOUR-DOMAIN.com/api/twilio/voice
```

Use HTTP `POST`. The Twilio phone number must use E.164 format, for example `+14174412831`.

`TWILIO_AUTH_TOKEN` is required to validate Twilio signatures, even if outbound requests use API keys. Public webhooks reject requests when it is missing.

## Put this code in GitHub

### GitHub Desktop — easiest

1. Clone `aypacharrito/Dialer` in GitHub Desktop.
2. Replace the files in that local folder with this project, but do not copy `node_modules`, `.sites-runtime`, `.next`, `dist`, or any `.env.local` file.
3. In GitHub Desktop, write the summary `Update Pacifica CRM`.
4. Click **Commit to main**, then **Push origin**.

### Command line

From the folder that contains this project:

```bash
git remote set-url origin https://github.com/aypacharrito/Dialer.git
git add .
git commit -m "Update Pacifica CRM"
git push -u origin main
```

If the GitHub repository already has different history, clone it first and copy these source files into the cloned folder instead of forcing the push.

## Deploy on Cloudflare

Pacifica runs on Cloudflare Workers (built with Vinext through `npm run build`; the Worker entry is `worker/index.ts`).

1. Deploy the Worker from this repository.
2. `npm run build` produces the Cloudflare-compatible artifact; no other build settings are needed.
3. Add all six Twilio environment variables under the Worker's **Settings → Variables and Secrets**.
4. Deploy.
5. Copy the deployed `/api/twilio/voice` URL into the TwiML App Voice Request URL.
6. Redeploy after changing environment variables.

## Activate Stripe subscriptions

Create three Stripe Products with monthly recurring Prices, then add these production variables to the Cloudflare Worker:

```text
STRIPE_RESTRICTED_KEY
STRIPE_WEBHOOK_SECRET
STRIPE_PRICE_SOLO
STRIPE_PRICE_TEAM
STRIPE_PRICE_AGENCY
NEXT_PUBLIC_APP_URL
```

Use a restricted live key with only the permissions required for Checkout, Customers, and Subscriptions. Set `NEXT_PUBLIC_APP_URL` to the production origin without a trailing slash. Create a Stripe webhook endpoint at:

```text
https://YOUR-DOMAIN.com/api/stripe/webhook
```

Subscribe it to `checkout.session.completed`, `invoice.payment_succeeded`, `invoice.payment_failed`, and `customer.subscription.deleted`. Add the public `/terms` URL to the Stripe business/legal settings, then redeploy. The current webhook verifies and logs lifecycle events; account provisioning and Twilio-number assignment remain manual until a shared user database is connected.

Stripe Tax is not enabled automatically. Configure registrations and tax behavior with a qualified tax adviser before enabling automatic tax collection.

## Activate Pacifica AI

Add these production variables in Cloudflare (Worker → Settings → Variables and Secrets) and redeploy:

```text
OPENAI_API_KEY
OPENAI_MODEL=gpt-5.6-luna
# Optional: choose a separate vision-capable model for document capture
OPENAI_VISION_MODEL=gpt-5.4
```

The key is used only by server-side AI routes and must never be prefixed with `NEXT_PUBLIC_`. Phone numbers and emails are excluded from CRM-assistant requests. CRM notes are excluded unless the agent turns on **Include CRM notes** for that request. AI-proposed record changes always require a human to click **Apply update**. Document capture sends the selected image and, when useful, an automatically rotated view to the configured OpenAI vision model at original detail. It returns a reviewable lead draft and does not save the image as a CRM attachment. Without an API key, local priority analysis remains available, but document capture stays disabled.

## Activate client renewal and birthday reminders

Open **Clients → Reminder settings**, save the owner mobile number, and choose whether to text the owner, documented client opt-ins, or both. Reminders use the Twilio number assigned to that workspace and the existing daily `/api/cron/follow-ups` job. Production SMS still requires Twilio credentials, an SMS-capable assigned number, `TWILIO_A2P_APPROVED=true`, Redis, and `CRON_SECRET`. Pacifica never sends a client reminder without documented SMS opt-in and never resends the same reminder milestone after successful delivery.

### If the dialer stays on “Calling through Twilio”

1. Open **Phone setup** in Pacifica and click **Run device & connection test**.
2. Allow microphone access in the browser address bar.
3. Open `/api/twilio/diagnostics` on your deployed domain. All required checks should be `true`.
4. Confirm the TwiML App Voice Request URL is `https://YOUR-DOMAIN.com/api/twilio/voice` with HTTP `POST`.
5. Confirm the API key, TwiML App, phone number, and Account SID all belong to the same Twilio account or subaccount.
6. On a Twilio trial account, verify the destination number before calling it.
7. Redeploy Production after any environment-variable change. The dialer now shows the actual Twilio code/message instead of hiding it.

## Caller reputation and spam-label remediation

The Reports screen calculates a local behavioral risk signal from short, failed, and timed-out calls. This is not a carrier reputation lookup and cannot guarantee that a number stays unlabelled.

For legitimate consent-based calling, complete Twilio Trust Hub registrations for SHAKEN/STIR, CNAM, Voice Integrity, and optionally Branded Calling. Use Twilio Voice Insights for carrier-confirmed deliverability and blocking data. Keep opt-in records, honor DNC requests, avoid rapid repeat attempts, and never rotate caller IDs to evade spam controls.

## Connect any lead provider automatically

Pacifica accepts real-time lead delivery from agencies, marketplaces, forms, and lead vendors at:

```text
POST https://YOUR-DOMAIN.com/api/integrations/leads?workspace=CLERK_USER_ID&source=PROVIDER_NAME&key=YOUR_SECRET
```

1. Create an **Upstash Redis** database and add its `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` to the Worker's variables.
2. Create a long random value for `LEAD_WEBHOOK_SECRET` in the Worker's production variables and redeploy. The legacy `SMARTFINANCIAL_WEBHOOK_SECRET` remains accepted for existing connections.
3. Open **Owner settings** → **Universal lead delivery** in Pacifica, paste that same secret, and click **Save & test connection**.
4. Copy the account-specific posting URL from **Owner settings → Universal lead delivery**. Ask each lead provider to POST new leads to that URL and give it a distinct `source` name. Send JSON or form data; the receiver recognizes common variants for name, phone, email, product/type, disposition, cost, city, source, and notes.
5. Send one test lead. Pacifica checks the inbox every 20 seconds, skips duplicate phone numbers, and routes incoming leads into the active CRM queue.

Keep the endpoint secret. Each Clerk account has its own workspace, browser cache, inbound-lead queue, and duplicate index. Universal CSV import remains available as a backup and recognizes common lead-export headers.

## Activate the optional insurance quote workspace

Life worksheets collect final expense and term requests, compare approved rates inside Pacifica, and store dated carrier quotes. The quoter never substitutes example premiums. Without a matching row, it reports that no approved rate is available. Home & Auto uses its separate worksheet and carrier portals.

To enable internal Life rate lookup, set the server-only `PACIFICA_LIFE_RATES_JSON` to an array of carrier-approved rows. No rate data ships with the app. Use only schedules the agency is authorized to quote. Every row must include:

- `carrier`, `plan`, `reference` (carrier rate sheet/version), `assumption` (eligibility or coverage conditions), `tier` (the worksheet underwriting class).
- `from` and `through` as inclusive YYYY-MM-DD dates, `state` as the two-letter code, `product` as Final expense or Term life, `sex` as Male or Female, `nicotine` as Yes or No.
- Integer `age`, `ageBasis` as last or nearest. Nearest advances six calendar months before the next birthday. Leap-day birthdays roll to March 1 in non-leap years. Only load rows that use these conventions.
- `term` in years as a string and `returnOfPremium` as Yes or No for term policies. Both are empty strings for final expense. Set `benefit` to Level, Graded or Modified for final expense and an empty string for term.
- Positive integer `face` (dollars) and `monthlyCents` (monthly premium in cents, inclusive of all applicable policy fees).

Load only rates determined by the stated inputs and assumptions. Never import rates that require an unmodeled rating factor. Lookup requires an exact match with effective rows. A budget search returns only covered face amounts that fit that monthly budget. Approved rates remain conditional on eligibility. Recorded illustrations retain their original amounts, frequency, date, and source. A recorded illustration does not become a reusable rate for other applicants.

## Important prototype note

Inbound leads, CRM edits, and call history are stored in each authenticated user's cloud workspace with browser storage as a local fallback. Keep outbound dialing sequential—one agent assigned to one call—unless counsel approves and the system implements every predictive-dialing and abandonment safeguard. Recording, transcription, and AI analysis require jurisdiction-appropriate disclosure and consent.

## Main source files

- `app/CRMClient.tsx` — CRM and dialer interface
- `app/globals.css` — visual system and responsive layout
- `app/api/twilio/token/route.ts` — secure browser Voice token
- `app/api/twilio/voice/route.ts` — outbound TwiML call instructions
- `app/api/twilio/status/route.ts` — configuration health check
- `app/api/integrations/smartfinancial/route.ts` — secure real-time lead receiver

## Development and verification

`npm run dev:next` runs native Next.js. `npm run dev` retains the Sites/Vinext development path. `npm start` serves the built Cloudflare artifact.

Run `npm run verify` before merging (CI runs the same). It runs lint, TypeScript, all automatically discovered unit tests, isolated route tests, UI integration tests, and the Cloudflare (Vinext) build. `npm run build` also checks the packaged hosting manifest, which only exists on the deploy host. `npm test` separately builds and smoke-tests the Sites worker.

The ClearVoice and scanner files under `public/clearvoice` and `public/scanner` are generated from the packages pinned by `package-lock.json`. The dev, build, and unit-test commands copy them automatically. Do not commit generated copies or run a deployment command that skips `prebuild`. Third-party notices remain in `THIRD_PARTY_NOTICES.md`.

Background jobs must use `updateStoredWorkspace` for pure updates or `saveWorkspaceChanges` for changes computed from a previous snapshot. Updaters can run again after a storage conflict: keep network calls, SMS/email sends, and notifications outside them. See [the reliability review](docs/reliability-review.md) for merge behavior and verification limits.
