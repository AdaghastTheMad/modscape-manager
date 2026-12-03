<p align="center">
  <img src="docs/images/icon.png" width="144" alt="Modscape Manager icon: a grass block dissolving into a blueprint">
</p>

<h1 align="center">Modscape Manager</h1>

<p align="center">
  <b>Plan Minecraft modpacks as metadata. Pick mods, see how they depend on each other, and export a pack your launcher installs.</b><br>
  <sub>macOS · Linux · Windows · Minecraft 1.21.1 and 26.1.2 first-class, any version Modrinth or CurseForge lists · NeoForge · Fabric · Forge · Quilt</sub>
</p>

---

Modscape Manager is a desktop app for *designing* modpacks. You search Modrinth and CurseForge side by side, add mods (their required dependencies come along on their own), and the app keeps checking the whole pack as you go: missing dependencies, mods that clash, mods with no build for your version. When it's right, you export an `.mrpack`, CurseForge zip or packwiz folder and import it into Prism Launcher (or the Modrinth App, ATLauncher, the CurseForge app…).

**It doesn't download mods.** Packs are lists of projects and file versions; the launcher fetches the files when it installs the pack. (The one opt-in exception is [Live Scan](#live-scan), which can fetch the jars to read their metadata.)

- **No accounts, no telemetry.** The app only talks to Modrinth, CurseForge and the loaders' version lists.
- **Your CurseForge API key** (optional) lives in your system keychain, never in a file.
- **Everything is yours:** packs, payloads and templates are stored locally and export as plain JSON and folders.

## Contents

