# Your apps helper (`pacifica-apps.exe`)

The engine behind the **Your apps** Star: one Windows program that lets Cove (and David's own Claude) operate the
programs installed on his PC. Build prompt and research: project file `apps-star/Apps_Star_Build_Prompt.md`.

Pacifica's Windows app ships it (`desktop/package.json` extraResources, built by the desktop release workflow) and runs
it through `desktop/app-control.mjs`. The page side is `app/lib/app-control.ts`; the model step is `/api/ai/browser` with
`surface: "apps"`. Pushing `src/**` to `fix/host-neutral` cuts a new installer.

## One app, one job

An MCP server over stdio (protocol 2025-11-25, also 2025-06-18 / 2025-03-26). A job is `use_app` → work → `finish_job`:

| Tool | What it does |
|---|---|
| `list_apps`, `list_windows` | What can be started; what's open |
| `use_app` | Takes one app (an open window, or starts it) and shows its window. Every other app is off limits until `finish_job` |
| `snapshot`, `find`, `read_text` | The window as text with numbered controls; only the matching ones; one element's full text |
| `click`, `set_value`, `press_key` | Act on a number (control patterns first, real input only as fallback) and answer with what changed |
| `finish_job` | Lets go of the app |

**Low usage.** No screenshots. An element keeps its number for the whole job (Windows' runtime id), so a change answers
with only the new, changed and gone lines instead of the whole window; dialogs and menus that open are named. The page
also stops resending old readings of a window (`lightItems`). A job may make 40 changes.

**Rules enforced here** (not in a prompt):

- `--host` (Pacifica): David allows the app when the job starts, and each control that saves, sends, submits, pays,
  signs, deletes, prints, allows… (`Safety.IsCommitText`, English + Spanish), the Enter key, program files and opening
  items in File Explorer. The helper answers `needsApproval` with an id; Pacifica's main process asks in a Windows
  dialog and repeats the call with `_meta["pacifica/approval"]`. An id fits that one step, once. If the menu closed
  while he answered, his yes holds one minute for the same control.
- Without `--host` nobody can be asked: actions only in the apps on `--act`, and commits are refused.
- Password fields and fields named or labelled SSN / card / bank / PIN / code are masked and refused.
- Blocked, never listed: Pacifica, this helper, password managers, Windows Security / credential prompts, regedit / mmc,
  terminals. `--act pacifica` unblocks Pacifica's window for David's own Claude; it has no effect with `--host`, so Cove
  can never press its own approvals. Apps run as administrator can't be read (Windows' UIPI).
- A control that's gone, or whose label changed since it was read, is `stale_element`, never a wrong press.
- Every change needs an `operation` id; a retry with the same id replays the first result.
- Activity log: `%LOCALAPPDATA%\Pacifica\apps-helper\activity.jsonl` (tool, app, element, result, time). Never typed
  text, values or window contents.

Not built: apps that show no controls to Windows (would need pictures), per-app permission settings, the on-screen
overlay.

## Cove Pilot: a separate copy in the background

`pilot` starts a new copy of one app on its own Windows desktop and serves the same kind of MCP tools for that one
window. It doesn't take the front, the pointer or the keyboard. It is separate from `serve`, and Pacifica doesn't use it yet.

```powershell
pacifica-apps.exe pilot --exe "C:\Path\App.exe" --check   # validate the approval, launch nothing
pacifica-apps.exe pilot --exe "C:\Path\App.exe"           # read only
pacifica-apps.exe pilot --exe "C:\Path\App.exe" --act     # use the approved controls
```

It refuses if that app is already running. Closing stdin ends the session and the copy. Each app needs a local approval at
`%LOCALAPPDATA%\Cove\Pilot\profiles\ID.json`, where ID is the uppercase SHA-256 of the full .exe path in uppercase:

```json
{"Image":"C:\\Path\\App.exe","Fingerprint":"HEX","Disposable":true,
 "Controls":[{"Tool":"click","Role":"button","Name":"Preview","AutomationId":"preview"}]}
```

- Only listed buttons, checkboxes, tabs, radio buttons (`click`) and fields (`set_value`) work, by exact name and id.
  Controls that commit something and sensitive fields can't be listed.
- `Fingerprint` covers every `.exe`, `.dll`, `.config`, `.deps.json` and `.runtimeconfig.json` in the app's folder and
  subfolders: one `RELATIVE/PATH|SHA256` line per file in uppercase, sorted by character code, joined with a line feed,
  then SHA-256. `tests/pilot_smoke.py` has a working example. It's checked right before launch. A changed, added or
  removed file needs a new approval, and so does an old approval that covered only the .exe.
- A lost window, a changed desktop or a change the app didn't confirm ends the session.

Limits: the copy is a separate process and desktop, **not a sandbox**. It uses the normal files, settings, network and
Windows account, so approve only apps where that's safe. Code outside the app's folder (a shared .NET runtime) and in
other file types isn't fingerprinted, and files aren't checked again after launch. The app must run as one process with
one main window. Dialogs it opens can't be used. Each button press advances Windows' last-input time although the helper
sends no input, which can delay sleep or auto-lock. The cause inside Windows isn't established.

## Run

```powershell
pacifica-apps.exe                 # MCP server on stdin/stdout
pacifica-apps.exe check           # a whole job in a real Notepad, with approvals (CI runs this on Windows)
pacifica-apps.exe demo            # Notepad demo through the MCP server (opens a new empty temp file)
pacifica-apps.exe spike --launch  # measure UIA coverage of every open window → apps-spike-results.md
claude mcp add pacifica-apps -- "C:\path\pacifica-apps.exe" --client claude --act pacifica,notepad
```

## Build and test

```bash
dotnet test apps-helper/tests/Core.Tests                       # any OS
dotnet publish apps-helper/src/App -c Release -o out           # pacifica-apps.exe, self-contained win-x64
dotnet build apps-helper/tests/PilotFixture -c Release         # Windows: the disposable app for the Pilot test
python apps-helper/tests/pilot_smoke.py out/pacifica-apps.exe  # 0 passed, 1 failed, 2 focus moved elsewhere: rerun
```

Layout: `src/Core` (cross-platform: MCP server, tools, snapshot model, safety rules), `src/App` (Windows: FlaUI UIA3,
Win32, entry point, demo, spike), `tests/Core.Tests` (fake desktop).
