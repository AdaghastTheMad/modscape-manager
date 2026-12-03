# Progress

What's done, what's broken, and what's next, in plain language. Claude Code updates this at the end of every work session, and a weekly check-in reads it. Newest log entry first. The owner is named only as AdaghastTheMad.

## Current state

- **Version:** 0.3.0, released Dec 3 with installers for macOS, Windows and Linux. Public on GitHub, MIT.
- **Done:** all 14 milestones of version 0.1, version 0.2 (M15–M19), M20 (0.2.1), M21 (0.2.2) and M22 (0.3.0): search symbols for each field, Filter and Sort remembered per pack, more ways to group, one-scroll mod list with a sticky search bar, Linux scrollbars beside lists, pack name and description, and pack notes.
- **Not tested yet:** the Linux .AppImage on a Linux desktop; the Windows installer beyond GitHub's test machine and the friend's PC; the Linux scrollbar change on a Linux desktop.
- **Later:** text-only scaling (deferred from M16); the rest of the catch-up work planned for Saturday.
- **Next step:** install the 0.3.0 .AppImage on the Linux desktop and check that the scrollbars sit beside the mod list instead of over its buttons.

## Log

### 2026-12-03 (release 0.3.0)
- AdaghastTheMad verified all of M22, including the reworked search symbols, and approved it as 0.3.0.
- Version 0.3.0 released on GitHub with all four installers: macOS .dmg (built here, signature checked), Windows .exe, Linux .deb and .AppImage (built and checked by GitHub).
- Untested: the .AppImage and the scrollbar change on a Linux desktop, and the Windows installer on more PCs.
- Next: AdaghastTheMad installs the 0.3.0 .AppImage on the Linux desktop and looks at the scrollbars.

