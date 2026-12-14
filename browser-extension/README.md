# Pacifica for Chrome

Lets Cove (Pacifica's assistant) read your Chrome tabs and work in them, like Claude in Chrome.

## Install (until it's on the Chrome Web Store)
1. In Pacifica: Cove → Stars → **Get the extension** (or download `/downloads/pacifica-for-chrome.zip`) and unzip it.
2. Open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and pick the `pacifica-for-chrome` folder.
3. Reload Pacifica in Chrome. Cove → Stars shows **Pacifica for Chrome · Connected**.
4. Pin the Pacifica button: it opens the side panel (pause switch, Stop, activity).

## How it works
- Pacifica's page talks to the extension through `bridge.js`, which only runs on https://pacificacrm.com (never on localhost or plain http).
- Cove asks the server for the next step (`/api/ai/browser`), the extension runs it in your tab, and the result goes back.
- Reading tabs is free. On sites you haven't trusted, the first click or typing waits for your OK in Pacifica, and
  anything that submits, pays, signs, binds, books or sends needs your OK every time.
- **Trusted sites** (side panel, or "Always trust" on the approval card): Cove works there without asking. With
  **Hands-off** on (the default, David's choice), that includes submit, bind and pay. Every action is in Activity.
- **Passwords**: saved in the side panel, encrypted with a non-extractable AES-GCM key. Cove calls `sign_in`; the
  extension fills the password straight into the page. It never goes to Pacifica, the server or the AI. CAPTCHAs and
  verification codes are reported back for you to do. Cove can't type into password, SSN, card or bank fields itself.
- Scheduled automations never wait for approvals: they act only on trusted sites (anything that would ask is declined).
- Pause or Stop in the side panel, or Stop on the pill at the bottom of a tab, ends everything at once.

## Files
`manifest.json` (MV3) · `background.js` (tools, approvals, activity) · `lib/tools.js` (tool list and safety rules,
shared with Pacifica's tests) · `lib/page.js` (what runs inside a tab) · `bridge.js` · `sidepanel.*`.

After changing anything here run `node scripts/pack-browser-extension.mjs` to rebuild the download.
