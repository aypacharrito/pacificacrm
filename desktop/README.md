# Pacifica Desktop

This is the native desktop shell for the existing Pacifica web CRM. It does not duplicate CRM data or OpenAI/Telnyx credentials on the machine.

## Development

```bash
cd desktop
npm install
npm start
```

Set `PACIFICA_APP_URL` only when testing a non-production deployment.

## Build

```bash
npm run dist:win
# or
npm run dist:mac
```

The official download page is `/desktop`. The server route `/api/desktop/download` verifies Pacifica access and resolves the latest GitHub installer. A configured URL for an older release in this repository no longer takes priority over the latest release; custom external installer URLs remain supported. Redirects are not cached.

Production environment variables:

```text
PACIFICA_DESKTOP_WINDOWS_URL=https://YOUR-PRIVATE-RELEASE-LOCATION/Pacifica-Setup.exe
PACIFICA_DESKTOP_MAC_URL=https://YOUR-PRIVATE-RELEASE-LOCATION/Pacifica.dmg
```

The desktop app itself still requires the user's normal Clerk/Pacifica sign-in and subscription access.

### On-device draft proofreading

The Windows app can use a local Qwen3.5 4B or 9B Q4_K_M GGUF through llama-cpp-python. It looks for an existing Bedrock or Doxa/Jarvis runtime and a local model in Bedrock's Models directory, ForgeMind's models directory, or Downloads. To use an existing custom setup, set `PACIFICA_MODEL_PYTHON` to the trusted Python executable and `PACIFICA_MODEL_PATH` to the supported GGUF before starting Pacifica. The filenames are `Qwen3.5-4B-Q4_K_M.gguf` and `Qwen3.5-9B-Q4_K_M.gguf`. Pacifica checks available RAM, prefers 4B, and uses GPU offload when enough VRAM is available. CPU inference is supported.

In a draft, choose **Fix grammar on this PC**, review the suggestion, then apply it or keep the original. A local failure leaves the draft editable. **Fix grammar online** is a separate, user-initiated request. Device proofreading handles up to 1,000 characters, uses only the text being reviewed, and never sends the draft to a model service. The PC must be awake for this feature. Existing CRM sync continues to use the signed-in Pacifica workspace.

The desktop title bar shows the installed version. Native overlay changes require a new EXE; a web deployment cannot replace files already packaged inside an older EXE. Browser picture-in-picture uses compact controls with horizontal/vertical layouts and an optional keypad.

## V43 Ava mode

The existing call overlay now receives Ava state from the main CRM, even on other pages. Join, Pause/Resume and Skip return to the same live queue. Mute is available after human handoff; Stop ends the queue. Ava remembers a separate overlay size. The existing desktop release workflow creates a new installer when these desktop files are pushed to the serving branch, `fix/host-neutral`. Install that release after the web update to get the native Ava buttons.

## Cove, always on

A small glass Cove bubble floats over every app (bottom-right; drag it, it snaps to the nearest side). Click it or press **Alt+Space** (falls back to Ctrl+Alt+Space or Ctrl+Shift+Space if taken) for a compact glass panel. On Windows 11 22H2+ the panel uses the acrylic material, so what's behind it shows through blurred.

- The panel never calls the AI itself. Questions go to the signed-in Pacifica window, which runs them through its own Cove (same workspace, same rules). Replies come back as text; drafts, suggested updates and new contacts wait in Pacifica (**Review in Pacifica**).
- Closing the Pacifica window keeps it running in the tray so Cove stays on. Quit from the tray icon. The tray also has: Cove is always on, Show Cove bubble, Shortcut, Start Pacifica when I sign in (starts hidden with `--background`).
- One copy runs at a time (`requestSingleInstanceLock`); opening Pacifica again brings the window back.
- Files: `cove.mjs` (windows, hotkey, tray, IPC), `cove.html` / `cove.js` / `cove-preload.cjs` (bubble and panel). Tests: `tests/review/desktop-cove.test.mjs`.

