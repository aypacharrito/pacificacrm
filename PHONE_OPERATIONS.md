# Pacifica phone operations

## New customers get a number automatically

Nobody assigns numbers by hand.

1. When a Stripe checkout for a subscription completes, the webhook buys one local number and saves it to that
   workspace in the same step. It looks near the customer first (the phone and city on their billing details),
   then falls back to `PACIFICA_DEFAULT_AREA_CODES` (default `747,818,213`). It only buys ordinary local numbers
   (≤ $3/month, ≤ $5 upfront) that can call and text.
2. If that didn't happen (an account from before this, a free trial set in Accounts & trials, or Telnyx was busy),
   the owner's Pacifica gets one the first time it sees no number, near the area code of the workspace's
   callback number when there is one. A manual area-code picker shows only if that fails.
3. The first purchase also creates Pacifica's Telnyx calling and texting setup; there is no separate setup step.

## Repair calling

Open Settings → Calling as the platform owner. *Customer numbers* lists every number and its workspace. A number
that belongs to a workspace but drifted in Telnyx ("Forward Only", no messaging profile) is pointed back at
Pacifica when that list loads. Redeploy only when `TELNYX_API_KEY` changed.

## Required platform configuration

- `TELNYX_API_KEY` (secret)
- `PACIFICA_PLATFORM_OWNER_EMAILS` if another platform administrator needs provisioning access
- Upstash Redis through either `KV_REST_API_URL` / `KV_REST_API_TOKEN` or `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`

## Messaging and 10DLC

Voice calling does not require 10DLC. US business texting does. Do not promise working texts until that customer's brand and campaign are approved in Telnyx and the number is on the campaign. Mark it with *Mark texting approved* under Settings → Calling → Customer numbers.

## Telnyx

Telnyx is Pacifica's only phone provider.

- **Cloudflare variables:** `TELNYX_API_KEY` (required, secret). `TELNYX_PUBLIC_KEY` (optional; webhooks are also trusted through a secret in their URL, derived from the API key). Optional overrides: `TELNYX_MESSAGING_PROFILE_ID`, `TELNYX_TEXML_APP_ID`, `TELNYX_OUTBOUND_VOICE_PROFILE_ID`, `TELNYX_WEBHOOK_BASE_URL`.
- **Setup:** the first number purchase creates (or re-points) an outbound voice profile (US/Canada), a TeXML app whose voice URL is `/api/telnyx/voice`, and a messaging profile whose webhook is `/api/telnyx/messages`. The IDs are saved in Redis (`pacifica:v1:telephony:telnyx:setup`).
- **Numbers:** `app/lib/phone-provisioning.ts` orders a number and assigns it in one step (`buyNumberForWorkspace`), and picks one automatically for a workspace without a number (`provisionWorkspaceNumber`), from the Stripe webhook and from `POST /api/phone/numbers {action:"auto"}`.
- **Calling:** each workspace gets its own Telnyx credential connection with caller ID forced to its number (`ani_override_type: always`). `/api/phone/token` returns a 24-hour login; the dialer uses `@telnyx/webrtc` through `app/lib/telnyx-device.ts`. Incoming calls hit the TeXML app, which dials `sip:<credential>@sip.telnyx.com` and reports the result back for call history.
- **Call events:** each credential connection sends Call Control events to `/api/telnyx/calls`. Pacifica tracks live calls (start, answer, hang-up) in Redis for 12 hours, uses hang-up causes for no-answer/busy detection, and finishes AI calls from them.
- **Recording:** `/api/phone/recordings` starts and stops Telnyx recording (`record_start` / `record_stop`, mp3, dual channel, beep) only on a live call of the signed-in workspace, after the consent confirmation. `call.recording.saved` puts the recording on the call log, then the AI call review runs. Recordings play through `/api/phone/recordings?id=<uuid>` and are deleted from Telnyx after 7 days.
- **AI calls:** Ava's browser call goes out on the workspace's Telnyx login with the AI audio as its microphone, tagged in `client_state` so the call events update the run.
- **Texting:** `sendOutboundSms` sends through `POST /v2/messages`; delivery and incoming texts arrive at `/api/telnyx/messages`. The Messages inbox (`/api/phone/messages`) is built from the texts saved on each contact.
- **Not yet on Telnyx:** calling from inside the phone app (it uses the phone's own dialer). Recordings made on Twilio before the switch can no longer be played.

## A number for each teammate

- Adding a teammate (Settings → Team & routing) first checks the plan's seats (Solo 1, Team 5, Agency 10, counting the
  owner). A full plan refuses the add and points to Plans & Billing. Within the plan, the teammate gets their own
  number right away, near the workspace's number.
- Each number is its own line (`lineId(workspace, teammate)` in `phone-assignments.ts`). The teammate's browser phone
  calls out with that number as caller ID, calls to it ring their login (the workspace's until they've signed in
  once), and texts they send by hand go out from it. Automations still send from the workspace number. Calls and
  texts to any line land in the same workspace.
- Pausing or removing a teammate keeps their number as a spare for the workspace; the next teammate gets it instead of
  a new purchase. Nothing is released in Telnyx automatically.
- Each new number still needs to be added to the workspace's 10DLC campaign before it can text cell phones (Customer
  numbers → *Mark texting approved*).
