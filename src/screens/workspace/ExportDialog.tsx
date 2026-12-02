import { useEffect, useMemo, useState } from "react";
import { api, isJarFormat, type AppError, type BlockedApproval, type ExportFormat, type ExportPlan, type Fix, type JarEstimate, type JarExportDone, type JarFormat } from "../../api";
import { Button, ErrorNotice, Modal, Notice, Tabs } from "../../components/kit";
import { fmtCompact } from "../../hooks";
import type { Pack } from "../../model";
import { usePrefs } from "../../prefs";
import { BlockedMods, initialTicks } from "./BlockedMods";

type Tab = Exclude<ExportFormat, JarFormat> | "prism" | "project";

const FORMAT_INFO: Record<ExportFormat, string> = {
  mrpack: "Modrinth's format. Imports into Prism, the Modrinth App and ATLauncher. Holds Modrinth-sourced files.",
  curseforgeZip: "CurseForge's format. Imports into the CurseForge app and Prism. Holds CurseForge-sourced files (no datapacks).",
  packwiz: "A packwiz folder: one small .pw.toml per file, each from the site it's set to, so mixed packs work. For packwiz-installer and git-based workflows. You pick a folder; a new \"<pack> packwiz\" folder is made inside it.",
  markdown: "A readable list (a table per content type) with names, versions, sites and links, for a pack page or sharing.",
  csv: "A spreadsheet-friendly list: name, type, version, site, link, category, and why it's in the pack.",
  prismInstance: "A whole Prism instance as a .zip: settings, loader, every mod file and your override templates. Each file comes from the site it's set to. Imports without downloading any mods.",
  mrpackHybridLinks: "An .mrpack that lists Modrinth files as usual and CurseForge files by their CurseForge download link. The app downloads each CurseForge file once to work out the hash the format needs; the pack itself holds no mod files.",
  mrpackHybridBundled: "An .mrpack that lists Modrinth files as usual and carries the CurseForge files inside it (in overrides/mods/).",
};
const JAR_WARNING: Record<JarFormat, string> = {
  prismInstance: "This zip contains the mod files themselves. It's for your own computers or friends you share with directly. Don't upload it publicly: most mod licences don't allow it, and sites like CurseForge and Modrinth won't accept it.",
  mrpackHybridLinks: "This pack links straight to CurseForge's download servers. Modrinth won't host it, so it isn't publicly hostable as-is. Only launchers that send their own CurseForge key with downloads can install it. Prism Launcher can; others are untested and may fail. Prism will ask you to confirm the CurseForge files when you import.",
  mrpackHybridBundled: "This pack carries the CurseForge mod files inside it. Don't upload it publicly: most mod licences don't allow redistributing jars. Prism will ask you to confirm the bundled files when you import.",
};
const LAUNCHERS = "Tested with Prism Launcher only. Other launchers that import MultiMC instances or .mrpack files may work, but haven't been checked.";
const NO_KEY = "Add a CurseForge API key in Settings to include CurseForge files.";
const DONE_HINT: Partial<Record<ExportFormat, string>> = {
  mrpack: "In Prism: Add Instance → Import → pick this file. For a server: upload it to your host's modpack installer, or use a tool like mrpack-install.",
  curseforgeZip: "In Prism: Add Instance → Import → pick this file.",
  packwiz: "Serve or commit this folder; packwiz-installer reads pack.toml.",
  prismInstance: "In Prism or MultiMC: Add Instance → Import → pick this file. Already includes every mod, so it imports offline.",
  mrpackHybridLinks: "In Prism: Add Instance → Import → pick this file. Prism lists the CurseForge files and asks you to confirm them before downloading.",
  mrpackHybridBundled: "In Prism: Add Instance → Import → pick this file. Prism lists the bundled files and asks you to confirm them.",
};
const SUB_TABS: { id: JarFormat; label: string }[] = [
  { id: "prismInstance", label: "Instance zip" },
  { id: "mrpackHybridLinks", label: "mrpack + CF links" },
  { id: "mrpackHybridBundled", label: "mrpack + CF jars" },
];

// The last "Prism (mixed)" sub-tab, per pack.
const SUB_KEY = "modscape-manager.exportSubtab";
const loadSub = (id: string): JarFormat => {
  try { const v = JSON.parse(localStorage.getItem(SUB_KEY) ?? "{}")[id]; if (isJarFormat(v)) return v; } catch { /* default */ }
  return "prismInstance";
};
const saveSub = (id: string, f: JarFormat) => {
  let all: Record<string, string> = {};
  try { all = JSON.parse(localStorage.getItem(SUB_KEY) ?? "{}"); } catch { /* start over */ }
  all[id] = f;
  localStorage.setItem(SUB_KEY, JSON.stringify(all));
};

