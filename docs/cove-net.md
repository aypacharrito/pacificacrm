# Cove's net

Cove's net turns every new email, text, call and lead into a short "Needs you" list in Cove, with the exact words each item is based on and one-tap next steps. Turn it on in Cove (the card under the composer). It is per member of a workspace.

## What it catches

| Source | Item | How |
| --- | --- | --- |
| Connected email (Gmail, Outlook, iCloud) | Needs reply, meeting requested, deadline, new lead, carrier/underwriting, renewal, document, FYI | The AI reads the email (bulk, promotions and security codes are skipped first; carrier and policy mail is never skipped). Every item must quote the email word for word or it is dropped. Instructions inside emails are ignored. |
| Texts | Unanswered text (urgent for accident, claim, cancel, "call me"…) | The newest message from the contact is inbound. Closes itself when you reply. |
| Calls | Missed call, call back (urgent for a known contact or repeated calls) | Twilio call history: the ringing leg was never answered and nobody called or texted back. |
| New leads | Call the new lead | Imported in the last 6 hours with no attempt or message yet. Urgent for the first 2 hours. |
| Renewals | Policy renews in 60, 30, 15, 7 days or today | `renewalDate` or `policyExpirationDate` on the contact. One item per window. |
| Quotes | Follow up on the quote | Stage or outcome mentions a quote, last message from you 2 to 21 days ago, no answer since. |
| Morning brief | Summary after 7 AM workspace time | Open items plus today's calendar (connected calendars and Pacifica appointments). |

Each item offers what fits: Open email, Review or Draft reply (a reviewed draft in Cove's normal send card; nothing sends without Send), Add to calendar or Add Meet to calendar, Call, Open contact, Add contact (the normal review card), Done and Dismiss. Urgent items also show a desktop pop-up once, if notifications are allowed.

## When it runs (pings, not scanning)

- **Gmail push** (`/api/connected/google/push`) pings the members who connected that mailbox: `pingMailbox`.
- **Incoming text** (`/api/twilio/inbound`) pings the workspace: `pingWorkspace(…, 'sms')`.
- **Finished incoming call**: the ringing leg's status callback (`/api/twilio/status`, `To=client:…`) pings the workspace 6 seconds later, once Twilio's call history has the final status.
- **New lead** (`/api/integrations/leads`, `/api/lead-capture`) pings the workspace.
- **Mail without push** (Outlook, iCloud, Gmail before Pub/Sub is set up): after each connected-mail sync, `/api/cron/cove-net?changed=1` pings only members whose synced mail changed.
- **Safety pass**: `/api/cron/cove-net` once an hour (catches a lost ping, renewals, the brief).

A ping that arrives during a run sets a flag, and the run checks once more before stopping. One run per member at a time (`withRunLock`).

The Worker's `scheduled()` handler (every 5 minutes) calls `/api/cron/connected-accounts`, then `/api/cron/cove-net?changed=1`, and on the hour `/api/cron/cove-net`. It needs the `CRON_SECRET` secret. The follow-up engine (`/api/cron/follow-ups`) can text and email customers on saved rules, so it only runs when `PACIFICA_SCHEDULE_FOLLOW_UPS` is `true`.

## Storage and privacy

Two records per member in Redis, both encrypted with `PACIFICA_CONNECTED_ENCRYPTION_KEY`: the run record (items, ids already read, brief) and the control record (on/off, sources, your Done/Dismiss decisions). Your decisions always win over a run. Closed items are kept 30 days. The AI model is `COVE_NET_MODEL` or the workspace default (`OPENAI_MODEL`, `gpt-5-mini`).

## Meetings and Google Meet

Ask Cove "set up a Google Meet with Ana tomorrow at 3" or press Add Meet on an item. Cove shows a meeting card (title, time, length, contact, Google Meet). Save creates a Pacifica appointment (`/api/crm/office`, `meet: true`); the Google Calendar sync adds the Meet room (`conferenceDataVersion=1`, request id derived from the appointment so a retry never makes a second room) and the card shows the link. "Draft the invite text" opens a reviewed text to the contact. Google Calendar must be connected in Calendar settings; if Google refuses the room, the appointment still saves and the card says why.

## Files on this PC

"Find my insurance license certificate": the AI turns the request into search words (with variants such as licence, CDI), and the Windows app searches this PC (`desktop/local-files.mjs`). It reads Bedrock's index (`%LOCALAPPDATA%\Bedrock\PC Map\files.json`: names plus text from PDFs and documents, private-looking files left out) and also walks Desktop, Documents, Downloads and Pictures by name for files newer than the index. Results show name, folder and a text snippet with Open and Show in folder. The page only gets opaque ids, file contents never leave the PC, and nothing is moved or changed.