## Carrier flows and Map a quote (2026-12-10)

Some carriers move a quote across websites: Farmers' Agency Dashboard opens **Apex**, and starting a quote in Apex opens **Alta**; Bristol West quotes in Alta too. A carrier tab used to stop at the first website outside `carrier-portals.json` and refused new windows.

- **Flows are data** (`carrier-flows.json`, `carrier-flows.mjs`): for each carrier, the websites its quote moves through (with names like Apex and Alta) plus the usual single sign-on providers (Okta, Microsoft, Ping…). The tab follows them, redirects included, and a new window opens in the same tab (single sign-on form posts are carried over); Back returns.
- **A new website asks once**: when a carrier sends the tab somewhere new, the tab stops and shows "Allow for <carrier>". Allowed websites are saved on this PC (`carrier-flows.json` in the app's data folder, host names only), so the next address change needs no new build. The workspace can also send extra websites with a carrier (`portal.sites`).
- Saved sign-ins are still only filled on a carrier's own websites (`carrier-portals.json`), never on a linked website or a sign-on provider.
- **Teach Cove records every page**: a newly loaded page used to start with the recorder off, so a taught quote stopped after its first page. Each page and iframe on the flow now gets "teach on" again; drawn dropdowns (`role=option`) are recorded and filled too. A lesson keeps the order of pages and websites it went through.
- **Map a quote** (`quote-map.mjs`): open a quote that's already done in the portal and press **Map a quote**. Cove walks it on its own (step links and tabs first, then Next/Continue; it goes back along links it used to reach pages it hasn't finished) and records, for every page, frame and website: each box (label, kind, options, section, required, whether it was filled), each button and link, headings and an outline of the page's HTML. It never presses bind, buy, pay, sign, submit, delete, cancel, email or print, and never changes a value. Typed values are never read; text that repeats a value on the page, long numbers and e-mail addresses are blanked, and headings about the client are dropped. The map is stored encrypted with the lessons, makes mapped pages known to **Fill and continue** (unknown boxes go to the existing label-only AI mapping), and tells Teach Cove what it missed. **Save map file** writes it to Downloads as JSON.
- Tests: `tests/carrier-flows.test.mjs`.
- **Documents** (2026-12-10): a document window a portal opens on its own website (Mercury's dec pages, ID cards, printable quotes; often `about:blank` or `blob:` first) opens as a small Pacifica window, signed in like the tab, with Chromium's PDF viewer. It can only go to websites on the carrier's flow. Downloads from carrier tabs are saved to Downloads and opened.
- **Sharp dark mode**: carrier pages are darkened with Chromium's own automatic dark mode (`Emulation.setAutoDarkModeOverride` on the tab's debugger), which keeps ClearType text. The old whole-page CSS invert made text slightly blurry; it is only a fallback now.
- **Map the whole site** (2026-12-12): besides one quote, Cove can map a carrier's whole portal. It opens every top menu, tab, side menu and link (Homepage, Queues, New Quote, Account, Policy, Search…), going back along links it already knows (a top-menu item leads to the same page from anywhere) and pressing Back if a link leaves the carrier's websites. It never presses buttons that act: save, add, new, upload, go/search, payment, delete, cancel, log out, or anything bind/pay/sign/submit/email/print (`SITE_SKIP` + `COMMIT`), and it skips links that open new windows. Limits: 150 pages, 400 presses. Upload boxes (`input[type=file]`, with what they accept) are kept, every page gets a **route** (the menu presses that reach it), and `mapTasks` indexes service pages (uploads, proof of insurance, underwriting/pending items, documents, billing, policy changes, claims, search, quotes) so Cove can later be told "upload this proof for <client>" from a photo.
- **No Cove buttons** (2026-12-13): the carrier toolbar is Back, Reload and the saved sign-in only. The Quoter tells each carrier tab which client's quote is open (`quote(id,'auto',{client})`, debounced); Cove then works by itself (`createQuoteCoach().auto`): it watches like Teach Cove and saves one lesson per quote as the quote moves on (`store.put`, same id), fills the boxes it already knows on each page (empty boxes only; checkboxes only on a page nobody started; never presses Next, bind, pay or submit), and asks OpenAI about new boxes (labels only) only on pages it learned from a quote. Every page the owner opens is mapped quietly about 1.5 s after it settles (`mapper.start(..., 'page', {quiet:true})`, once a minute per page; it only reads). The manual actions (teach, fill, map, map the whole site, export) are still in the desktop API but no longer shown. The toolbar shows one muted line when Cove filled boxes or the portal shows a premium.