### 2026-12-03 (search prefixes reworked)
- AdaghastTheMad asked for one symbol per kind of search, close to how recipe viewers work, with `@` for mod names only. Plain words still search names, mod ids, types, tags and notes.
- The symbols, in number-row order: `!` site (`!m`, `!c`, `!both`, `!one`), `@` mod name, `#` tags (the mod's own and yours), `$` your notes on the mod, `%` type (`%shader`, `%resourcepack`, `%datapack`, `%mod`, `%library`), `^` how it got into the pack (`^you`, `^dependency`, `^payload`), `&` mod id (`&sodium`). `-` still leaves things out.
- Sites moved from `@` to `!`, so typing a mod name after `@` no longer flips to a site part-way (`@b` used to mean "linked on both sites"). For `!`, `%` and `^` the start of a word is enough, and a word they don't know is ignored instead of hiding everything.
- Updated the search tips (?), the search box's label and the README table.
- Tested in the browser on the 150-mod pack with every symbol, partial words, unknown words and `-`; also typed into the search box (`@bo` gives 3, `^dep %lib` gives 31). The pack is Modrinth-only mods, so `!c` and `%shader` were only seen giving 0. Not tried in the desktop app.
- Next: AdaghastTheMad tries `!c`, `@sodium` and `$` with a word from a mod's notes.

### 2026-12-03 (M22 review fix: # and @ search)
- AdaghastTheMad reviewed M22: scrolling, notes and filters work. `#` and `@` searches showed nothing at all.
- Cause: `#` only looked at tags added by hand, not the tags each mod comes with from its site (technology, storage…), so packs without hand-added tags matched nothing. `@` only worked once a whole word like `@modrinth` was typed; anything shorter matched nothing.
- Fixed: `#` now matches the mod's own tags and yours, and partial words count (`#tech`). `@` works from the first letter (`@m`, `@c`, `@b`), and any other `@word` finds mods by name (`@create`).
- Tested in the browser on the 150-mod pack, which has no hand-added tags, typing one letter at a time. Not tried in the desktop app.
- Next: AdaghastTheMad types `#tech` and `@m` in a pack's search box.

### 2026-12-03 (M22, short day)
- AdaghastTheMad called today a short day; this is the light work from that list. The rest is planned for Saturday.
- **Finding mods in a pack:** the search box understands `#tag`, `@modrinth` / `@curseforge` (or `@mr` / `@cf`), `@both` / `@one`, and `-` to leave things out. New **Filter** menu (site in use, sites linked, why it's in the pack, type, and flags like "has errors or warnings", "pinned", "has notes") and **Sort** (name, recently added, downloads, last updated, newest file, most dependents), remembered per pack. Group by now also offers site in use, sites linked, or one list.
- **Scrolling:** the list view of the centre pane scrolls as one; the search bar stays at the top, and once the checks have scrolled away it shows the error and warning count, which jumps back to them.
- **Linux:** scrollbars now take their own space instead of floating over buttons. Not seen on Linux yet.
- **Pack details:** click the pack's name to rename it or add a description, shown on the Packs screen. **Notes** opens notes for the whole pack in the right-hand pane: saved as you type, with their own undo and redo; snapshots, rolling back and the pack's undo leave them alone.
- Tested in the browser against the real core with the 150-mod pack: every search form, the filters, sorts and groupings, remembering per pack, the sticky bar and chip, notes with undo, rename, snapshot rollback keeping notes, the graph dimming, and a 960-pixel window. 109 Rust tests pass. Not tried in the desktop app, and not on Linux.
- Next: AdaghastTheMad reviews M22.

### 2026-12-02 (release 0.2.2)
- Version 0.2.2 released on GitHub with all four installers: macOS .dmg (built here, signature checked), Windows .exe, Linux .deb and .AppImage (built and checked by GitHub). It contains M21 (the Prism (mixed) exports and the blocked-mods list), the blocked-mods hotfix and the Clear downloaded files button.
- Untested: the .AppImage on a Linux desktop, and the Windows installer on more PCs. AdaghastTheMad will test both.
- Next: AdaghastTheMad installs the .AppImage on the Linux desktop.

### 2026-12-02 (blocked mods tested; clearing downloaded files)
- AdaghastTheMad tested the blocked-mods list after the hotfix: blocked CurseForge mods are listed, and the hand-downloaded files are found in the picked folder.
- Files added by hand are copied into the app's own folder (with every other downloaded jar), so the picked folder is never read again.
- New in Settings → Cache: **Clear downloaded files**, with the number of files and their size. It deletes only those files. The Danger zone entry is renamed from "Live Scan downloads" to "Downloaded mod files", since exports use the same folder now.
- Untested: the new button in the app (checked by the type checker only).
- Next: AdaghastTheMad looks at Settings → Cache.

### 2026-12-02 (hotfix: blocked CurseForge mods)
- AdaghastTheMad's run of `scripts/find-blocked-cf.sh` found 5 of the top 300 NeoForge 1.21.1 mods with downloads by other apps turned off: Entity Culling, Not Enough Animations, Skin Layers 3D, Corail Tombstone and Structory. CurseForge still gives their files a download link, so the app took them for normal mods and downloaded them in the new exports.
- Fixed: the app now reads each CurseForge mod's own setting, and treats every file of a mod with downloads turned off as blocked. Such mods are never downloaded automatically, in exports or in Live Scan. They show up in the Export dialog's "Blocked mods" list, and the pack's checks warn about them.
- 1 new Rust test (109 pass). Not tried in the app yet.
- Next: AdaghastTheMad checks that Corail Tombstone appears under "Blocked mods" in Export → Prism (mixed).

### 2026-12-02 (blocked mods: open item)
- AdaghastTheMad ran `scripts/find-blocked-cf.sh` on the top 700 NeoForge and Fabric 1.21.1 mods: none came up as blocked. Either none of them are, or the app misreads blocked files.
- The script now checks both signals CurseForge gives: the mod's "allow distribution" setting, and whether its newest file has a download link. The app's exports only look at the second. If the counts differ, the app needs fixing.
- The blocked-mods list is listed as untested (README and here) until it's tried with a real blocked mod. To circle back to later.
- Next: AdaghastTheMad runs the script once more and reads its last line.

### 2026-12-02 (M21 approved and pushed)
- AdaghastTheMad tested M21 in the app: all three Prism (mixed) exports imported into Prism, launched, and "Check for updates" worked. On import, Prism offered to look up the files it didn't recognise on each site and checked them when found.
- M21 is merged into `master` and pushed.
- New `scripts/find-blocked-cf.sh [Minecraft version] [loader] [how many]`: asks CurseForge for its most-downloaded mods and lists the ones whose newest file blocks downloads by other apps, to find mods for testing the blocked-mods list. It uses the CurseForge key saved in the app (macOS may ask first) and only reads.
- Untested: the blocked-mods list with real files.
- Next: AdaghastTheMad runs the script and tries one of the mods it lists. If that turns up a problem, it ships as a hotfix.

### 2026-12-02 (M21, Prism mixed exports)
- Built from AdaghastTheMad's brief. A new **Prism (mixed)** tab in the Export dialog has three options: **Instance zip** (a whole Prism instance with every mod file inside), **mrpack + CF links** (CurseForge files listed by their download link) and **mrpack + CF jars** (CurseForge files carried inside). Each shows a "not for public sharing" warning, the download size, and a note that only Prism has been tested.
- CurseForge mods whose authors block downloads by other apps get their own list in the dialog: tick to include, **Include all**, or **Continue without the rest**; ticked ones are downloaded by hand and added by picking their folder. New **Settings → Blocked mod inclusions** chooses which start ticked, and lists the mods you've included before.
- Fixed: since July 16, CurseForge's download servers want an API key, and the app never sent it, so Live Scan couldn't download CurseForge files. Both Live Scan and the new exports send it now, only to CurseForge's servers.
- Tested: 8 new Rust tests (108 pass). The 50-mod Fabric pack exported as an instance zip and imported into the test Prism: 50 mods, all shown as from Modrinth. Both mixed .mrpacks exported and every file checked. The dialog, the blocked-mods list and the setting were tested in the browser with three sample blocked mods.
- Not tested: CurseForge downloads, blocked mods with real files, Prism importing the mixed .mrpacks, launching.
- Next: AdaghastTheMad tries the three options on a mixed pack in the app.

### 2026-12-01 (Mac download fix)
- AdaghastTheMad reported that the Mac .dmg said the app "is damaged and can't be opened". Cause: the build only signed the program file inside the app, not the whole app, and macOS refuses such apps when they come from the internet. This Mac has that check turned off, so it never showed here.
- Fix: the build now signs the whole app (a free "ad-hoc" signature; a paid Apple Developer ID would remove the first-launch prompt too). The .dmg on the v0.2.1 release has been replaced with the fixed one. The 0.1.0 and 0.2.0 releases now start with a warning sending Mac users to the latest release.
- New first-launch steps in the README and release notes: on macOS 15 and later, press Done, then System Settings → Privacy & Security → Open Anyway. Right-click → Open only works on macOS 14 and older.
- Confirmed by AdaghastTheMad: the new .dmg, downloaded from GitHub, opens after the one-time security approval.
- Next: AdaghastTheMad sends the friend the release link and the change list.

### 2026-11-30 (release 0.2.1)
- M20 approved by AdaghastTheMad.
- The "payloads were updated" notice above the mod list can now be collapsed with ▾/▸ on its title, to save space until you review the changes. It stays collapsed while the pack is open.
- Version 0.2.1 released on GitHub with installers for macOS, Windows and Linux.
- Untested: the collapse button in the desktop app (tested in the browser only).
- Next: AdaghastTheMad sends the friend the release link and the change list.

### 2026-11-30 (M20, for 0.2.1)
- v0.2.0 published by AdaghastTheMad.
- New: every check and optional-dependency suggestion has a tickbox. Shift+click a second one to tick every row between them. **Fix selected** (or **Remove / Add selected**) applies the ticked fixes together; **Dismiss selected** hides the ticked rows, and **Dismiss all** hides the whole list.
- Dismissed rows are saved with the pack and can be undone. "N dismissed" under the checks lists them with **Bring back**. The **bring back dismissed** tickbox beside Recheck (on by default) makes Recheck show them all again; untick it to keep them hidden. The export pre-flight still lists every problem.
- Tested in the browser against the real core on the 52-mod Fabric pack: ranges both ways, dismissing 6 suggestions at once, undo/redo, dismissals surviving a save and reopen, fixing 3 errors at once, bulk remove, and Recheck with the tickbox on and off. All 100 Rust tests pass. Not yet tried in the desktop app.
- Next: AdaghastTheMad reviews M20; then release 0.2.1.

### 2026-11-30 (M19, release 0.2.0)
- M18 and its follow-ups (save a cleaned template as a new one, long paths wrapping in tooltips) approved by AdaghastTheMad.
- Version is 0.2.0 everywhere. README screenshots are fresh, with a new one for **Clean up configs…**.
- GitHub now builds the Linux installers too (.deb and .AppImage on Ubuntu 22.04) and checks that they open and find every library they need. The first Linux run caught a real bug: on Linux, a template file edited within a few milliseconds of a rescan could be missed. Fixed; all 100 Rust tests pass on macOS, Windows and Linux.
- v0.2.0 is published on GitHub with all four installers (macOS .dmg, Windows .exe, Linux .deb and .AppImage) and release notes.
- Untested: the .AppImage on a real Linux desktop (the 0.1.0 .deb was installed there by AdaghastTheMad), and this Windows build on a real PC.
- Next: plan 0.2.1, dismissing checks and suggestions in bulk (AdaghastTheMad's suggestion).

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