- [Install](#install) · [Quick start](#quick-start)
- **A tour:** [Packs](#packs) · [Workspace](#the-workspace) · [Graph](#graph-view) · [Overrides](#overrides-tab) · [Snapshots](#snapshots) · [Export](#export) · [Live Scan](#live-scan) · [Payloads](#payloads) · [Templates](#override-templates) · [Settings](#settings) · [Shortcuts](#keyboard-shortcuts)
- [What the checks mean](#what-the-checks-mean) · [Export formats](#export-formats)
- [Building from source](#building-from-source) · [Privacy and network](#privacy-and-network) · [License](#license)

## Install

| | |
|---|---|
| **macOS** (Apple Silicon) | Open `Modscape Manager_<version>_aarch64.dmg` and drag the app to Applications. The app isn't signed with an Apple Developer ID, so the first time you open it macOS says it can't check it for malicious software: press **Done**, then open **System Settings → Privacy & Security**, scroll down to *Security*, press **Open Anyway** next to Modscape Manager, and confirm. After that it opens normally. (On macOS 14 and older, right-click the app → **Open** → **Open** does the same.) |
| **Linux** (Mint / Ubuntu) | `sudo apt install ./Modscape-Manager_<version>_amd64.deb`, or make the `.AppImage` executable and run it. |
| **Windows** (10 / 11, x64) | Run `Modscape Manager_<version>_x64-setup.exe`. It installs for your user only (no admin). The installer isn't code-signed, so SmartScreen may warn: **More info → Run anyway**. See [docs/WINDOWS.md](docs/WINDOWS.md). |
| **From source** | See [Building from source](#building-from-source). Linux has its own step-by-step guide: [docs/LINUX.md](docs/LINUX.md). |

## Quick start

1. **New pack:** name it, pick the Minecraft version and loader; the loader version fills in for you.
2. **Search** on the left and press **+** (or Enter). Required dependencies are added and marked *pulled in by*.
3. Watch the **checks** at the top of the pack. Most problems come with a one-click fix.
4. Optional: drop in a **payload** (a reusable bundle such as *Optimization and Functionality Core*), or attach an **override template** with your configs.
5. **Export…** → `.mrpack` → in Prism: *Add Instance → Import* → pick the file.

> [!TIP]
> Add a CurseForge API key in **Settings** to search CurseForge too. Without one, everything works with Modrinth alone.

---

## Packs

<img src="docs/images/packs.png" alt="The Packs screen with two packs">

| # | | |
|:-:|---|---|
| 1 | **Main tabs** | Packs (becomes *Workspace* while a pack is open), Payloads, Templates, Settings. ⌘/Ctrl + 1–4 switches between them. |
| 2 | **Shortcuts** | Every keyboard shortcut. `?` opens it from anywhere. |
| 3 | **Open project…** | Opens a planner file (`.json`): the full pack with links, pins, notes, tags, snapshots and layout. |
| 4 | **Import pack…** | Reads an `.mrpack` or CurseForge zip. Files are identified by hash and kept pinned to the versions the pack used; config files can be saved as an override template in one click. |
| 5 | **Import Prism instance…** | Reads a Prism Launcher instance folder (mods, resource packs, shaders, datapacks). It only reads; the instance is never changed. |
| 6 | **New pack** | Name, Minecraft version (any version the sites list), loader and loader version. |
| 7 | **A pack** | Open it, save it as a planner file, or delete it. Its description, if it has one, shows under its name. |

## The workspace

Three panes: **Browse** on the left, **the pack** in the middle (as a list, a graph, or its overrides), **details** on the right.

<img src="docs/images/workspace.png" alt="The workspace: browse, pack list, details">

| # | | |
|:-:|---|---|
| 1 | **Content type** | Mods, resource packs, shaders or datapacks. Each has its own categories; hints explain where the files go. |
| 2 | **Search** | Both sites at once, already filtered to the pack's version and loader. `/` jumps here, ↑↓ move, Enter adds. Hover a result for a summary card; click it to preview in Details. |
| 3 | **Search / Payloads** | Switch the left pane to your payloads to drop a whole bundle in. |
| 4 | **Checks** | Re-run on every change. Errors, then warnings, then notes, each with a fix when there is one. Optional dependencies show up as suggestions you can tick and add. Tick several rows (Shift+click for a range) to fix or dismiss them together; see [Working through many checks at once](#working-through-many-checks-at-once). |
| 5 | **List · Graph · Overrides** | Three views of the same pack. `G` flips between list and graph. |
| 6 | **Groups** | Group by category, by your first tag, by *pulled in by*, by the site in use, by how many sites a mod is linked on, or not at all (one list). Resource packs, shaders and datapacks get their own groups in the first three; libraries sit dimmed at the bottom. **Find in this pack** (⌘F / Ctrl+F) narrows the list, and dims everything else in the graph; Esc clears it. See [Finding mods in a pack](#finding-mods-in-a-pack). |
| 7 | **Details** | Everything about one mod: its file (pin a version or let it float to the newest), what it requires and what requires it, tags and notes, and its copies on each site. If matching misses an obvious copy, **Search CurseForge yourself…** links it by hand; the app remembers the link for every pack. |
| 8 | **Undo / Redo** | Every change is undoable (⌘Z / ⇧⌘Z); the button says what it will undo. |
| 9 | **Snapshots…** | Named saves of the whole pack you can compare and roll back to. |
| 10 | **Export…** | `.mrpack`, CurseForge zip, packwiz, Markdown or CSV, with a pre-flight check first. |
| 11 | **Preferred site** | For mods on both sites: prefer Modrinth, prefer CurseForge, or choose per mod. Next to it, *Builds* picks newest-release-first (default) or simply the newest build. |

### Finding mods in a pack

The bar above the mod list stays at the top while you scroll, so the whole pane scrolls as one: the checks scroll away, and the list's end is the pane's end. Once the checks are out of view, the bar shows how many errors and warnings there are; click it to go back to them.

**Find in this pack** matches plain words against names, mod ids, types, tags and notes. A symbol in front of a word looks at one thing only:

| Write | To find |
|---|---|
| `!m` or `!modrinth`, `!c` or `!curseforge` | mods using that site |
| `!both`, `!one` | mods linked on both sites, or on one only |
| `@create` | mods whose name contains "create" |
| `#worldgen` | mods with a tag containing "worldgen": the mod's own tags from its site (technology, storage, adventure…) and the ones you added |
| `$fresh` | mods whose notes (the ones you wrote on each mod) contain "fresh" |
| `%shader`, `%resourcepack`, `%datapack`, `%mod`, `%library` | that type of entry |
| `^you`, `^dependency`, `^payload` | mods you added, ones pulled in as dependencies, or ones from a payload |
| `&sodium` | mods whose mod id contains "sodium" |
| `-word`, `-#tag`, `-!c` | everything except those |

For `!`, `%` and `^` the start of the word is enough (`!c`, `%sh`, `^dep`); a word they don't recognise is ignored rather than hiding everything. Terms combine: `#worldgen -!c biome` finds mods tagged worldgen, not from CurseForge, that mention "biome".

**Filter** narrows the list by site in use, sites linked, why a mod is in the pack (added by you, a dependency, from a payload), type, and a few flags: has errors or warnings, pinned to a file, has notes, has tags or none, libraries only or none. **Sort** orders each group by name (A–Z or Z–A), when it was added, downloads, when it was last updated on its site, its newest file, or how many mods depend on it. Each pack remembers its Filter and Sort on this computer. The graph dims the mods the search and Filter leave out.

### Pack details and notes

Click the pack's name above the workspace to rename it or give it a description; the description shows on the Packs screen. Both are part of undo and snapshots, like other pack settings.

**Notes** opens the pack's own notes in the right-hand pane, for anything about the pack and its builds. They save as you type and have their own **Undo** and **Redo** (⌘Z / Ctrl+Z while typing in them). The pack's undo, snapshots and rolling back never change them. Selecting a mod or a search result closes the notes; **Notes** opens them again.

> [!NOTE]
> **Duplicate to version…** copies the pack to another Minecraft version or loader and reports what has a build there, what doesn't, and which dependencies changed. Dropped dependencies can be kept on purpose.

### Graph view

<img src="docs/images/graph.png" alt="The dependency graph with Sodium's chain highlighted">

| # | | |
|:-:|---|---|
| 1 | **Regions** | Mods sit inside coloured regions by category, tag or *pulled in by* (independent of the list's grouping unless you sync them in Settings). |
| 2 | **Filters** | Show one group, hide libraries, or only mods with problems. |
| 3 | **Fit / Re-layout** | Re-arrange everything you haven't placed by hand. *Unpin all* releases the ones you have. |
| 4 | **The graph** | Click a mod to light up its whole chain both ways; ⌘/Ctrl- or ⇧-click and ⇧-drag select several (a bar appears for pinning, versions and tags); right-click for actions; drag to place (placed nodes get a dashed border and stay put). Bigger nodes have more dependents; red borders are errors. Drag a search result onto the canvas to add it right there. |
| 5 | **Legend** | Solid = requires, dashed = optional, red = incompatible. |

### Overrides tab

<img src="docs/images/overrides.png" alt="The pack's Overrides tab">

| # | | |
|:-:|---|---|
| 1 | **Attached templates** | In priority order: when two templates have the same file, **the one higher in the list wins**, and the ones below fill in whatever it doesn't have. ↑↓ reorder. |
| 2 | **Attach** | Pick a template from your library. |
| 3 | **In overrides/** | What the export will carry, and which files clash (who overrides whom). |
| 4 | **Configs by mod** | Config files are matched to the pack's mods by path (`config/jei/…` → JEI). Configs for mods that aren't in the pack are flagged, never deleted. When a template changes, a *changed v2 → v4 · Review* notice lists what was added, changed and removed. |

### Snapshots

<img src="docs/images/snapshots.png" alt="The snapshots dialog comparing a snapshot with now">

| # | | |
|:-:|---|---|
| 1 | **Take a snapshot** | Saves the whole pack (mods, pins, tags, notes, settings, templates) under a name. |
| 2 | **A snapshot** | Shows what changed since. Compare, rename, roll back (with an automatic "before rolling back" snapshot, and undoable), or delete. |
| 3 | **Compare** | Any two snapshots, or one with now: settings, mods added and removed (yours apart from dependencies), and per-mod changes. |

### Adding a payload

<img src="docs/images/preview.png" alt="The preview before adding a payload">

| # | | |
|:-:|---|---|
| 1 | **Summary** | What will be added, what's already there, what has no build for this pack. |
| 2 | **Rows** | Untick anything you don't want. *One of* choices show their options as buttons. When a payload you used has changed, **Review** shows this same preview, including mods the payload no longer has (with warnings if other mods still need them). |
| 3 | **Add** | Adds the ticked mods and their dependencies in one undoable step. |

### Export

<img src="docs/images/export.png" alt="The export dialog with its pre-flight check">

| # | | |
|:-:|---|---|
| 1 | **Format** | `.mrpack`, CurseForge zip, packwiz, Markdown list, CSV list, or the planner project file. |
| 2 | **Pre-flight** | Ready or not, how many files, the loader, and roughly how much the launcher will download. Tick **For a hosted server** above it to leave out client-only mods (as Modrinth marks them), resource packs, shaders, dependencies only those needed, and client-only override files; the export is named "… (server)". |
| 3 | **Problems** | Mods set to the other site (with a *Switch all* fix), distribution-blocked files, template notes. Errors block the export; warnings don't. |
| 4 | **Included / not included** | Every file and where it goes (`mods/`, `resourcepacks/`, `shaderpacks/`, `config/paxi/datapacks/`). |

### Live Scan

The sites' dependency lists aren't the whole story: mods also declare requirements and incompatibilities inside their own jars. **Live Scan…** (next to *Recheck* in the checks) reads that metadata and predicts what the loader will refuse at startup, before you launch anything.

<img src="docs/images/livescan.png" alt="Live Scan results with incompatibilities and a duplicate mod">

| # | | |
|:-:|---|---|
| 1 | **Summary** | How many jars and mods were read, and where from. Choose **Download this pack's mods** (shown with the download size first; files come only from Modrinth's and CurseForge's servers, are hash-checked and cached) or **scan a Prism instance** as it is, without downloading or changing anything. |
| 2 | **Problems** | Required mods that are missing, incompatibilities whose version range matches what's actually in the pack, mods that need another loader version, and the same mod in two jars. It reads `neoforge.mods.toml` / `mods.toml`, `fabric.mod.json` and `quilt.mod.json`, including libraries bundled inside jars. Nothing is run. |
| 3 | **Fixes** | Remove the clashing mod, or add a missing one (when its mod id is a Modrinth project). Each fix is undoable; scan again to check. |

> [!NOTE]
> Live Scan is the only part of the app that opens mod jars, and it's opt-in. Downloaded jars stay in the app's own folder (also the ones the Prism (mixed) exports downloaded and the ones you added by hand), so they aren't fetched again; clear them under **Settings → Cache → Clear downloaded files**. That deletes only those files.

## Payloads

Payloads are reusable bundles you drop into any pack. They store *projects*, not files, so one payload works on every Minecraft version and loader. A set of starter payloads comes with the app, and new builds update the ones you haven't edited. Want to add your own to the starters? See [docs/PAYLOADS.md](docs/PAYLOADS.md).

<img src="docs/images/payloads.png" alt="The payload editor">

| # | | |
|:-:|---|---|
| 1 | **Library** | Your payloads and the starters. *Restore starter payloads* brings back any you deleted. **Import…** reads payload files someone shared (pick several at once). **Export…** lets you tick any number of payloads and saves them into one file; the payloads they include are ticked with them, so the file works on its own. |
| 2 | **New** | Start an empty payload (or save one from a pack with **Save as payload…**, which leaves dependencies out). |
| 3 | **A slot** | One mod, with ↑↓ to reorder. **Make it a choice** turns it into the first option of a *one of* item, so you can add alternatives. |
| 4 | **Candidates** | Fallbacks in order: the first that fits the pack and has a build wins. **+ With…** makes a step of several mods that go in together (e.g. *Mod A*, or else *Mod B + Mod C*); such a step only counts when every mod in it has a build, otherwise the next fallback is tried. Each can be limited to loaders (e.g. C2ME's Fabric and NeoForge projects) and to Minecraft versions (`26.*` matches a prefix), and **Pin…** can fix it to one exact file, even one built for another loader when a mod needs exactly that (Roxy runs Voxy's 1.21.11 Fabric file on NeoForge 1.21.1). Resource packs, shaders and datapacks work as candidates too. |
| 5 | **+ Choice** | A *one of* item (e.g. JEI or EMI or REI), with mods common to every option. Once only one option is left, **Make it a fallback list** (or **Make it separate mods**) turns it back into plain mods. Payloads can also include other payloads. |
| 6 | **Save** | Payloads change only when you save (leaving with unsaved edits asks first). Content changes bump the version, and packs that used it get an *updated → Review* notice. |

## Override templates

Your own reusable `config/`, `kubejs/` and similar folders. They're plain folders in the app's data folder, so you can also edit them with your own tools, back them up or keep them in git.

<img src="docs/images/templates.png" alt="The template editor with a config file open">

| # | | |
|:-:|---|---|
| 1 | **Import…** | From a folder, a Prism instance, or a modpack's overrides. You pick which top-level folders to keep; mods, worlds and logs are never offered. |
| 2 | **Files** | Grouped by top folder, with a filter. *New file*, *Add files* from disk, *Open folder*. |
| 3 | **Mod hint** | Which mod a config belongs to, when the path makes it obvious. |
| 4 | **Editor** | Small text files (`.toml`, `.json`, `.js`, `.cfg`, …) open here with syntax highlighting. ⌘/Ctrl+S saves; Tab indents. Any change (here or outside the app) makes a new version. |
| 5 | **Open externally** | Anything bigger or binary opens in your own editor. |
| 6 | **Close** | Back to the list. The open template is remembered while the app runs. |

### Cleaning up old configs

**Clean up configs…** (at the top of the template list, or in a template) finds files and folders in `config/` that none of the installed mods use, such as the ones a removed mod leaves behind. Pick a Prism instance: the app reads its mod jars (bundled libraries too) for each mod's id, name and authors, and looks for each config's name inside them. It can clean that instance's own `config/` folder, or a template's, checked against the instance's mods.

<img src="docs/images/cleaner.png" alt="Clean up configs listing ten configs that no installed mod uses">

| # | | |
|:-:|---|---|
| 1 | **Summary** | How many entries look unused, which `config/` folder was checked, and how many mods and jars it was checked against. |
| 2 | **Not used by any installed mod** | Ticked, ready to remove. Below it, **Not sure** lists entries that resemble an installed mod, but not clearly; they're not ticked, so tick the ones you know are left over. **Used by installed mods** lists the rest with the mod each belongs to; they're never offered for removal, and files the mod loader writes itself are always kept. |
| 3 | **ⓘ** | Where removed files go, and how to show hidden folders on your system. |
| 4 | **Remove** | Asks once more, then moves the ticked entries to the trash folder. For a template you can instead save the result as a new template and leave the original as it is. |

Nothing is deleted. Removed entries are moved to `config/.modscape-trash/<date>/` inside the instance (or to the app's template trash, for a template), so you can move any of them back. The folder's name starts with a dot, so file managers hide it until you show hidden files. Close the game before cleaning; a running game writes its configs back.

## Settings

<img src="docs/images/settings.png" alt="Settings with the danger zone open">

- **CurseForge key:** paste it once; it's saved in the system keychain. A connection test shows a live search.
- **Interface:** interface size (50% to 200%); keep list grouping and graph regions in sync; an optional button click sound (and one for picking list items); the tiled backdrop.
- **Cache:** API answers are kept for 24 hours (icons for 30 days). Clear it any time.
- **Danger zone (1):** reset parts of the app to a fresh install's state: packs, payloads (back to the starters), templates, remembered site links, cache, the CurseForge key, interface settings. Or **Factory reset** everything (type `RESET` to confirm). Export anything you want to keep first.

## Keyboard shortcuts

<img src="docs/images/shortcuts.png" width="520" alt="The keyboard shortcut sheet">

macOS uses ⌘, Linux and Windows use Ctrl. Backspace or Delete removes the selected mod.

**Make it fit your screen:** ⌘/Ctrl + `=` and `−` make the whole interface bigger or smaller (50% to 200%, also in Settings → Interface; ⌘/Ctrl + `0` goes back to 100%). Drag the gap between two panes to resize them; the pane on the other side of the gap shrinks to match, and the rest stay put. Double-click a gap to reset it. Sizes are remembered.

---

## What the checks mean

| Check | Meaning | Fix offered |
|---|---|---|
| **Missing dependency** | A mod requires something that isn't in the pack. | Add it (as that mod's dependency). |
| **Incompatible** | Two mods declare they don't work together. Includes known clashes the sites don't list (e.g. Sodium vs Embeddium). | Remove one. |
| **No build** | No file for this Minecraft version and loader. | Remove it. |
| **Pinned file missing / for another version** | A pinned version is gone or doesn't fit. | Unpin. |
| **Version mismatch** | A mod asks for an exact version of a dependency, and the pack uses another. | Pin that version. |
| **Not updated in over a year** | The newest build is old (skipped for pinned mods). | – |
| **Shader packs need Iris** | A shader is in the pack without Iris (Oculus on Forge). | Add Iris / Oculus. |
| **Datapacks without Paxi** | Without Paxi, datapacks have to be added to each world by hand. | Add Paxi. |
| **Datapack that's also a mod** | e.g. Terralith: the mod is usually the better pick. | Use the mod. |
| **Made for another version** | A resource pack or shader has no build marked for your version; the newest one is used. Usually fine. | – |
| **Distribution blocked** | A CurseForge author blocks third-party downloads; the launcher will ask you to download it by hand. | Use Modrinth (when linked). |
| **Unneeded dependency** | Nothing needs this library any more. | Remove it. |

### Working through many checks at once

Every check and every optional-dependency suggestion has a tickbox. Shift+click a second tickbox to tick (or untick) every row between the two. With rows ticked:

- **Fix selected** applies each ticked check's fix in one go (it reads **Remove selected** or **Add selected** when the fixes are all of that kind). Removing several mods asks once about the dependencies they leave unused.
- **Dismiss selected** hides the ticked rows. With nothing ticked, **Dismiss all** hides the whole list.

Dismissed rows are saved with the pack and can be undone. The **N dismissed** line under the checks lists them, with **Bring back** for each and **Bring back all**. While **bring back dismissed** (next to *Recheck*) is ticked, Recheck shows every dismissed row again; untick it to keep them hidden through rechecks. Dismissing only hides a row in the workspace: the export pre-flight still lists every problem.

## Export formats

| Format | Holds | For |
|---|---|---|
| **`.mrpack`** | Modrinth-sourced files, plus overrides | Prism, Modrinth App, ATLauncher |
| **CurseForge zip** | CurseForge-sourced files, plus overrides | CurseForge app, Prism |
| **packwiz** | Both sites mixed (one `.pw.toml` per file), overrides at the root | packwiz-installer, git-based packs |
| **Markdown / CSV** | A readable list: name, type, version, site, link, category | Pack pages, spreadsheets |
| **Prism (mixed): Instance zip** | A whole Prism instance with every mod file inside, both sites mixed | Your own computers, friends you share with directly |
| **Prism (mixed): mrpack + CF links** | Modrinth files as usual, CurseForge files by their CurseForge download link | Prism Launcher |
| **Prism (mixed): mrpack + CF jars** | Modrinth files as usual, CurseForge files carried inside | Prism Launcher |
| **Planner project** | Everything (`.json`) | Backups, sharing, git |

Every format except the project file and the instance zip also has a **hosted server** variant. Mods CurseForge has no side information for are kept, and listed so you can check them.

### Prism (mixed) exports

The other formats hold only metadata: the launcher downloads the mods when it installs the pack. The three **Prism (mixed)** options are for packs that use both Modrinth and CurseForge, and they download files when you export:

- **Instance zip** downloads every file and puts it in the zip, with Prism's own metadata for each mod, so Prism can check them for updates. It imports without downloading any mods.
- **mrpack + CF links** downloads each CurseForge file once, only to work out the hash the format needs. The pack holds links, not files. Only launchers that send their own CurseForge key with downloads can install it.
- **mrpack + CF jars** downloads the CurseForge files and carries them inside the pack (`overrides/mods/`).

The dialog shows how much it will download first, and files already downloaded are reused. CurseForge files need a CurseForge API key in Settings. The instance zip and the jars option contain the mod files themselves and the links option points at CurseForge's servers, so none of the three is for public sharing. These options are tested with Prism Launcher only; Prism asks you to confirm the CurseForge or bundled files when you import.

**Mods whose authors block downloads by other apps** can't be fetched or linked. The Export dialog lists them: tick the ones to include (Shift+click ticks a range, **Include all** ticks every one), download their files by hand from their CurseForge pages, and pick the folder you saved them in. Files are matched by their contents and copied into the app's own folder, so the next export doesn't need that folder again. Unticked mods are left out, and the export says which. **Settings → Blocked mod inclusions** decides which of them start ticked: none (**Always ask**, the default), the ones you included before (**Auto-include mods I've approved before**), or all of them (**Auto-include all**). The mods you've included before are listed there, and you can remove them one by one or all at once.

Datapacks go to Paxi's global folder (`config/paxi/datapacks/`) in `.mrpack` and packwiz exports. In CurseForge zips the launcher chooses: Prism puts them in `datapacks/`, which Paxi 5.1.3+ also loads.

## Building from source

```bash
scripts/setup.sh        # checks everything first, asks before installing anything (and before sudo)
scripts/dev.sh          # run with hot reload
scripts/build.sh        # tests, then installers in installers/  (.dmg on macOS, .deb + .AppImage on Linux)
```

- **Linux:** [docs/LINUX.md](docs/LINUX.md) walks through it, or run `scripts/linux-build.sh` on the Linux machine.
- **Windows:** built by GitHub Actions (`.github/workflows/windows.yml`) on a Windows runner; see [docs/WINDOWS.md](docs/WINDOWS.md).
- **Tests:** `cd src-tauri && cargo test` (resolver tests run on recorded API responses), `pnpm typecheck`.
- **Stack:** Tauri 2 (Rust core: every network call, SQLite storage, the resolver and exporters) with a React + TypeScript UI; the graph uses Cytoscape.js.
- `scripts/starters.py` manages the shipped starter payloads ([docs/PAYLOADS.md](docs/PAYLOADS.md)); `scripts/make-icon.py` draws the app icon; `scripts/capture-screens.mjs` regenerates these screenshots.

## Privacy and network

- The Rust core makes every request and refuses any host not on its allow-list: `api.modrinth.com`, `cdn.modrinth.com`, `api.curseforge.com`, `media.forgecdn.net` (icons), and the loaders' version lists (`meta.fabricmc.net`, `meta.quiltmc.org`, `maven.neoforged.net`, `maven.minecraftforge.net`). The interface itself can't reach the network. No analytics, no crash reporting, no update pings.
- The CurseForge key is stored in the macOS Keychain, the Linux Secret Service or the Windows Credential Manager. If there's no keychain, the app runs Modrinth-only rather than store it in a file.
- Exports carry no personal information (the pack author field is left empty).
- Data lives in your OS app-data folder (`io.github.adaghastthemad.modscapemanager`). **Settings → Danger zone** resets any part of it.

## License

[MIT](LICENSE) © 2026 AdaghastTheMad.

Modscape Manager is not affiliated with or endorsed by Mojang Studios, Microsoft, Modrinth or CurseForge. "Minecraft" is a trademark of Mojang Studios. The app icon and all UI art are original; no game textures, sounds or fonts are included (headings use [Pixelify Sans](https://fonts.google.com/specimen/Pixelify+Sans), OFL).