## Cove runs a carrier quote from chat (2026-12-18)

David asked Cove for a Mercury quote; it asked the right questions, then said it couldn't operate Mercury. Now:

- **Cove's chat** (`/api/ai/crm`, `app/lib/cove-carrier-quote.ts`): in the Windows app (the page sends `carrierTabs:true` when
  `carrierTabs.quote` exists) Cove collects the details a carrier needs (`REQUIRED_FOR_QUOTE`), then answers with
  `carrierQuote {carrier, fields}`. The server keeps it only for a carrier in the workspace and a worksheet that validates
  with every required detail; otherwise it says what's still needed. A contact named in the request brings its last 12
  texts/emails as `recentMessages`, so "quote Ana from her texts" works.
- **The Quoter**: the answers are saved as a Quoter quote (new fields: date of birth, gender, license number and state,
  ownership, current carrier, current limits, expiration, years insured). Pacifica opens the carrier's tab, and once the page
  has loaded runs `quote(id,'fill',{client, auto:true})`: fill and continue, pressing only `SAFE_ADVANCE` buttons, up to
  `MAX_RUN_PAGES`. The premium the portal shows (or where it stopped, after 4 minutes) goes back to Cove's chat.
- **Pages Cove has never seen** (2026-12-22): a run first asks OpenAI which box wants which field (labels only), fills the
  page again (`settled`), then presses the page's own Next / Continue / Get quote (`nextButton`, same `SAFE_ADVANCE` and
  `COMMIT` rules), or "New quote" once from a portal's home page. Optional boxes nobody could answer stay empty. It
  stops and says why when an empty box is marked required, when the words around the button agree to or certify
  something (`agreesTo`), or when the portal refuses the page (`pressed`). One-page portals that draw the next step in
  place are followed. Dropdowns match other wordings too (`otherWordings`: "CA" / "California", "Financed" / "Loan").
- **Which system quotes whom** (`CARRIER_SYSTEMS`): Alta quotes Farmers and Bristol West together; Mercury uses
  AgentCenter. National General opens directly at https://natgenagency.com/. Alta opens on request only.
  Standalone Bristol West and Hagerty entries are optional. Older startup caches are normalized before any sign-in.
- **Several carriers or limits** (2026-12-22): `carrierQuote.more` holds up to 8 more runs of the same person and car
  (another carrier, other limits). They run one after another; each starts from the carrier's first page (`fill` with
  `fresh:true`) and its premium comes back to the chat with its limits. A carrier that stops keeps its page for the
  owner and its other runs are skipped. A run that stopped is reported after 45 seconds instead of 4 minutes.
- **License number**: filled only from the quote's `licenseNumber`, only into a box whose label is about the license and
  nothing else private (`licenseField` / `licenseBox`); its label may be sent to OpenAI for mapping, never its value, and
  watching still never reads it. Passwords, SSNs, card and bank boxes stay off-limits.
- **Texts**: backup replies now ask for the next missing quoting detail when a customer wants a quote or says the renewal is
  too high, and still never give a price.
- Tests: `tests/cove-carrier-quote.test.mjs`, `tests/cove-quote-lessons.test.mjs` (driver keys, license box only).
