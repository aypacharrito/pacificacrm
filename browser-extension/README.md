# Pacifica for Chrome

Lets Cove (Pacifica's assistant) read your Chrome tabs and work in them, like Claude in Chrome.

## Install (until it's on the Chrome Web Store)
1. In Pacifica: Cove → Stars → **Get the extension** (or download `/downloads/pacifica-for-chrome.zip`) and unzip it.
2. Open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and pick the `pacifica-for-chrome` folder.
3. Reload Pacifica in Chrome. Cove → Stars shows **Pacifica for Chrome · Connected**.
4. Pin the Pacifica button: it opens the side panel (pause switch, Stop, activity).

## How it works
- Pacifica's page talks to the extension through `bridge.js`, which only runs on pacificacrm.com and localhost.
- Cove asks the server for the next step (`/api/ai/browser`), the extension runs it in your tab, and the result goes back.
- Reading tabs is free. The first click or typing on each site waits for your OK in Pacifica; anything that submits,
  pays, signs, binds, books or sends needs your OK every time. Password, SSN, card and bank fields are refused.
- Scheduled automations only read pages (nobody is there to approve).
- Pause or Stop in the side panel, or Stop on the pill at the bottom of a tab, ends everything at once.

## Files
`manifest.json` (MV3) · `background.js` (tools, approvals, activity) · `lib/tools.js` (tool list and safety rules,
shared with Pacifica's tests) · `lib/page.js` (what runs inside a tab) · `bridge.js` · `sidepanel.*`.

After changing anything here run `node scripts/pack-browser-extension.mjs` to rebuild the download.
