# Your apps helper (`pacifica-apps.exe`) — phase 0

The engine behind the **Your apps** Star: one Windows program that Cove, Claude and ChatGPT use to operate the
programs installed on David's PC. Build prompt and research: project file `apps-star/Apps_Star_Build_Prompt.md`.
This is the **phase 0 spike**: it proves reading and acting through Windows UI Automation and measures which apps it
covers. It is not wired into Pacifica yet, and it lives outside `desktop/` on purpose: pushing `desktop/**` to
`fix/host-neutral` cuts a new installer.

## What it does now

An MCP server over stdio (protocol 2025-11-25, also 2025-06-18 / 2025-03-26) with nine tools:

| Tool | What it does |
|---|---|
| `list_apps` | Start-menu programs + Windows' own apps (Notepad, Calculator, Paint, File Explorer, Settings) |
| `list_windows` | Open windows: app, title, process, focused, bounds, `elevated`, `can_act` |
| `snapshot` | The window's accessibility tree, pruned for a model, actionable controls numbered `[n]`, inside `<app_content>` |
| `find` | Same, filtered to controls whose name, id or value contains the text |
| `read_text` | Full text of a numbered element (TextPattern → Value → Name) |
| `launch_app` | Starts a program from `list_apps` and returns its window |
| `focus_window` | Brings a window to the front |
| `click` | Presses a control: Invoke / Toggle / Select / ExpandCollapse first, a real click only as fallback |
| `set_value` | Replaces a field's text: ValuePattern first, focus + keystrokes as fallback |

Rules enforced in the helper (not in a prompt):

- **Reads** work in every app except the blocked ones; **actions** only in the apps passed with `--act`
  (default Notepad and Calculator) until phase 2 adds per-app levels and approval cards.
- Anything that saves, sends, submits, pays, signs, deletes, prints… (`Safety.IsCommitText`, English + Spanish) is
  refused with `needs_approval`. A menu that only opens (File, Format) is fine.
- Password fields (UIA `IsPassword`) and fields named or labelled SSN / card / bank / PIN / code are masked in
  snapshots and refused by `set_value` and `read_text`.
- Blocked, never listed: Pacifica and this helper, password managers, Windows Security / credential prompts,
  regedit / mmc, terminals. Windows of apps run as administrator are listed as `elevated` and can't be read
  (Windows' UIPI; see phase 6 in the prompt).
- Element numbers belong to the latest snapshot of that window; after any change, or if the element is gone, the
  tool answers `stale_element` instead of pressing the wrong thing.
- Every change needs an `operation` id; a retry with the same id replays the first result.
- Activity log: `%LOCALAPPDATA%\Pacifica\apps-helper\activity.jsonl` (tool, app, element, result, time). Never typed
  text, values or window contents.

## Run

```powershell
pacifica-apps.exe                 # MCP server on stdin/stdout
pacifica-apps.exe demo            # Notepad demo through the MCP server (opens a new empty temp file)
pacifica-apps.exe spike --launch  # measure UIA coverage of every open window → apps-spike-results.md
claude mcp add pacifica-apps -- "C:\path\pacifica-apps.exe" --client claude
```

## Build and test

```bash
dotnet test apps-helper/tests/Core.Tests                       # any OS
dotnet publish apps-helper/src/App -c Release -o out           # pacifica-apps.exe, self-contained win-x64
```

Layout: `src/Core` (cross-platform: MCP server, tools, snapshot model, safety rules), `src/App` (Windows: FlaUI UIA3,
Win32, entry point, demo, spike), `tests/Core.Tests` (fake desktop).
