# Cove like Dot: its own sidebar and a follow-ups board

Cove opens as a full-height window docked on the right (double-click its top bar to dock it again after moving it).
There is no chat history and there are no suggestion buttons. Everything David hands Cove becomes a follow-up.

- **Top bar** (was a second sidebar, redesigned 2026-12-17): Follow-ups, Tasks, Email, Meetings, Texts & calls, Activity
  as pills, with Stars, "What Cove watches" (Cove's net setup and sources) and Shortcuts (Scan folder, Start AI calling,
  Pages & connections, quoter, quote requests, outreach rules, Use CRM context) as icons on the right. It scrolls
  sideways in a narrow window or on a phone.
- **Look** (redesigned 2026-12-23, "more visual"): up to 1320 px wide as a page. From the top:
  - *Start here*: the one follow-up that matters most, with its sender's face, why it leads ("Waiting 16 days",
    "Due today"), what it says and the next step. "Not now" moves to the next one. Shown once there are three or more.
  - *The day ring*: what is left against what was finished today.
  - *Kinds* (Calls & leads, Replies, Deadlines, Paperwork, Carriers, Tasks, To check): count and faces; click to show one.
  - *Cards* grouped by how long they have waited (Needs you now, over a week, a few days, just in), with a warm five-bar
    meter. The tick finishes one at once, the other cards glide into place, and Undo stays for 7 seconds.
  - Order and groups come from `app/lib/followup-rank.ts` (pure): urgent, due, kind of step, then days waiting.
  - The same ask from the same sender is one card ("2 emails"); finishing it finishes every email in it (`groupRepeats`).
  - Faces: a company logo for senders in `app/lib/sender-brands.ts` (fetched only from the domains listed there through
    `/api/carriers/logo?icon=1`), else initials in a steady colour. No lines or chips around anything.
  - Cove's brief lives in "What Cove watches"; its count includes things that need nothing, so it is not on this page.
- **Follow-ups list** (same tabs as Today: Today · Later · Done · Removed). Rows come from:
  - tasks David gives Cove ("remind me to…", "add a task…", "todo:", "follow up with Dan Tuesday", "recuérdame…"),
    parsed locally with the day and time (`app/lib/cove-tasks.ts` `taskIntent`, no AI call);
  - every other request: kept with Cove's answer (and draft text). "Needs you" (open) while a draft, contact change,
    settings change, sign-in or meeting waits for his OK; otherwise Done;
  - follow-ups Cove finds in its answer (`followUps` in the `/api/ai/crm` schema, max five, cleaned by
    `cleanFollowUps`; known contacts only, dates only if said);
  - Cove's net items (email, texts, missed calls, leads, renewals, quotes) from `/api/ai/net`;
  - meetings for the next three days from `/api/connected/calendars` (Join link when there is one).
  Clicking a card opens its details and next steps (Draft reply, Add Meet, Call, Open email, Ask Cove to do it,
  Tomorrow, Done, Remove). Nothing sends or books from the board.
- **Activity:** In progress (what Cove is working on now) and Scheduled (reminders ahead).
- **Storage:** `/api/ai/tasks` keeps the list in one encrypted record per member (same secure storage as Cove's net,
  `app/lib/cove-tasks-store.ts`), with a lock so the PC and phone don't overwrite each other. Until that storage is
  set up the list lives on the device, and moves to the server the first time it's available. Finished items are
  kept 30 days; at most 400 items.
- **Prompt:** `assistantInstructions` (Dot-style: act on what he means, fix misheard names, answer first, say what
  did and didn't happen, use the follow-ups tool, never send/sign/pay) is added to Cove's system prompt, and his open
  follow-ups are passed in as data so "what's on my plate?" answers from the list.

Tests: `tests/cove-tasks.test.mjs`, and the Cove UI tests in `tests/review/workspace-ui.test.mjs`,
`connected-communications-ui.test.mjs`, `readiness-ui.test.mjs`, `folder-ai-ui.test.mjs`, `video-v10-ui.test.mjs`.

## Meeting updates

Calendar and Cove check the signed-in member’s saved calendar revision once a minute while visible and when the tab returns. Unchanged ranges return a short acknowledgement. A new link updates the open event in place. When a completed sync changes the saved data, Pacifica immediately signals the affected member. Google Calendar notices can trigger that sync while Pacifica is closed. The Worker checks due accounts every 15 minutes. Multiple calendars, provider backoff or a busy sync can delay a change.

The account sync compares separate calendar and mail revisions after complete sync pages. A calendar-only change uses the existing encrypted cache and refreshes the brief and email scheduling reminders without classifying mail, checking calls, or moving the mail checkpoint. A busy or failed run leaves the change pending. Existing provider token recovery and bounded retention still apply.

A unique matching scheduled event can retire a scheduling request. A link request needs an actual join link. Confirmation requires acceptance or evidence of a later reply to the sender in that same mailbox thread. The Done tab shows the reason. A cancelled booking or removed link can reopen an automatic resolution. Owner decisions, manual tasks, separate follow-ups and future RSVP requests stay under the owner’s control. A dated invitation can expire only after its stated time range has ended. An older scheduling request can also be resolved by a unique, later one-on-one invitation from the same sender in the same mailbox for the same organization, after that time has passed. Neither reason claims that the recipient replied or attended. Cove never sends a reply or invitation or marks attendance in this flow.

Regression coverage lives in `tests/cove-meeting-changes.test.mjs`, `tests/connected-accounts.test.ts` and `tests/review/connected-communications-ui.test.mjs`.
