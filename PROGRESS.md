# Progress

What's done, what's broken, and what's next, in plain language. Claude Code updates this at the end of every work session, and a weekly check-in reads it. Newest log entry first. The owner is named only as AdaghastTheMad.

## Current state

- **Version:** 0.1.0. Public on GitHub, MIT.
- **Done:** all 14 milestones in CLAUDE.md, from the skeleton through Live Scan. Tested on macOS and built successfully as a .deb on Linux.
- **Windows:** an installer exists now (`Modscape Manager_0.1.0_x64-setup.exe`), built by GitHub on a Windows machine with all tests passing. It lives on the `windows` branch, not `master` yet. Not tried on a real Windows PC yet; a friend is about to test it.
- **Not Done yet:** the .AppImage hasn't been tested on Linux. The Windows build hasn't been run by a person yet. The app can't search the mods inside a pack.
- **Version 0.2 in progress:** M15 (tooltips + pack search) is done. M16 (resizable panes + interface zoom) is done. M17 (payload groups, list ⇄ choice, exporting and importing several payloads) is done. M18 (the orphan config cleaner) is built and waiting for your review. M19 (the 0.2.0 release) is planned (see CLAUDE.md, Milestones).
- **Next Step:** make a copy of a Prism instance, remove two mods from the copy's `mods` folder, then open Templates → **Clean up configs…** and pick that copy.

## Log

### 2026-11-30 (M18)
- M17 approved by AdaghastTheMad.
- New: **Clean up configs…** on the Templates screen (and inside a template). Pick a Prism instance: the app reads its mod jars and lists the files and folders in `config/` that no installed mod uses. Ones that are clearly unused are ticked, unclear ones are listed but not ticked, and the loader's own files are never offered. It can also clean a template's config folder, checked against an instance's mods.
- Nothing is deleted: removed entries go to `config/.modscape-trash/<date>/`, named by your computer's clock. The confirmation and an ⓘ tooltip explain where that is, with your wording about showing hidden files, plus the shortcut for your system.
- Tested on a copy of the test instance (137 configs, 150 mods): with nothing removed, every config is matched to a mod; with six mods removed, exactly their configs come up (also those of two libraries bundled inside Create). 6 new Rust tests. The folder picker only exists in the desktop app, so the browser test stood a test folder in for it.
- Next: AdaghastTheMad reviews M18; then M19 (the 0.2.0 release).

### 2026-11-30 (M17)
- M16 approved by AdaghastTheMad (the graph can sit off-centre after resizing a pane; the Fit button puts it back).
- Payload fallbacks can now be a group of mods: **+ With…** on a fallback adds mods that go in together ("Mod A, or else Mod B + Mod C"). A group only counts when every mod in it has a build; otherwise the next fallback is tried.
- **Make it a choice** turns a fallback list into the first option of a "one of" item. **Make it a fallback list** turns a choice with one option left back into plain mods.
- **Export…** at the top of the payload list: tick any number of payloads and they go into one file, with the payloads they include ticked automatically. **Import…** takes several files at once. Payloads you already have, unchanged, aren't duplicated; changed ones come in as "(imported)" copies, and nested payloads stay linked.
- Payload files that use groups can't be opened by version 0.1 of the app; it asks to update instead of quietly losing the extra mods. Files without groups still open there.
- `scripts/starters.py add` accepts a file with several payloads. docs/PAYLOADS.md and the README are updated.
- Tested: 4 new Rust tests (93 in all pass), and in the browser against the real core and live Modrinth data. The file save/open windows themselves only exist in the desktop app, so those weren't exercised.
- Also: analogies used to explain a feature now stay out of the docs (new rule in CLAUDE.md).
- Next: AdaghastTheMad reviews M17; then M18 (the orphan config cleaner).

### 2026-11-30 (M16)
- M15 approved by AdaghastTheMad.
- Panes can be resized: drag the gap between two panes and only those two change. It also works with the arrow keys on a focused gap; double-click a gap to reset it. Widths are remembered, separately for list and graph view, and on the Payloads and Templates screens too. The graph redraws to fit while you drag.
- The whole interface zooms from 50% to 200% with ⌘/Ctrl + = / − / 0, or in Settings → Interface, and the size is remembered. Text-only size is left for a later version, as decided.
- The workspace now fits the smallest window (960 px) without scrolling sideways.
- Tested in the browser against the real core with the 150-mod pack. In the desktop app the zoom uses the window's own zoom, which the browser test can't exercise, so that part is untested until you try it in the app.
- Next: AdaghastTheMad reviews M16; then M17 (payload fallback groups, list ⇄ choice, and selecting several payloads to import or export).

### 2026-11-30 (M15)
- The Windows build is now part of `master`; every push builds a Windows installer on GitHub.
- Tooltips float above everything and always stay inside the window: they flip to the other side when there's no room, so the window no longer scrolls sideways. The graph's right-click menu stays inside the graph too.
- New "Find in this pack" box above the mod list (⌘F / Ctrl+F). It filters the list by name, tag, note or category, shows "11 of 150", and dims everything else in the graph. Esc clears it.
- Tested in the browser against the real app core with the 150-mod test pack, at normal and smallest window sizes. Not yet tried in the built desktop app.
- Next: AdaghastTheMad reviews M15; then M16 (resizable panes and whole-interface zoom).

### 2026-11-30
- Planned version 0.2 from beta-tester feedback (no app changes). In order: tooltips that stay on screen and a search box for the pack's own mods; resizable side panes, plus zoom for the whole interface and for text alone; payload fallbacks that can be a pair of mods, and turning a fallback list into a choice (and back); the orphan config cleaner. The Windows branch gets merged into master first.
- Waiting on AdaghastTheMad: which shortcut the pack search gets (Shift+/ already opens the shortcut list), and whether the config cleaner may move files out of a Prism instance (into a recoverable trash folder) or only flag them.
- Next: answer those two questions, then Claude Code starts on the tooltip fix.

### 2026-11-28
- Windows build, on its own `windows` branch: the CurseForge key goes in the Windows Credential Manager, the app has a Windows icon, and an installer that needs no admin rights. GitHub builds it on a Windows machine on every push to that branch (tests first). Guide: docs/WINDOWS.md.
- Untested: nobody has opened it on a real Windows PC yet. The installer isn't signed, so Windows SmartScreen will warn (More info → Run anyway).
- Next: send the installer to your friend. If it works, merge `windows` into `master` so every platform builds from one place.

### 2026-11-27
- Added this file, plus the rule in CLAUDE.md to keep it updated. No app changes.