export function ExportDialog({ pack, onClose, onFixes, onSaveProject }: {
  pack: Pack; onClose: () => void; onFixes: (fixes: Fix[]) => void; onSaveProject: () => Promise<void>;
}) {
  const prefs = usePrefs();
  const [tab, setTab] = useState<Tab>(pack.sourcePreference === "curseforge" ? "curseforgeZip" : pack.sourcePreference === "mixed" ? "prism" : "mrpack");
  const [sub, setSubState] = useState<JarFormat>(() => loadSub(pack.id));
  const setSub = (f: JarFormat) => { setSubState(f); saveSub(pack.id, f); };
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [plan, setPlan] = useState<ExportPlan | null>(null);
  const [est, setEst] = useState<JarEstimate | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [jarDone, setJarDone] = useState<JarExportDone | null>(null);
  const [showFiles, setShowFiles] = useState(false);
  // For a hosted server (M13): leave out client-only mods, resource packs and shaders.
  const [server, setServer] = useState(false);
  // Blocked mods (jar formats): what to include, and how far the user has decided.
  const [approved, setApproved] = useState<Set<string>>(new Set());
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [continueWithout, setContinueWithout] = useState(false);
  const [allowMissing, setAllowMissing] = useState(false);
  const [picking, setPicking] = useState(false);
  const [pickNote, setPickNote] = useState<string | null>(null);

  useEffect(() => {
    api.keyStatus().then((s) => setHasKey(s.hasKey), () => setHasKey(false));
    api.blockedApprovals().then((l) => setApproved(new Set(l.map((x) => x.projectId))), () => {});
  }, []);
  // Without a CurseForge key the two hybrid options have nothing to add.
  const subOff = (f: JarFormat) => f !== "prismInstance" && hasKey === false;
  const effSub: JarFormat = subOff(sub) ? "prismInstance" : sub;
  const fmt: ExportFormat | "project" = tab === "prism" ? effSub : tab;
  const jar = isJarFormat(fmt) ? fmt : null;
  const useServer = server && fmt !== "prismInstance";

  // Re-plan whenever the format or the pack changes (fixes update the pack).
  const sig = JSON.stringify([fmt, useServer, pack.loaderVersion, pack.channelPolicy, Object.entries(pack.entries).map(([k, e]) => [k, e.ref, e.fileId])]);
  useEffect(() => {
    if (fmt === "project") return;
    let live = true;
    setPlan(null); setEst(null); setError(null); setDone(null); setJarDone(null); setContinueWithout(false); setAllowMissing(false); setPickNote(null);
    api.exportPlan(pack, fmt, { server: useServer }).then((p) => live && setPlan(p), (e) => live && setError(e));
    if (isJarFormat(fmt)) api.jarEstimate(pack, fmt, { server: useServer }).then((e) => live && setEst(e), (e) => live && setError(e));
    return () => { live = false; };
  }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  // Blocked mods start ticked per the Blocked mod inclusions setting.
  const blockedSig = est?.blocked.map((b) => b.key).join("|") ?? "";
  useEffect(() => { if (est) setTicked(initialTicks(est.blocked, prefs.blockedInclusions, approved)); }, [blockedSig, prefs.blockedInclusions, approved]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let off: (() => void) | undefined;
    import("@tauri-apps/api/event").then(({ listen }) => listen<{ done: number; total: number }>("export-progress", (e) => setProgress(e.payload)).then((u) => { off = u; })).catch(() => {});
    return () => off?.();
  }, []);

  const blocked = est?.blocked ?? [];
  const autoCount = prefs.blockedInclusions === "approved" ? blocked.filter((b) => approved.has(b.projectId)).length : 0;
  const decided = blocked.length === 0 || prefs.blockedInclusions === "all" || blocked.every((b) => ticked.has(b.key)) || continueWithout;
  const filesReady = blocked.filter((b) => ticked.has(b.key)).every((b) => b.have) || allowMissing;
  const jarReady = !jar || (!!est && decided && filesReady);
  const waitingOn = !jar || !est ? null : !decided ? "Choose what to do with the blocked mods first." : !filesReady ? "Add the hand-downloaded files, or tick \"Export without the ones still missing\"." : null;

  const doExport = async () => {
    if (fmt === "project") return;
    setBusy(true); setError(null); setProgress(null);
    try {
      if (jar) {
        const includeBlocked = blocked.filter((b) => ticked.has(b.key)).map((b) => b.key);
        const r = await api.exportPackJars(pack, jar, { server: useServer }, { includeBlocked, allowMissing });
        if (r) {
          setJarDone(r);
          // Remember the blocked mods you chose to include (all packs), for "Auto-include mods I've approved before".
          const at = new Date().toISOString();
          const items: BlockedApproval[] = blocked.filter((b) => ticked.has(b.key)).map((b) => ({ projectId: b.projectId, name: b.name, at }));
          if (items.length) { await api.approveBlocked(items).catch(() => {}); setApproved((s) => new Set([...s, ...items.map((i) => i.projectId)])); }
        }
      } else {
        const path = await api.exportPack(pack, fmt, { server: useServer }); if (path) setDone(path);
      }
    } catch (e) { setError(e as AppError); }
    finally { setBusy(false); setProgress(null); }
  };

  const pickFolder = async () => {
    const want = blocked.filter((b) => ticked.has(b.key) && !b.have && b.sha1).map((b) => b.sha1!) ;
    setPicking(true); setPickNote(null);
    try {
      const found = await api.jarsFromFolder(want);
      if (found == null) return;
      const left = want.length - found.length;
      setPickNote(found.length === 0 ? "None of the files in that folder match. Check you downloaded the exact versions listed." : `Found ${found.length}.${left ? ` Still missing ${left}.` : ""}`);
      if (est) setEst({ ...est, blocked: est.blocked.map((b) => (b.sha1 && found.includes(b.sha1) ? { ...b, have: true } : b)) });
    } catch (e) { setError(e as AppError); }
    finally { setPicking(false); }
  };

  const total = plan?.files.reduce((n, f) => n + f.size, 0) ?? 0;
  const isList = fmt === "markdown" || fmt === "csv";
  const mb = (b: number) => fmtCompact.format(b / 1024 / 1024);
  const subTabs = useMemo(() => SUB_TABS.map((t) => ({ ...t, disabled: subOff(t.id), title: subOff(t.id) ? NO_KEY : undefined })), [hasKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal title="Export pack" width={880} onClose={onClose}>
      <div className="stack-lg">
        <div className="stack" style={{ gap: 0 }}>
          <Tabs label="Format" underline value={tab} onChange={setTab} tabs={[
            { id: "mrpack", label: ".mrpack" }, { id: "curseforgeZip", label: "CurseForge zip" }, { id: "prism", label: "Prism (mixed)" },
            { id: "packwiz", label: "packwiz" }, { id: "markdown", label: "Markdown" }, { id: "csv", label: "CSV" }, { id: "project", label: "Planner project" },
          ]} />
          {tab === "prism" && (
            <div className="export-subtabs">
              <Tabs label="Prism (mixed) format" size="small" value={effSub} onChange={setSub} tabs={subTabs} />
            </div>
          )}
        </div>
        {fmt === "project" ? (
          <div className="stack">
            <p className="muted">The full planner file: every link, pin, note, tag and setting. Open it again with "Open project…".</p>
            <div className="row"><Button variant="primary" onClick={onSaveProject}>Save project file…</Button></div>
          </div>
        ) : (
          <div className="stack">
            <p className="muted">{FORMAT_INFO[fmt]}{isList || jar ? "" : " The launcher downloads the files when it installs the pack; nothing is downloaded here."}</p>
            {jar && (
              <>
                <Notice tone="warn" title="Not for public sharing">
                  <div>{JAR_WARNING[jar]}</div>
                  <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>{LAUNCHERS}</div>
                </Notice>
                {hasKey === false && <p className="muted" style={{ margin: 0 }}>{NO_KEY}</p>}
              </>
            )}
            {fmt !== "prismInstance" && (
              <label className="mc-check" title="Leaves out mods Modrinth marks as client-only, resource packs, shaders, dependencies only those needed, and client-only override files (options.txt, *-client configs)">
                <input type="checkbox" checked={server} onChange={(e) => setServer(e.target.checked)} />
                <span><strong>For a hosted server</strong> <span className="muted">· leave out client-only mods, resource packs and shaders (the file is named “… (server)”)</span></span>
              </label>
            )}
            {error && <ErrorNotice error={error} />}
            {!plan && !error && <p className="muted">Checking every mod's file…</p>}
            {plan && (
              <>
                <Notice tone={plan.canExport ? (plan.problems.length ? "warn" : "ok") : "error"}
                  title={plan.canExport ? `Ready: ${plan.files.length} file${plan.files.length === 1 ? "" : "s"}${isList ? "" : ` · ${plan.loaderLabel}`}` : "Can't export yet"}>
                  {plan.files.length > 0 && !isList && !jar && <div className="muted">Launchers will download about {mb(total)} MB.</div>}
                  {jar && est && (
                    <div className="muted">
                      {est.files === 0 ? "Nothing to download: every file is linked from Modrinth." : <>
                        Needs {est.files} file{est.files === 1 ? "" : "s"}: {est.cached} already downloaded{est.downloadBytes > 0 ? `, about ${mb(est.downloadBytes)} MB to download` : ""}{est.blocked.length ? `, ${est.blocked.length} blocked (below)` : ""}.
                        {est.unavailable.length > 0 && ` Can't be fetched: ${est.unavailable.join(", ")}.`}
                      </>}
                    </div>
                  )}
                </Notice>
                {jar && blocked.length > 0 && (
                  <BlockedMods format={jar} blocked={blocked} ticked={ticked} onTicked={(t) => { setTicked(t); }} mode={prefs.blockedInclusions} autoCount={autoCount}
                    continueWithout={continueWithout} onContinueWithout={setContinueWithout} allowMissing={allowMissing} onAllowMissing={setAllowMissing}
                    onPickFolder={pickFolder} picking={picking} pickNote={pickNote} onOpenPage={(u) => api.openExternal(u).catch(() => {})} />
                )}
                {plan.problems.length > 0 && (
                  <ul className="issue-list">
                    {plan.problems.map((p, i) => (
                      <li key={i} className={`issue issue--${p.severity}`}>
                        <span className="issue__icon">{p.severity === "error" ? "✖" : p.severity === "warning" ? "!" : "i"}</span>
                        <span className="grow">{p.message}</span>
                        {p.fixes.length > 0 && <Button size="small" variant="primary" onClick={() => onFixes(p.fixes)}>{p.fixLabel ?? "Fix"}</Button>}
                      </li>
                    ))}
                  </ul>
                )}
                {plan.excluded.length > 0 && (
                  <details className="export-list">
                    <summary>{plan.excluded.length} not included</summary>
                    <ul>{plan.excluded.map((x) => <li key={x.key}><strong>{x.name}</strong> <span className="muted">· {x.reason}</span></li>)}</ul>
                  </details>
                )}
                <details className="export-list" open={showFiles} onToggle={(e) => setShowFiles((e.target as HTMLDetailsElement).open)}>
                  <summary>{plan.files.length} included</summary>
                  <ul>{plan.files.map((f) => <li key={f.key}>{f.name} <span className="muted">· {f.versionNumber} · {f.path.slice(0, f.path.lastIndexOf("/") + 1)}{f.source === "curseforge" && (fmt === "packwiz" || jar) ? " · CurseForge" : ""}{f.distributionBlocked ? (jar ? " · blocked" : " · manual download") : ""}</span></li>)}</ul>
                </details>
              </>
            )}
            {busy && jar && progress && <p className="muted" style={{ margin: 0 }}>Getting files: {progress.done} of {progress.total}…</p>}
            {done && <Notice tone="ok" title="Exported">{done}{DONE_HINT[fmt] && <div className="muted">{DONE_HINT[fmt]}</div>}</Notice>}
            {jarDone && jar && (
              <Notice tone="ok" title="Exported">
                <div>{jarDone.path}</div>
                <div className="muted">
                  {jar === "prismInstance" ? `${jarDone.bundled} files inside.` : jar === "mrpackHybridLinks" ? `${jarDone.linkedCurseforge} CurseForge file${jarDone.linkedCurseforge === 1 ? "" : "s"} linked${jarDone.bundled ? `, ${jarDone.bundled} bundled` : ""}.` : `${jarDone.bundled} CurseForge file${jarDone.bundled === 1 ? "" : "s"} bundled.`}
                </div>
                {jarDone.notes.map((n, i) => <div key={i} className="muted">{n}</div>)}
                <div className="muted">{DONE_HINT[jar]}</div>
                <div className="muted" style={{ fontSize: 12 }}>{LAUNCHERS}</div>
              </Notice>
            )}
            {waitingOn && plan?.canExport && <p className="muted" style={{ margin: 0, textAlign: "right" }}>{waitingOn}</p>}
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button onClick={onClose}>Close</Button>
              <Button variant="primary" disabled={!plan?.canExport || busy || !jarReady} onClick={doExport}>
                {busy ? (jar ? "Downloading and exporting…" : "Exporting…") : jar ? "Download and export…" : "Export…"}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
