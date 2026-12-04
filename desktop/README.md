# Pacifica Desktop

This is the native desktop shell for the existing Pacifica web CRM. It does not duplicate CRM data or OpenAI/Twilio credentials on the machine.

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
