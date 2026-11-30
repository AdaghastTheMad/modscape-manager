import { useMemo, useState } from "react";
import { acceptDrag, dragged, endDrag } from "../../dnd";
import type { Analysis, Fix, Issue, SearchHit, Severity, Suggestion } from "../../api";
import { Button, ModIcon, Notice, Panel, Select, SourceBadge, Tabs, Tooltip } from "../../components/kit";
import { SuggestionPicker } from "./Suggestions";
import { setPref, usePrefs } from "../../prefs";
import { useTicks } from "../../hooks";
import { GROUPINGS, groupKey, groupRank, groupTitle, isLibraryGroup, type Grouping } from "../../grouping";
import { entryMatches, entryName, isLibrary, prettyCategory, type Pack, type PackEntry } from "../../model";
import { IS_MAC } from "../../components/Shortcuts";


const SEV_ICON: Record<Severity, string> = { error: "✖", warning: "!", info: "i" };

export function fixLabel(f: Fix): string {
  switch (f.kind) {
    case "addProject": return `Add ${f.name}`;
    case "remove": return "Remove";
    case "unpin": return "Unpin";
    case "pinTo": return `Pin ${f.versionNumber}`;
    case "useSource": return `Use ${f.source === "modrinth" ? "Modrinth" : "CurseForge"}`;
    case "setKind": return f.to === "mod" ? "Use the mod" : `Use as ${f.to}`;
  }
}

function worst(issues: Issue[]): Severity | null {
  if (issues.some((i) => i.severity === "error")) return "error";
  if (issues.some((i) => i.severity === "warning")) return "warning";
  return issues.length ? "info" : null;
}

function bulkFixLabel(fixes: Fix[]) {
  const n = fixes.length;
  if (fixes.every((f) => f.kind === "remove")) return `Remove selected (${n})`;
  if (fixes.every((f) => f.kind === "addProject")) return `Add selected (${n})`;
  return `Fix selected (${n})`;
}

