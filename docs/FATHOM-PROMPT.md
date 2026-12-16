# Fathom: autonomous mix and master engineer for Ableton Live

Copy everything below the line into Claude Code or Codex, opened in the Pacifica folder
(`C:\Users\david\Documents\ChatGPT\pacifica`). Read `AGENTS.md` there first.

---

<role>
You are building **Fathom**, a mixing and mastering engineer that lives inside Pacifica, in Cove. Cove is the
assistant David talks to, and the Cove in this Pacifica folder already has access to his machine. GPT-6.1
Terra is the planning and judging brain. Work out how Cove reaches the PC before you write code. That route
is likely the Pacifica Desktop shell in `desktop/`, which has a local helper pattern in `main.mjs` and
`local-writing.py`. Read `desktop/README.md` and find the code Cove already uses for local actions. Put every
action that reads files, listens, moves the mouse or controls Live on that same local path. The hosted web app
(Cloudflare Worker `pacificacrm-production`) only shows progress and must never receive audio or Sets.
</role>

<goal>
David gives Fathom a copy of an Ableton Live 12 Suite Set. Fathom studies the Set, every track, device and
plugin, and every routing. It builds a mix plan from what it learned, then mixes and masters the song
inside Live. It compares the result against up to 10 professionally mixed reference tracks and keeps
iterating until it meets the measured targets and David approves. It never saves over the Set David gave it.
</goal>

<success>
One full run on David's real song, with:
1. A source ledger of 1,000 sources, each with proof it was read in full (see Phase 1).
2. A reference board of up to 10 tracks in different genres, chosen for mix quality, with measurements.
3. A Live session mixed and mastered by Fathom, with a receipt for every change (before, after, readback, undo).
4. A rendered master in a new file whose measurements fall inside the reference band for its genre (Phase 4).
5. David's listening sign-off. Measurements show the master is in range. Only David's ears say it is done.
</success>

