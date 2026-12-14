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

## Repair calling

1. Open **Owner Settings → Pacifica Phone Number Center**.
2. Check the Telnyx card. If it isn't ready, choose **Set up Telnyx for Pacifica**.
3. Choose **Re-check** on the customer's number. If it shows "Forward Only" or no messaging profile, choose **Connect**.
4. Redeploy only when `TELNYX_API_KEY` changed. Number assignments do not need a redeploy.

## Required platform configuration

- `TELNYX_API_KEY` (secret)
- `PACIFICA_PLATFORM_OWNER_EMAILS` if another platform administrator needs provisioning access
- Upstash Redis through either `KV_REST_API_URL` / `KV_REST_API_TOKEN` or `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`

## Messaging and 10DLC

Voice calling does not require 10DLC. US business texting does. Do not promise working texts until that customer's brand and campaign are approved in Telnyx and the number is on the campaign. Mark it with *Texting approved* in Phone Number Center.

## Telnyx

Telnyx is Pacifica's only phone provider.

- **Cloudflare variables:** `TELNYX_API_KEY` (required, secret). `TELNYX_PUBLIC_KEY` (optional; webhooks are also trusted through a secret in their URL, derived from the API key). Optional overrides: `TELNYX_MESSAGING_PROFILE_ID`, `TELNYX_TEXML_APP_ID`, `TELNYX_OUTBOUND_VOICE_PROFILE_ID`, `TELNYX_WEBHOOK_BASE_URL`.
- **One-click setup:** Phone Number Center → *Set up Telnyx for Pacifica* creates (or re-points) an outbound voice profile (US/Canada), a TeXML app whose voice URL is `/api/telnyx/voice`, and a messaging profile whose webhook is `/api/telnyx/messages`. The IDs are saved in Redis (`pacifica:v1:telephony:telnyx:setup`).
- **Existing numbers:** the Telnyx list shows what each number needs ("Forward Only", no messaging profile). *Connect to workspace* points the number's calls at the TeXML app and its texts at the messaging profile, and assigns it.
- **Self-serve numbers:** Settings → Calling → *Get a business number* (workspace owners only, one number per workspace). Search by area code, pick, confirm the monthly price, buy. Pacifica re-checks the price before ordering and refuses numbers over $3/month or $5 upfront.
- **Calling:** each workspace gets its own Telnyx credential connection with caller ID forced to its number (`ani_override_type: always`). `/api/phone/token` returns a 24-hour login; the dialer uses `@telnyx/webrtc` through `app/lib/telnyx-device.ts`. Incoming calls hit the TeXML app, which dials `sip:<credential>@sip.telnyx.com` and reports the result back for call history.
- **Call events:** each credential connection sends Call Control events to `/api/telnyx/calls`. Pacifica tracks live calls (start, answer, hang-up) in Redis for 12 hours, uses hang-up causes for no-answer/busy detection, and finishes AI calls from them.
- **Recording:** `/api/phone/recordings` starts and stops Telnyx recording (`record_start` / `record_stop`, mp3, dual channel, beep) only on a live call of the signed-in workspace, after the consent confirmation. `call.recording.saved` puts the recording on the call log, then the AI call review runs. Recordings play through `/api/phone/recordings?id=<uuid>` and are deleted from Telnyx after 7 days.
- **AI calls:** Ava's browser call goes out on the workspace's Telnyx login with the AI audio as its microphone, tagged in `client_state` so the call events update the run.
- **Texting:** `sendOutboundSms` sends through `POST /v2/messages`; delivery and incoming texts arrive at `/api/telnyx/messages`. The Messages inbox (`/api/phone/messages`) is built from the texts saved on each contact.
- **Not yet on Telnyx:** calling from inside the phone app (it uses the phone's own dialer). Recordings made on Twilio before the switch can no longer be played.
