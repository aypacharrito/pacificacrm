# Your apps Star: phase 0 spike results (2026-12-17)

Helper: `apps-helper/` (`pacifica-apps.exe`, C# / .NET 8 / FlaUI UIA3, MCP over stdio). Run on David's PC
(Windows 11 build 26300, 20 CPU threads) through three rounds: 0.1.0, 0.1.1, 0.1.2.

## Gate: Notepad demo through the MCP server — passed (0.1.2)

`pacifica-apps.exe demo` opened a new empty temp file in Notepad, then, only through MCP tool calls:
list_windows → snapshot (68 elements, 27 actionable) → `set_value` on the text area (Value pattern) →
read back: exactly the 126-character, three-line note, checked case-sensitively → opened the File menu →
pressed **Save**: refused with `needs_approval` → closed the menu. The other Notepad tabs with code/backup file names
showed only as `[sensitive name]`.

## Accessibility coverage (UI Automation snapshot per window)

| App | Read | Raw nodes | Actionable | Snapshot tokens | Coverage |
|---|---|---|---|---|---|
| Notepad (Windows 11) | 151–264 ms | 68–73 | 27–29 | ~760–970 | good |
| Calculator | 137–258 ms | 89 | 35 | ~1,090 | good |
| Settings | 165–397 ms | 202–221 | 52–57 | ~2,540–2,860 | good |
| File Explorer | 957–1,382 ms | 399 | 70 | ~2,750 | good (slowest read) |
| Google Chrome | 227–393 ms | 272–557 | 43–137 | ~1,180–4,970 | good |
| Microsoft Edge | 590 ms | 683 | 94 | ~2,830 | good |
| Claude desktop | 119–580 ms | 23–1,322 | 5–289 | ~110–6,030 | good once loaded |
| Codex (ChatGPT desktop) | 119–135 ms | 16–456 | 4–203 | ~100–5,280 | thin while loading, good after |
| A Python (Tk) app | 307–691 ms | 70 | 5 | ~120 | good but sparse |
| Pacifica | — | — | — | — | blocked (by design) |
| Paint | — | — | — | — | not installed on this PC (`ms-paint:` opened "Pick an app") |

`list_windows` takes 6–7 ms. Every app tried exposes enough through UI Automation for a model to act without
screenshots; none was canvas-only, so vision (phase 1) is a fallback, not the main path. Big Electron/Chromium windows
reach ~5–6k tokens at the default budget: filters and `find` matter there.

## What the rounds found and fixed

1. **0.1.0: every action in Windows 11 Notepad failed with `stale_element`.** Element references from the cached
   tree read didn't answer afterwards. 0.1.1 finds the element again (role + name + automation id, nearest to the
   snapshot's position) when the stored reference fails.
2. **0.1.0: privacy gap.** Notepad reopens earlier files as tabs; names like recovery-codes / backup-codes files were
   shown. Now hidden in tabs, lists and window titles, and a window showing such a file has its text masked and
   `read_text` refused.
3. **0.1.1: typing dropped characters and left Shift down** in Notepad (FlaUI's keyboard typing). 0.1.2 types
   Unicode characters in small batches with modifiers released before/after, tries the Value pattern first (Notepad
   accepts it, multi-line too), and `set_value` reads the field back and fails on a mismatch.
4. **Notepad draws its File menu in a popup**, but the popup is reachable: find "Save" across the app's windows
   worked. Phase 1 should search an app's popup windows automatically.
5. **Paint launch**: `mspaint.exe` doesn't exist on this build and `ms-paint:` isn't registered (Paint removed).
   Link-started apps are now listed only when Windows knows the link.

## Notes for phase 1

- Snapshot popups/flyouts of the same process with the main window (menus, dropdowns, dialogs).
- `read_text` should keep line breaks (it collapses whitespace today).
- File Explorer's 1.0–1.4 s read: cap depth or read the focused pane first.
- Screenshot + vision fallback for the rare canvas app; none found yet on David's PC.