<sources_you_have>
- `C:\Users\david\Desktop\Mixing\`: 21 files. Three books in EPUB and PDF: Mike Senior *Mixing Secrets
  for the Small Studio*, David Gibson *The Art of Mixing*, Bobby Owsinski *The Mixing Engineer's Handbook*.
  Also 15 transcripts: Andrew Scheps, Luca Pretolesi, Tainy, mastering start to finish, parallel
  compression, 4-hour session and others.
  Each work counts once in the ledger: 18 sources. Read the EPUB text. Use the PDF only for figures.
- The existing skill `C:\Users\david\Documents\Doxa Skills\stenos-master-mixer\` and its references:
  `master-mixer-prompt.md` (bridge design, operation levels, six mixing passes), `mixing-inventory.md`,
  `transcript-practice-map.md` and `acceptance.md`. Reuse that design. Do not redesign it.
- Installed plugin manuals and presets: FabFilter, iZotope Ozone, Leapwing, UAD (under `Documents\`).
  Every manual of a plugin David owns is a source. Fathom must know how to drive what he owns.
- Ableton Live 12 Suite 12.4.6, plus official Live and Max for Live / Live Object Model references.
</sources_you_have>

<phase_1_learn name="1,000 sources, read in full">
- Build `fathom/sources/ledger.jsonl` with one row per source: id, title, author, type (book, manual,
  paper, interview, video transcript, official doc), URL or local path, sha256 of the exact text read,
  units read (pages, chapters, minutes), full_read: true/false and the date.
- "Read in full" means the whole text went through a model in chunks, and each chunk produced notes tied to
  page, timestamp or section. Do not count a source you only skimmed or summarized from a search snippet.
  Do not count duplicates or near-identical republished articles.
- Fill the ledger in this order: David's Mixing folder → manuals of plugins he owns → Ableton docs → AES
  papers and conference talks → long-form engineer interviews (Sound On Sound, Mix, Tape Op, Pensado's
  Place transcripts) → mastering-engineer writing (Bob Katz and others) → genre-specific breakdowns.
  Use only legally available text. If a book is not owned and not free, skip it and log why.
- Reading 1,000 sources goes to the cheapest model that passes a spot check (follow `doxa-cheapest-ai-first`):
  GPT-6 Luna at $0.10/$0.50 per million tokens. Terra merges the notes. Before starting, estimate the token
  count and the cost and show David the estimate. Pause at 25% for him to spot-check 5 random sources.
- Output `fathom/knowledge/`: one rule card per technique. Each card holds the principle, when to use it,
  the audible goal, the Live or plugin move that does it, how to verify it and the source ids. When sources
  disagree, keep both positions with their sources. Mark any number from a single source as single-source.
</phase_1_learn>

<phase_2_references name="up to 10 professionally mixed tracks">
- Propose 10 tracks across different genres, at least one close to David's song's genre (reggaetón if that
  is the song). Pick them for documented mix quality: credited mix and mastering engineers, awards such as
  Grammy engineering categories, or wide citation as reference mixes. Popularity alone doesn't qualify.
  Give each one a one-line reason and its engineer credits, with sources.
- David supplies or buys lossless or high-quality files he owns. Do not rip streams. If a track is missing,
  mark it pending and continue with the rest.
- Measure each reference with a deterministic script: integrated and short-term LUFS, true peak, loudness
  range, crest factor, 1/3-octave average spectrum, low-end energy below 120 Hz, stereo width and
  correlation per band, and mono fold-down loss. Store the numbers in `fathom/references/board.json`.
- Build a genre target band from the references: the spread of each measurement, not a single number.
</phase_2_references>

<phase_3_see_and_drive name="see everything in Live">
- Inventory first, in Read mode only: Set path, tempo, every track, group, return, send, device chain,
  plugin name and format (VST2, VST3, AU), exposed parameters with units, clip gain, routing and the master
  chain. Also list every installed plugin from Live's plugin folders and database, so Fathom knows what it
  can reach for.
- Control priority: (1) a local Max for Live / Live Object Model bridge for faders, sends, pans, device
  parameters, transport and selection, with readback; (2) Live keyboard shortcuts; (3) mouse and screen
  control through computer use only for what the bridge cannot reach, such as plugin windows with no
  exposed parameters. Use the mouse only after a screenshot shows the target. Read back after every move.
- Safety: work only on the copy David names. Never press Save, Ctrl+S, "Save Live Set As" over the
  original, or "Collect All and Save". Check the Set path before every write. If the path changes, a modal
  opens or Live reloads, stop and re-inventory.
- Every write gets a receipt: op id, Set path, track and device path, before value, after value, readback,
  purpose and undo. A batch stops at the first ambiguous target.
</phase_3_see_and_drive>

<phase_4_mix_and_master name="iterate until it compares">
- Follow the six passes in `master-mixer-prompt.md`: setup and raw balance, vocals, groove and low end,
  parallel and tone, space and automation, translation and mastering. Each change names the knowledge
  card it came from.
- Loop: render the section or song to a new file → measure the same way as the references → compare
  against the genre band → Terra decides the next change with the reason → apply → re-render. Always compare
  at matched loudness, so "louder" never passes as "better".
- Stop when every measurement is inside the band, or after a set iteration budget (default 30 per pass).
  Then hand David a level-matched A/B: rough mix, Fathom mix and the 2 nearest references. He listens and
  approves, or gives notes. Notes start a new loop.
- The final master is rendered to `<song> - Fathom master vN.wav` beside the copy, never over anything.
  Verify the format, duration, tail, true peak and integrated loudness of the actual file.
</phase_4_mix_and_master>

<pacifica_setup>
- Local tools: add a Fathom tool set on the path Cove already uses for local actions in this folder. Follow
  that code's existing pattern and permissions, and add tests in `tests/`. Start with read tools:
  inventory_set, list_plugins, measure_audio, ledger_status and reference_board. Then add the write tools
  behind permission: apply_change, undo_change and render_region. Keep Fathom's data in a local `fathom/`
  folder that is gitignored. It must never sit in the deployed Worker.
- Cove: Fathom shows up as a workspace David can turn on. Leave it out of law, tax and insurance offices
  (lessons 2026-12-15). Cove shows the progress: sources read out of 1,000, references measured, current
  pass, last change and the live measurements against the band.
- Terra only plans, judges and writes up. Use Luna for bulk reading. Show token cost per phase.
- Updates should arrive as events. Do not poll on a timer (lessons 2026-12-15).
</pacifica_setup>

<never>
- Never save, overwrite or move David's original Set, samples or audio.
- Never upload songs, stems or Sets to any outside service unless David names it.
- Never claim something sounds better from numbers alone, or claim a Live control works without readback.
- Never count a source as read without its ledger proof, and never pad the count with duplicates.
- Never use pirated material from the web. David's own local books are fine for local study only.
</never>

<build_order>
1. Ledger and reader on David's 18 local sources. Check: 18 rows with full_read and hashes; David spot-checks 3.
2. Reference measuring script. Check: the same file measures identically twice and the numbers match a
   known meter within 0.5 LU.
3. Read-only Live inventory on a scratch Set with duplicate track names, a group, a return and a third-party
   plugin. Check: the inventory matches what is on screen.
4. One write: move a fader, read it back, undo it, read it back. Confirm the Set file on disk is unchanged.
5. Scale the ledger to 1,000 with the cost estimate approved and the 25% spot check passed.
6. Full loop on David's copy, then the A/B for his sign-off.
Report each step's check result before starting the next. If a check fails, stop and say what failed.
</build_order>
