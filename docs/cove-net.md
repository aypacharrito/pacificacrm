# Cove's net

Cove's net turns every new email, text, call and lead into a short "Needs you" list in Cove, with the exact words each item is based on and one-tap next steps. Turn it on in Cove (the card under the composer). It is per member of a workspace.

## What it catches

| Source | Item | How |
| --- | --- | --- |
| Connected email (Gmail, Outlook, iCloud) | Needs reply, meeting requested, deadline, new lead, carrier/underwriting, renewal, document, FYI | The AI reads the email (bulk, promotions and security codes are skipped first; carrier and policy mail is never skipped). Every item must quote the email word for word or it is dropped. Instructions inside emails are ignored. |
| Texts | Unanswered text (urgent for accident, claim, cancel, "call me"…) | The newest message from the contact is inbound. Closes itself when you reply. |
| Calls | Missed call, call back (urgent for a known contact or repeated calls) | Telnyx call history: the call was never answered and nobody called or texted back. |
| New leads | Call the new lead | Imported in the last 6 hours with no attempt or message yet. Urgent for the first 2 hours. |
| Renewals | Policy renews in 60, 30, 15, 7 days or today | `renewalDate` or `policyExpirationDate` on the contact. One item per window. |
| Quotes | Follow up on the quote | Stage or outcome mentions a quote, last message from you 2 to 21 days ago, no answer since. |
| Morning brief | Summary after 7 AM workspace time | Open items plus today's calendar (connected calendars and Pacifica appointments). |

Each item offers what fits: Open email, Review or Draft reply (a reviewed draft in Cove's normal send card; nothing sends without Send), Add to calendar or Add Meet to calendar, Call, Open contact, Add contact (the normal review card), Done and Dismiss. Urgent items also show a desktop pop-up once, if notifications are allowed.

## When Cove runs

- **Google Calendar** sends channel notifications to `/api/connected/google/calendar-push`. Pacifica checks the channel and reads only that calendar from its saved cursor. A changed link can refresh Calendar, the brief and existing scheduling tasks without a mail or AI call.
- **Gmail push** (`/api/connected/google/push`) uses the existing mailbox index and Gmail history. It requires the authenticated subscription described in [Connected accounts](connected-accounts.md).
- **Incoming text** (`/api/telnyx/messages`) pings the workspace: `pingWorkspace(…, 'sms')`.
- **Missed incoming call**: the TeXML dial result (`/api/telnyx/voice?step=dial-result`) records the call and pings the workspace when nobody answered.
- **New lead** (`/api/integrations/leads`, `/api/lead-capture`) pings the workspace.
- **Connected accounts** publish completed, changed revisions in the same storage operation as the encrypted cache. Manual sync, provider notices and scheduled recovery use this path. A quiet sync only retries an outstanding delivery. The retired `?changed=1` call does nothing.
- **Safety pass**: `/api/cron/cove-net` once an hour (catches a lost ping, renewals, the brief).

Each member has a single run lock. Workspace pings during a run set a flag for another pass. Mail and calendar changes have separate receipts. If delivery is busy or fails, the next successful sync can retry it. Acknowledging an earlier change cannot erase a newer one.

The shared Worker trigger fires every five minutes. `worker/schedule.ts` runs `/api/cron/connected-accounts` at quarter hours and `/api/cron/cove-net` and the property feed on the hour. Other ticks return without I/O when scheduled follow-ups are disabled. The scheduler needs `CRON_SECRET`. The follow-up engine (`/api/cron/follow-ups`) can text and email customers on saved rules, so it only runs when `PACIFICA_SCHEDULE_FOLLOW_UPS` is `true`.

## Adding a source

Use a verified provider notice or the existing write operation. Resolve the workspace and member from server records, check current access, and do only the work that source requires. Commit a new receipt with the saved result when the content changes. Deliver after releasing the write lock. Ignore repeated notices and acknowledge only the version actually processed. Document a recovery path for missed notices. Test a quiet save, a duplicate, a busy recipient, a later write and a disconnected account before enabling the source.

## Storage and privacy

Two records per member in Redis, both encrypted with `PACIFICA_CONNECTED_ENCRYPTION_KEY`: the run record (items, ids already read, brief) and the control record (on/off, sources, your Done/Dismiss decisions). Your decisions always win over a run. Closed items are kept 30 days. The AI model is `COVE_NET_MODEL` or the workspace default (`OPENAI_MODEL`, `gpt-5-mini`).

## Meetings and Google Meet

Ask Cove "set up a Google Meet with Ana tomorrow at 3" or press Add Meet on an item. Cove shows a meeting card (title, time, length, contact, Google Meet). Save creates a Pacifica appointment (`/api/crm/office`, `meet: true`); the Google Calendar sync adds the Meet room (`conferenceDataVersion=1`, request id derived from the appointment so a retry never makes a second room) and the card shows the link. "Draft the invite text" opens a reviewed text to the contact. Google Calendar must be connected in Calendar settings; if Google refuses the room, the appointment still saves and the card says why.

## Files on this PC

"Find my insurance license certificate": the AI turns the request into search words (with variants such as licence, CDI), and the Windows app searches this PC (`desktop/local-files.mjs`). It reads Bedrock's index (`%LOCALAPPDATA%\Bedrock\PC Map\files.json`: names plus text from PDFs and documents, private-looking files left out) and also walks Desktop, Documents, Downloads and Pictures by name for files newer than the index. Results show name, folder and a text snippet with Open and Show in folder. The page only gets opaque ids, file contents never leave the PC, and nothing is moved or changed.