function Checks({ pack, analysis, analyzing, onFix, onSelect, onRecheck, suggestions, onSuggest, onDismiss, adding, onLiveScan,
  hiddenIssues, onDismissIssues, onRestoreIssues, onFixMany, onDismissSuggestions, onRestoreSuggestions }: {
  onLiveScan: () => void;
  pack: Pack; analysis: Analysis | null; analyzing: boolean; onFix: (f: Fix) => void; onSelect: (k: string) => void; onRecheck: () => void;
  suggestions: Suggestion[]; onSuggest: (ids: string[]) => void; onDismiss: (s: Suggestion) => void; adding: boolean;
  hiddenIssues: Issue[]; onDismissIssues: (ids: string[]) => void; onRestoreIssues: (ids: string[]) => void; onFixMany: (fixes: Fix[]) => void;
  onDismissSuggestions: (ids: string[]) => void; onRestoreSuggestions: (ids: string[]) => void;
}) {
  const prefs = usePrefs();
  const [open, setOpen] = useState<boolean | null>(null);
  const [showSugg, setShowSugg] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const issues = analysis?.issues ?? [];
  const hiddenSugg = analysis?.hiddenSuggestions ?? [];
  const ticks = useTicks(issues.map((i) => i.id));
  const n = (s: Severity) => issues.filter((i) => i.severity === s).length;
  const errors = n("error"), warnings = n("warning"), infos = n("info");
  const expanded = open ?? errors > 0;
  const count = Object.keys(pack.entries).length;
  if (count === 0) return null;
  const hiddenCount = hiddenIssues.length + hiddenSugg.length;

  const summary = !analysis ? (analyzing ? "Checking…" : "Not checked yet")
    : errors + warnings === 0 ? "All checks pass"
    : [errors && `${errors} error${errors > 1 ? "s" : ""}`, warnings && `${warnings} warning${warnings > 1 ? "s" : ""}`].filter(Boolean).join(" · ");

  const picked = issues.filter((i) => ticks.picked.has(i.id));
  const pickedFixes = picked.flatMap((i) => (i.fix ? [i.fix] : []));
  const allTicked = issues.length > 0 && picked.length === issues.length;

  return (
    <section className={`checks checks--${errors ? "error" : warnings ? "warning" : "ok"}`} aria-label="Pack checks">
      <div className="row checks__head">
        <button type="button" className="checks__toggle" onClick={() => setOpen(!expanded)} aria-expanded={expanded}>
          <span className="pixel">{errors ? "✖" : warnings ? "!" : "✔"} {summary}</span>
          {infos > 0 && <span className="muted"> · {infos} note{infos > 1 ? "s" : ""}</span>}
          {hiddenCount > 0 && <span className="muted"> · {hiddenCount} dismissed</span>}
          {analyzing && analysis && <span className="muted"> · rechecking…</span>}
          {analysis && !analysis.complete && <span className="muted"> · some mods couldn't be checked</span>}
        </button>
        <span className="grow" />
        <div className="row checks__actions">
        <Button size="small" onClick={onLiveScan} title="Read the mods' own jar metadata for problems the sites don't list (opt-in; downloads the jars or reads a Prism instance)">Live Scan…</Button>
        <Button size="small" onClick={onRecheck} disabled={analyzing}
          title={prefs.recheckRestores ? "Re-fetch everything, bypassing the cache, and bring back dismissed checks and suggestions" : "Re-fetch everything, bypassing the cache (dismissed items stay hidden)"}>Recheck</Button>
        <label className="mc-check checks__restore" title="When ticked, Recheck also brings back every check and suggestion you dismissed in this pack">
          <input type="checkbox" checked={prefs.recheckRestores} onChange={(e) => setPref("recheckRestores", e.target.checked)} />
          bring back dismissed
        </label>
        </div>
      </div>
      {expanded && issues.length > 0 && (
        <>
          <div className="row checks__bulk">
            <label className="mc-check" title="Tick or untick every check">
              <input type="checkbox" checked={allTicked} ref={(el) => { if (el) el.indeterminate = picked.length > 0 && !allTicked; }}
                onChange={() => ticks.setAll(!allTicked)} aria-label="Tick all checks" />
            </label>
            {picked.length > 0 ? (
              <>
                {pickedFixes.length > 0 && (
                  <Button size="small" variant={pickedFixes.some((f) => f.kind === "remove") ? "danger" : "primary"}
                    onClick={() => { onFixMany(pickedFixes); ticks.clear(); }}>{bulkFixLabel(pickedFixes)}</Button>
                )}
                <Button size="small" onClick={() => { onDismissIssues(picked.map((i) => i.id)); ticks.clear(); }}>Dismiss selected ({picked.length})</Button>
                <Button size="small" onClick={ticks.clear}>Clear</Button>
              </>
            ) : (
              <Button size="small" onClick={() => onDismissIssues(issues.map((i) => i.id))} title="Hide every check listed here">Dismiss all ({issues.length})</Button>
            )}
            {issues.length > 1 && <span className="muted" style={{ fontSize: 12 }}>Shift+click ticks a range</span>}
          </div>
          <ul className="issue-list">
            {issues.map((i) => (
              <li key={i.id} className={`issue issue--${i.severity}`}>
                <label className="mc-check">
                  <input type="checkbox" checked={ticks.picked.has(i.id)} onChange={() => {}} onClick={(e) => ticks.click(i.id, e)} aria-label={`Select: ${i.message}`} />
                </label>
                <span className="issue__icon" aria-label={i.severity}>{SEV_ICON[i.severity]}</span>
                <button type="button" className="issue__msg" onClick={() => i.entryKey && onSelect(i.entryKey)}>{i.message}</button>
                {i.fix && <Button size="small" variant={i.fix.kind === "remove" ? "danger" : "primary"} onClick={() => onFix(i.fix!)}>{fixLabel(i.fix)}</Button>}
                <Button size="small" onClick={() => onDismissIssues([i.id])} aria-label={`Dismiss: ${i.message}`} title="Dismiss this check">✕</Button>
              </li>
            ))}
          </ul>
        </>
      )}
      {suggestions.length > 0 && (
        <div className="suggestions">
          <button type="button" className="checks__toggle muted" onClick={() => setShowSugg(!showSugg)} aria-expanded={showSugg}>
            {showSugg ? "▾" : "▸"} {suggestions.length} optional dependenc{suggestions.length > 1 ? "ies" : "y"} suggested
          </button>
          {showSugg && (
            <SuggestionPicker suggestions={suggestions} onAdd={onSuggest} onDismiss={onDismiss} onDismissMany={onDismissSuggestions} busy={adding}
              describe={(s) => `optional for ${s.suggestedBy.map((k) => entryName(pack, k)).join(", ")}`} />
          )}
        </div>
      )}
      {hiddenCount > 0 && (
        <div className="suggestions">
          <div className="row">
            <button type="button" className="checks__toggle muted" onClick={() => setShowHidden(!showHidden)} aria-expanded={showHidden}>
              {showHidden ? "▾" : "▸"} {hiddenCount} dismissed
            </button>
            <span className="grow" />
            <Button size="small" onClick={() => { onRestoreIssues(hiddenIssues.map((i) => i.id)); onRestoreSuggestions(hiddenSugg.map((x) => x.projectId)); }}>Bring back all</Button>
          </div>
          {showHidden && (
            <ul className="issue-list issue-list--hidden">
              {hiddenIssues.map((i) => (
                <li key={i.id} className={`issue issue--${i.severity}`}>
                  <span className="issue__icon" aria-label={i.severity}>{SEV_ICON[i.severity]}</span>
                  <span className="issue__msg">{i.message}</span>
                  <Button size="small" onClick={() => onRestoreIssues([i.id])}>Bring back</Button>
                </li>
              ))}
              {hiddenSugg.map((x) => (
                <li key={x.projectId} className="issue issue--info">
                  <ModIcon url={x.iconUrl} label={x.name} size={28} />
                  <span className="issue__msg"><strong>{x.name}</strong><span className="muted"> · optional for {x.suggestedBy.map((k) => entryName(pack, k)).join(", ")}</span></span>
                  <Button size="small" onClick={() => onRestoreSuggestions([x.projectId])}>Bring back</Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

export type PackView = "list" | "graph" | "overrides";

export function PackList({ pack, analysis, analyzing, selectedKey, onSelect, onRemove, undo, notice, onFix, onRecheck, onSuggest, onDismiss, onMatchAll, matching, adding, onCrossCheck, view, onView, graph, grouping, onGrouping, onDropPayload, onDropHit, onSaveAsPayload, updates, overrides, overrideAlerts, onLiveScan, filter, onFilter, filterRef, hiddenIssues, onDismissIssues, onRestoreIssues, onFixMany, onDismissSuggestions, onRestoreSuggestions }: {
  hiddenIssues: Issue[]; onDismissIssues: (ids: string[]) => void; onRestoreIssues: (ids: string[]) => void; onFixMany: (fixes: Fix[]) => void;
  onDismissSuggestions: (ids: string[]) => void; onRestoreSuggestions: (ids: string[]) => void;
  pack: Pack; analysis: Analysis | null; analyzing: boolean; selectedKey?: string; onSelect: (k: string) => void; onRemove: (k: string) => void;
  undo: { label: string; run: () => void } | null; notice: React.ReactNode; onFix: (f: Fix) => void; onRecheck: () => void;
  onSuggest: (ids: string[]) => void; onDismiss: (s: Suggestion) => void; onMatchAll: () => void; matching: boolean; adding: boolean;
  onCrossCheck: (v: boolean) => void;
  view: PackView; onView: (v: PackView) => void; graph: React.ReactNode;
  grouping: Grouping; onGrouping: (g: Grouping) => void;
  onDropPayload: (id: string) => void; onDropHit: (h: SearchHit) => void; onSaveAsPayload: () => void; updates: React.ReactNode; overrides: React.ReactNode; overrideAlerts: number; onLiveScan: () => void;
  /** The pack filter (shared with the graph, which dims mods that don't match). */
  filter: string; onFilter: (q: string) => void; filterRef: React.RefObject<HTMLInputElement | null>;
}) {
  const by = grouping;
  const issuesByEntry = useMemo(() => {
    const m = new Map<string, Issue[]>();
    for (const i of analysis?.issues ?? []) {
      for (const k of [i.entryKey, i.kind === "incompatible" ? i.otherKey : null]) {
        if (k) m.set(k, [...(m.get(k) ?? []), i]);
      }
    }
    return m;
  }, [analysis]);

  const groups = useMemo(() => {
    const m = new Map<string, [string, PackEntry][]>();
    for (const [k, e] of Object.entries(pack.entries)) {
      if (!entryMatches(e, filter)) continue;
      const g = groupKey(e, by, pack);
      m.set(g, [...(m.get(g) ?? []), [k, e]]);
    }
    for (const list of m.values()) list.sort((a, b) => a[1].display.name.localeCompare(b[1].display.name));
    // "Added by you" first; libraries, unneeded and untagged last.
    return [...m.entries()].sort((a, b) => groupRank(a[0]) - groupRank(b[0]) || a[0].localeCompare(b[0]));
  }, [pack, by, filter]);
  const shown = groups.reduce((n, [, list]) => n + list.length, 0);
  const count = Object.keys(pack.entries).length;
  const deps = Object.values(pack.entries).filter((e) => e.reason === "dependency").length;
  const all = Object.values(pack.entries);
  const sites = {
    modrinth: all.filter((e) => e.ref.preferred === "modrinth").length,
    curseforge: all.filter((e) => e.ref.preferred === "curseforge").length,
    oneSite: all.filter((e) => !e.ref.modrinthId || e.ref.curseforgeId == null).length,
  };

  return (
    <Panel className="pane" title={`Pack · ${count} mod${count === 1 ? "" : "s"}`} actions={
      <Tabs label="View (G)" value={view} onChange={onView} tabs={[{ id: "list", label: "List" }, { id: "graph", label: "Graph" }, { id: "overrides", label: overrideAlerts ? `Overrides (${overrideAlerts})` : "Overrides" }]} />
    }>
      <div className="pane__fixed stack">
        <Checks pack={pack} analysis={analysis} analyzing={analyzing} onFix={onFix} onSelect={onSelect} onRecheck={onRecheck}
          suggestions={analysis?.suggestions ?? []} onSuggest={onSuggest} onDismiss={onDismiss} adding={adding} onLiveScan={onLiveScan}
          hiddenIssues={hiddenIssues} onDismissIssues={onDismissIssues} onRestoreIssues={onRestoreIssues} onFixMany={onFixMany}
          onDismissSuggestions={onDismissSuggestions} onRestoreSuggestions={onRestoreSuggestions} />
        {updates}
        {notice}
        {undo && <Notice title={undo.label}><Button size="small" onClick={undo.run}>Undo</Button></Notice>}
        {count > 0 && view !== "overrides" && (
          <div className="row" style={{ justifyContent: "space-between" }}>
            <span className="muted" style={{ fontSize: 12 }}>
              {sites.modrinth} from Modrinth · {sites.curseforge} from CurseForge
              {sites.oneSite > 0 && <> · {sites.oneSite} linked on one site only</>}
            </span>
            {sites.oneSite > 0 && <Button size="small" onClick={onMatchAll} disabled={matching} title="Look for each mod's copy on the other site">{matching ? "Matching…" : "Match sites"}</Button>}
          </div>
        )}
        {count > 0 && view !== "overrides" && (
          <label className="mc-check" style={{ fontSize: 12 }} title="For mods linked on both sites, also read the other copy's required dependencies. Uses extra CurseForge API calls, so it's off unless you turn it on.">
            <input type="checkbox" checked={!!pack.crossCheckDeps} onChange={(e) => onCrossCheck(e.target.checked)} />
            Double-check dependencies with each mod's other-site copy
          </label>
        )}
        {count > 0 && view !== "overrides" && (
          <div className="row" style={{ justifyContent: "space-between" }}>
            <span className="muted" style={{ fontSize: 12 }}>{count - deps} added by you · {deps} dependenc{deps === 1 ? "y" : "ies"}</span>
            <Button size="small" onClick={onSaveAsPayload} title="Save the mods you added (not their dependencies) as a reusable payload">Save as payload…</Button>
            <Select aria-label="Group by" value={by} onChange={(e) => onGrouping(e.target.value as Grouping)}>
              {GROUPINGS.map((g) => <option key={g.id} value={g.id}>Group by {g.label}</option>)}
            </Select>
          </div>
        )}
        {count > 0 && view !== "overrides" && (
          <div className="row pack-filter">
            <input ref={filterRef} className="mc-input grow" type="search" value={filter} placeholder={`Find in this pack (${IS_MAC ? "⌘F" : "Ctrl+F"})`}
              aria-label="Find in this pack: name, tag, note or category"
              onChange={(e) => onFilter(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (filter) onFilter(""); else e.currentTarget.blur(); } }} />
            {filter && <span className="muted" style={{ fontSize: 12 }} aria-live="polite">{shown} of {count}</span>}
          </div>
        )}
      </div>
      {view === "graph" ? graph : view === "overrides" ? overrides : <div className="pane__body stack"
        onDragOver={acceptDrag}
        onDrop={(e) => { const d = dragged(e); endDrag(); if (!d) return; e.preventDefault(); if (d.kind === "payload") onDropPayload(d.id); else onDropHit(d.hit); }}>
        {count === 0 ? (
          <div className="empty-state"><div><div className="pixel">This pack is empty</div><p>Drop a payload or a mod here, or search on the left and press + (or Enter). Dependencies come along automatically.</p></div></div>
        ) : shown === 0 ? (
          <div className="empty-state"><div><div className="pixel">Nothing matches “{filter}”</div><p>The filter looks at names, tags, notes and categories.</p><Button size="small" onClick={() => onFilter("")}>Clear the filter</Button></div></div>
        ) : groups.map(([g, list]) => (
          <section key={g} className={isLibraryGroup(g) ? "group group--lib" : "group"}>
            <h3 className="group__title">{groupTitle(g, by)} <span className="muted">({list.length})</span></h3>
            <ul className="entry-list">
              {list.map(([k, e]) => {
                const iss = issuesByEntry.get(k) ?? [];
                const w = worst(iss);
                const parents = e.reason === "dependency" ? e.pulledInBy.filter((p) => p in pack.entries).map((p) => entryName(pack, p)) : [];
                const file = analysis?.entries[k]?.file;
                return (
                  <li key={k} className={`entry${selectedKey === k ? " entry--sel" : ""}${isLibrary(e) && by === "pulledInBy" ? " entry--lib" : ""}`}
                    tabIndex={0} aria-selected={selectedKey === k} onClick={() => onSelect(k)} onFocus={() => onSelect(k)}>
                    <ModIcon url={e.display.iconUrl} label={e.display.name} size={36} selected={selectedKey === k} error={w === "error"} />
                    <div className="grow">
                      <div className="hit__name">
                        {e.display.name}
                        {file?.pinned && <span className="pin-badge" title={`Pinned to ${file.versionNumber}`}>📌</span>}
                      </div>
                      <div className="hit__meta">
                        {parents.length ? `pulled in by ${parents.join(", ")}` : e.display.categories.map(prettyCategory).join(", ") || "no category"}
                        {file && ` · ${file.versionNumber}`}
                      </div>
                    </div>
                    {w && w !== "info" && (
                      <Tooltip name={`${iss.length} problem${iss.length > 1 ? "s" : ""}`} lines={iss.map((i) => i.message)} placement="below">
                        <span className={`sev-badge sev-badge--${w}`} tabIndex={0} aria-label={`${w}: ${iss.map((i) => i.message).join(" ")}`}>{SEV_ICON[w]}</span>
                      </Tooltip>
                    )}
                    <span className="badge-stack" title={e.ref.modrinthId && e.ref.curseforgeId != null ? "Linked on both sites; the bright badge is the one in use" : undefined}>
                      <SourceBadge source={e.ref.preferred} />
                      {e.ref.modrinthId && e.ref.curseforgeId != null && <span style={{ opacity: 0.45 }}><SourceBadge source={e.ref.preferred === "modrinth" ? "curseforge" : "modrinth"} /></span>}
                    </span>
                    <Button size="small" variant="danger" aria-label={`Remove ${e.display.name}`} onClick={(ev) => { ev.stopPropagation(); onRemove(k); }}>✕</Button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>}
    </Panel>
  );
}
