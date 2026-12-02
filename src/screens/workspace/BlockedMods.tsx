// CurseForge mods whose authors block downloads by other apps, for the export
// options that download or link files (Prism instance zip, hybrid .mrpacks).
// One shared list: tick a mod to include it (its file then comes from a hand
// download), leave it unticked to leave it out.
import type { BlockedFile, JarFormat } from "../../api";
import { Button, Notice } from "../../components/kit";
import { useRef } from "react";
import { openSettingsAt, type Prefs } from "../../prefs";

export const MODE_LABEL: Record<Prefs["blockedInclusions"], string> = {
  ask: "Always ask",
  approved: "Auto-include mods I've approved before",
  all: "Auto-include all",
};

/** Ticks a blocked list starts with, from the Blocked mod inclusions setting. */
export function initialTicks(blocked: BlockedFile[], mode: Prefs["blockedInclusions"], approved: Set<string>): Set<string> {
  if (mode === "all") return new Set(blocked.map((b) => b.key));
  if (mode === "approved") return new Set(blocked.filter((b) => approved.has(b.projectId)).map((b) => b.key));
  return new Set();
}

export function BlockedMods({ format, blocked, ticked, onTicked, mode, autoCount, continueWithout, onContinueWithout, allowMissing, onAllowMissing, onPickFolder, picking, pickNote, onOpenPage }: {
  format: JarFormat;
  blocked: BlockedFile[];
  ticked: Set<string>;
  onTicked: (t: Set<string>) => void;
  mode: Prefs["blockedInclusions"];
  /** How many started ticked because of an earlier approval. */
  autoCount: number;
  continueWithout: boolean;
  onContinueWithout: (v: boolean) => void;
  allowMissing: boolean;
  onAllowMissing: (v: boolean) => void;
  onPickFolder: () => void;
  picking: boolean;
  pickNote: string | null;
  onOpenPage: (url: string) => void;
}) {
  const ids = blocked.map((b) => b.key);
  // Shift+click gives every row between the last one clicked and this one the clicked row's new state.
  const anchor = useRef<string | null>(null);
  const click = (key: string, e: { shiftKey?: boolean }) => {
    const on = !ticked.has(key);
    const i = ids.indexOf(key), j = anchor.current ? ids.indexOf(anchor.current) : -1;
    const range = e.shiftKey && j >= 0 ? ids.slice(Math.min(i, j), Math.max(i, j) + 1) : [key];
    const next = new Set(ticked);
    for (const k of range) { if (on) next.add(k); else next.delete(k); }
    anchor.current = key;
    onTicked(next);
  };
  const n = blocked.length;
  const tickedRows = blocked.filter((b) => ticked.has(b.key));
  const needFile = tickedRows.filter((b) => !b.have);
  const allTicked = tickedRows.length === n;
  const links = format === "mrpackHybridLinks";
  return (
    <Notice tone="warn" title={`${n} CurseForge mod${n === 1 ? "" : "s"} block${n === 1 ? "s" : ""} downloads by other apps`}>
      <div className="stack" style={{ gap: 6 }}>
        <div>
          {links
            ? `So ${n === 1 ? "it" : "they"} can't be linked. Bundle ${n === 1 ? "it" : "them"} in the pack instead?`
            : `So the app can't download ${n === 1 ? "it" : "them"}. Tick the ones to include: you download ${n === 1 ? "its file" : "their files"} by hand from CurseForge, and the app adds ${n === 1 ? "it" : "them"} to the export. Unticked ones are left out.`}
        </div>
        {mode !== "ask" && (
          <div className="muted" style={{ fontSize: 12 }}>
            {MODE_LABEL[mode]} is on{mode === "approved" ? `: ${autoCount} included automatically (approved before).` : ": every one is included."}
          </div>
        )}
        <details className="export-list" open={mode !== "all"}>
          <summary>Blocked mods ({n}) · {tickedRows.length} ticked</summary>
          <ul className="issue-list">
            {blocked.map((b) => (
              <li key={b.key} className="issue issue--warning">
                <label className="mc-check">
                  <input type="checkbox" checked={ticked.has(b.key)} onChange={() => {}} onClick={(e) => click(b.key, e)} aria-label={`Include ${b.name}`} />
                </label>
                <span className="issue__msg tickable" onMouseDown={(e) => e.shiftKey && e.preventDefault()} onClick={(e) => click(b.key, e)}>
                  <strong>{b.name}</strong> <span className="muted">· {b.versionNumber} · {b.fileName}</span>
                  {ticked.has(b.key) && <span className={b.have ? "ok-text" : "muted"}> · {b.have ? "file ready" : "needs a hand download"}</span>}
                </span>
                <Button size="small" onClick={() => onOpenPage(b.pageUrl)} title={b.pageUrl}>CurseForge page ↗</Button>
              </li>
            ))}
          </ul>
        </details>
        <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
          <Button size="small" variant="primary" disabled={allTicked} onClick={() => { anchor.current = null; onTicked(new Set(ids)); }}>Include all</Button>
          <Button size="small" disabled={tickedRows.length === 0} onClick={() => { anchor.current = null; onTicked(new Set()); }}>Clear</Button>
          {!allTicked && mode !== "all" && (
            <label className="mc-check">
              <input type="checkbox" checked={continueWithout} onChange={(e) => onContinueWithout(e.target.checked)} />
              Continue without the rest ({n - tickedRows.length})
            </label>
          )}
          {n > 1 && <span className="muted" style={{ fontSize: 12 }}>Shift+click ticks a range</span>}
        </div>
        {needFile.length > 0 && (
          <div className="stack" style={{ gap: 4 }}>
            <div>
              Download {needFile.length === 1 ? "this file" : `these ${needFile.length} files`} from {needFile.length === 1 ? "its" : "their"} CurseForge page{needFile.length === 1 ? "" : "s"} ({needFile.map((b) => b.fileName).join(", ")}), then pick the folder you saved {needFile.length === 1 ? "it" : "them"} in. Files are matched by their contents, so the names don't matter.
            </div>
            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
              <Button size="small" variant="primary" disabled={picking} onClick={onPickFolder}>{picking ? "Checking…" : "Choose the folder with the files…"}</Button>
              <label className="mc-check">
                <input type="checkbox" checked={allowMissing} onChange={(e) => onAllowMissing(e.target.checked)} />
                Export without the ones still missing
              </label>
            </div>
            {pickNote && <div className="muted" style={{ fontSize: 12 }}>{pickNote}</div>}
          </div>
        )}
        <div style={{ fontSize: 12 }}>
          <a href="#" onClick={(e) => { e.preventDefault(); openSettingsAt("blocked-mods"); }}>Change how this works in Settings → Blocked mod inclusions</a>
        </div>
      </div>
    </Notice>
  );
}
