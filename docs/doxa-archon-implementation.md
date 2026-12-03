# Doxa branding and the owner’s Archon workspace

## Current change

Cove is the default assistant across Pacifica's web and mobile interfaces. Existing member-selected names and integration source identifiers continue to work.

## Private workspace

- The designated owner opens **Cove → Private Archon** or the **Archon** navigation item at `/dashboard/archon`. The server verifies the exact Clerk user, workspace, owner role, full access and pause state on every private request. Configure `PACIFICA_ARCHON_OWNER_USER_ID` and `PACIFICA_ARCHON_WORKSPACE_ID` with the owner's actual IDs. The existing connected-account storage and encryption settings protect recent reports and saved comparisons.
- **Activity → Computer connection** pairs a Windows PC. The current desktop source starts the included Python companion. Older clients and browsers offer a one-time code and the same companion as a download. The code expires in ten minutes. The PC stores its publish-only grant with Windows DPAPI and registers a per-user sign-in item named **Pacifica Cove activity**. The companion reads the Archon activity JSON and the SQLite task queue in read-only mode. It checks for changes every 30 seconds and sends a heartbeat every five minutes. Each feed contains up to 28 records from each source. Source failures and delayed sync are visible. Disconnecting revokes publishing and clears the cloud feed. The companion's `--disconnect` option removes local setup.
- **Research** summarizes an owner-supplied excerpt on a configured Windows model. The user sees the model name and an exact excerpt from the input. **Accounts** uses Pacifica's existing per-member mail and calendar grants.
- **Compare with Dot** captures a dated, read-only starred-mail or calendar result. The question identifies the relevant accounts or calendars, filters and time range. Save Dot's answer with that run, then reopen its private URL for up to 30 days. Account changes between runs can affect results. Dot and Cove each use their own provider authorization.
- If `PACIFICA_ARCHON_WORKSPACE_URL` is configured, **Tools** can display the existing protected Archon modules under their own login. The host must permit framing by Pacifica. Full module migration, device push delivery and production account parity require separate evidence.

## Other Archon work

- In the Archon interface, remove **Websites**, **Pacifica**, and **Mneme**, along with the sites-live home summary and their redundant direct links. Website operations belong in Akroven, quoting belongs in Pacifica CRM, and Mneme has its own app. Keep Stores and Stenos. Maintain existing website resources, CRM records, and vault access. Use the same visible module list in the desktop, phone and CRM surfaces.
- Make Vyra reachable in Archon through Marketing Studio. Use separate authorized gym and meme account connections, account-specific Insights and private content queues. Resolve the current owner-approved handles from private configuration. Reuse existing metrics and render workflows. Keep the current paper arena and bot-policy work in their own implementation phases.

## Voice and personal assistance

- Use the most recent explicit spelling, typed handle, user correction, link, or verified account identity to ground a dictated name. Confirm it in the current authorized source when available. Respect mid-sentence corrections such as “Stores, no, websites.” Preserve the raw transcript and resolved intent in their appropriate scopes. Hold consequential ambiguous actions for a focused user clarification.
- Implement dot-style personal responsibilities for the owner through the Cove workstream. Test a scoped inbox goal, proactive event and schedule triggers, persistent preferences, visible activity, owner steering, pause, reconnection and source revocation. Record the inputs and observable results in a test workspace. [ChatGPT dot behavior](https://help.openai.com/en/articles/20001530-getting-started-with-your-dot)
- Verify the planned Linq iMessage/RCS transport for opt-in private owner texting. Keep regular CRM SMS and voice on their approved provider paths. Use test events and fake transports for development until the owner configures providers. Keep private jobs, sources, messages and memories scoped to the owner.
- Ship cross-repo implementation in reviewable GitHub pull requests. Show test evidence for the branding, role checks, single Archon doorway, retained and retired navigation, cross-channel follow-through, and provider-disabled states. Follow normal release controls.
