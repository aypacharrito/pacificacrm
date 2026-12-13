# Pacifica phone operations

## Provision a new customer

1. Have the customer create their Pacifica account first.
2. Sign in with the Pacifica platform-owner email.
3. Open **Owner Settings → Pacifica Phone Number Center**.
4. Select the customer's Clerk workspace.
5. Either assign an existing unassigned number or search an area code and choose **Buy & assign**.
6. Confirm that the number shows **VOICE READY**.
7. Have the customer reload Pacifica, choose **Go available**, and place a test call.

The assignment is saved in the shared telephony control plane. Do not add a new Cloudflare environment variable for each customer.

## Repair “An application error has occurred”

1. Open **Owner Settings → Pacifica Phone Number Center**.
2. Check the Twilio provider card.
3. If it shows **APP URL MISMATCH**, choose **Repair Voice setup**.
4. Assign or reassign the customer's number so its incoming Voice webhook is repaired too.
5. Redeploy only when an account-level credential changed. Number assignments do not require a redeploy.

The expected Voice URL is `https://pacificacrm.com/api/twilio/voice` using HTTP `POST`.

## Required platform configuration

- `TWILIO_ACCOUNT_SID`
- `TWILIO_API_KEY_SID`
- `TWILIO_API_KEY_SECRET`
- `TWILIO_AUTH_TOKEN`
- `TWILIO_TWIML_APP_SID`
- `TWILIO_WEBHOOK_BASE_URL=https://pacificacrm.com`
- `PACIFICA_PLATFORM_OWNER_EMAILS` if another platform administrator needs provisioning access
- Upstash Redis through either `KV_REST_API_URL` / `KV_REST_API_TOKEN` or `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`

`TWILIO_PHONE_NUMBER`, `TWILIO_DEFAULT_WORKSPACE_ID`, and `TWILIO_NUMBER_WORKSPACE_MAP` remain legacy fallbacks. New accounts should use Phone Number Center assignments.

## Messaging and A2P

Voice calling does not require A2P 10DLC. US business SMS does. Do not promise working SMS until that customer's Brand, Campaign, Messaging Service, and number association are approved. Moving to another carrier does not remove carrier registration requirements.

## Provider strategy

Pacifica stores phone assignments with a provider field so Twilio and Telnyx run side by side. Each workspace's number decides which provider its calls and texts use.

### Telnyx

- **Cloudflare variables:** `TELNYX_API_KEY` (required, secret). `TELNYX_PUBLIC_KEY` (optional; webhooks are also trusted through a secret in their URL, derived from the API key). Optional overrides: `TELNYX_MESSAGING_PROFILE_ID`, `TELNYX_TEXML_APP_ID`, `TELNYX_OUTBOUND_VOICE_PROFILE_ID`, `TELNYX_WEBHOOK_BASE_URL`.
- **One-click setup:** Phone Number Center → *Set up Telnyx for Pacifica* creates (or re-points) an outbound voice profile (US/Canada), a TeXML app whose voice URL is `/api/telnyx/voice`, and a messaging profile whose webhook is `/api/telnyx/messages`. The IDs are saved in Redis (`pacifica:v1:telephony:telnyx:setup`).
- **Existing numbers:** the Telnyx list shows what each number needs ("Forward Only", no messaging profile). *Connect to workspace* points the number's calls at the TeXML app and its texts at the messaging profile, and assigns it.
- **Self-serve numbers:** Settings → Calling → *Get a business number* (workspace owners only, one number per workspace). Search by area code, pick, confirm the monthly price, buy. The order is placed with the TeXML app and messaging profile already attached. Pacifica re-checks the price before ordering and refuses numbers over $3/month or $5 upfront.
- **Calling:** each workspace gets its own Telnyx credential connection with caller ID forced to its number (`ani_override_type: always`) and one telephony credential. `/api/twilio/token` returns a 24-hour Telnyx login when the workspace's number is a Telnyx number; the dialer then uses `@telnyx/webrtc` through `app/lib/telnyx-device.ts`, which mimics the Twilio Device/Call calls the dialer makes. Incoming calls hit the TeXML app, which dials `sip:<credential>@sip.telnyx.com`.
- **Texting:** `sendOutboundSms` sends through `POST /v2/messages`; delivery and incoming texts arrive at `/api/telnyx/messages`. The Messages inbox for a Telnyx number is built from the texts saved on each contact. Texts to cell phones still need an approved 10DLC campaign; mark it with *Texting approved* in Phone Number Center.
- **Twilio-only for now:** call recording, AI voice calls, and answering-machine detection.

