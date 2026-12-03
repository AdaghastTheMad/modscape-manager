import { useEffect, useMemo, useRef, useState } from "react";
import { acceptDrag, dragged, endDrag } from "../../dnd";
import type { Analysis, Fix, Issue, SearchHit, Severity, Suggestion } from "../../api";
import { Button, ModIcon, Notice, Panel, Select, SourceBadge, Tabs, Tooltip } from "../../components/kit";
import { SuggestionPicker } from "./Suggestions";
import { setPref, usePrefs } from "../../prefs";
import { useTicks } from "../../hooks";
import { GROUPINGS, groupKey, groupRank, groupTitle, isLibraryGroup, type Grouping } from "../../grouping";
import { entryName, isLibrary, prettyCategory, type Pack, type PackEntry } from "../../model";
import { activeFilters, FLAG_LABEL, NO_FILTER, SORTS, sorter, type Flag, type ListFilter, type ListSort, type ListView } from "../../packview";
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

/** The Filter menu: a button that opens a small panel of choices. */
function FilterMenu({ value, onChange }: { value: ListFilter; onChange: (f: ListFilter) => void }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc, true); };
  }, [open]);
  const n = activeFilters(value);
  const set = <K extends keyof ListFilter>(k: K, v: ListFilter[K]) => onChange({ ...value, [k]: v });
  const flag = (f: Flag, on: boolean) => {
    // Opposite flags can't both be on.
    const opposite: Partial<Record<Flag, Flag>> = { tagged: "untagged", untagged: "tagged", library: "notLibrary", notLibrary: "library" };
    const rest = value.flags.filter((x) => x !== f && x !== opposite[f]);
    set("flags", on ? [...rest, f] : rest);
  };
  return (
    <div className="filter-menu" ref={wrap}>
      <Button size="small" variant={n ? "primary" : "default"} onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="dialog"
        title="Show only some of the pack's mods">{n ? `Filter (${n})` : "Filter"} ▾</Button>
      {open && (
        <div className="filter-menu__panel stack" role="dialog" aria-label="Filter the pack's mods">
          <label className="filter-menu__row"><span>Site in use</span>
            <Select value={value.source} onChange={(e) => set("source", e.target.value as ListFilter["source"])}>
              <option value="any">Any</option><option value="modrinth">Modrinth</option><option value="curseforge">CurseForge</option>
            </Select>
          </label>
          <label className="filter-menu__row"><span>Linked on</span>
            <Select value={value.linked} onChange={(e) => set("linked", e.target.value as ListFilter["linked"])}>
              <option value="any">Any</option><option value="both">Both sites</option><option value="one">One site only</option>
            </Select>
          </label>
          <label className="filter-menu__row"><span>In the pack because</span>
            <Select value={value.reason} onChange={(e) => set("reason", e.target.value as ListFilter["reason"])}>
              <option value="any">Any reason</option><option value="user">You added it</option><option value="dependency">It's a dependency</option><option value="payload">A payload added it</option>
            </Select>
          </label>
          <label className="filter-menu__row"><span>Type</span>
            <Select value={value.kind} onChange={(e) => set("kind", e.target.value as ListFilter["kind"])}>
              <option value="any">Any</option><option value="mod">Mods</option><option value="resourcepack">Resource packs</option><option value="shader">Shaders</option><option value="datapack">Datapacks</option>
            </Select>
          </label>
          <div className="filter-menu__flags">
            {(Object.keys(FLAG_LABEL) as Flag[]).map((f) => (
              <label key={f} className="mc-check"><input type="checkbox" checked={value.flags.includes(f)} onChange={(e) => flag(f, e.target.checked)} />{FLAG_LABEL[f]}</label>
            ))}
          </div>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <Button size="small" disabled={!n} onClick={() => onChange(NO_FILTER)}>Clear filters</Button>
            <Button size="small" onClick={() => setOpen(false)}>Done</Button>
          </div>
        </div>
      )}
    </div>
  );
}

const SEARCH_HELP = [
  "Words match name, mod id, type, tags and notes.",
  "!m / !modrinth, !c / !curseforge: the site in use; !both / !one: sites linked",
  "@word: the mod's name only, e.g. @create",
  "#word: tags, the mod's own (e.g. #technology) and yours",
  "$word: your notes on the mod",
  "%shader, %resourcepack, %datapack, %mod, %library: the type",
  "^you, ^dependency, ^payload: how it got into the pack",
  "&word: the mod id, e.g. &sodium",
  "-word, -#tag, -!c: leave those out",
];

export function PackList({ pack, analysis, analyzing, selectedKey, onSelect, onRemove, undo, notice, onFix, onRecheck, onSuggest, onDismiss, onMatchAll, matching, adding, onCrossCheck, view, onView, graph, grouping, onGrouping, onDropPayload, onDropHit, onSaveAsPayload, updates, overrides, overrideAlerts, onLiveScan, filter, onFilter, filterRef, hiddenIssues, onDismissIssues, onRestoreIssues, onFixMany, onDismissSuggestions, onRestoreSuggestions, matches, filtering, listView, onListView }: {
  hiddenIssues: Issue[]; onDismissIssues: (ids: string[]) => void; onRestoreIssues: (ids: string[]) => void; onFixMany: (fixes: Fix[]) => void;
  onDismissSuggestions: (ids: string[]) => void; onRestoreSuggestions: (ids: string[]) => void;
  pack: Pack; analysis: Analysis | null; analyzing: boolean; selectedKey?: string; onSelect: (k: string) => void; onRemove: (k: string) => void;
  undo: { label: string; run: () => void } | null; notice: React.ReactNode; onFix: (f: Fix) => void; onRecheck: () => void;
  onSuggest: (ids: string[]) => void; onDismiss: (s: Suggestion) => void; onMatchAll: () => void; matching: boolean; adding: boolean;
  onCrossCheck: (v: boolean) => void;
  view: PackView; onView: (v: PackView) => void; graph: React.ReactNode;
  grouping: Grouping; onGrouping: (g: Grouping) => void;
  onDropPayload: (id: string) => void; onDropHit: (h: SearchHit) => void; onSaveAsPayload: () => void; updates: React.ReactNode; overrides: React.ReactNode; overrideAlerts: number; onLiveScan: () => void;
  /** The search text (shared with the graph, which dims mods that don't match). */
  filter: string; onFilter: (q: string) => void; filterRef: React.RefObject<HTMLInputElement | null>;
  /** Search text + Filter menu: does this entry show? */
  matches: (k: string) => boolean; filtering: boolean;
  listView: ListView; onListView: (v: ListView) => void;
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
      if (!matches(k)) continue;
      const g = groupKey(e, by, pack);
      m.set(g, [...(m.get(g) ?? []), [k, e]]);
    }
    const cmp = sorter(listView.sort, analysis);
    for (const list of m.values()) list.sort(cmp);
    // "Added by you" first; libraries, unneeded and untagged last.
    return [...m.entries()].sort((a, b) => groupRank(a[0]) - groupRank(b[0]) || a[0].localeCompare(b[0]));
  }, [pack, by, matches, listView.sort, analysis]);
  const shown = groups.reduce((n, [, list]) => n + list.length, 0);
  const count = Object.keys(pack.entries).length;
  const deps = Object.values(pack.entries).filter((e) => e.reason === "dependency").length;
  const all = Object.values(pack.entries);
  const sites = {
    modrinth: all.filter((e) => e.ref.preferred === "modrinth").length,
    curseforge: all.filter((e) => e.ref.preferred === "curseforge").length,
    oneSite: all.filter((e) => !e.ref.modrinthId || e.ref.curseforgeId == null).length,
  };

  // List view: one scroll for the whole pane. Once the checks have scrolled away,
  // the sticky bar shows a status chip that jumps back to them.
  const scroller = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const [pastTop, setPastTop] = useState(false);
  const onScroll = () => {
    const s = scroller.current, t = top.current;
    if (s && t) setPastTop(s.scrollTop > t.offsetHeight - 8);
  };
  // An instant jump (smooth scrolling isn't run everywhere), then focus on the checks summary.
  const toChecks = () => {
    scroller.current?.scrollTo({ top: 0 });
    setPastTop(false);
    top.current?.querySelector<HTMLButtonElement>(".checks__toggle")?.focus({ preventScroll: true });
  };
  const issues = analysis?.issues ?? [];
  const errs = issues.filter((i) => i.severity === "error").length, warns = issues.filter((i) => i.severity === "warning").length;
  const chip = !analysis ? "Checks" : errs + warns === 0 ? "✔ Checks" : [errs && `✖ ${errs}`, warns && `! ${warns}`].filter(Boolean).join(" · ");

  const topArea = (
    <div className="stack" ref={top}>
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
        </div>
      )}
    </div>
  );

  const bar = count > 0 && view !== "overrides" && (
    <div className={`pack-bar${view === "list" ? " pack-bar--sticky" : ""}`}>
      <div className="pack-bar__row">
      {view === "list" && pastTop && (
        <button type="button" className={`pack-bar__chip${errs ? " pack-bar__chip--error" : warns ? " pack-bar__chip--warning" : ""}`} onClick={toChecks}
          title={`${errs} error${errs === 1 ? "" : "s"}, ${warns} warning${warns === 1 ? "" : "s"}: back to the checks at the top`}>{chip} ↑</button>
      )}
      <input ref={filterRef} className="mc-input grow" type="search" value={filter} placeholder={`Find in this pack (${IS_MAC ? "⌘F" : "Ctrl+F"})`}
        aria-label="Find in this pack: name, mod id, tag or note; prefixes such as !site, @name, #tag and $note narrow it, -word leaves out"
        onChange={(e) => onFilter(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (filter) onFilter(""); else e.currentTarget.blur(); } }} />
      <Tooltip name="Search tips" lines={SEARCH_HELP} placement="below">
        <span className="sev-badge sev-badge--info" tabIndex={0} aria-label={`Search tips: ${SEARCH_HELP.join(" ")}`}>?</span>
      </Tooltip>
      {filtering && <span className="muted pack-bar__count" aria-live="polite">{view === "list" ? shown : Object.keys(pack.entries).filter(matches).length} of {count}</span>}
      </div>
      <div className="pack-bar__row">
      <FilterMenu value={listView.filter} onChange={(f) => onListView({ ...listView, filter: f })} />
      {view === "list" && (
        <>
          <Select aria-label="Sort the list" value={listView.sort} onChange={(e) => onListView({ ...listView, sort: e.target.value as ListSort })}>
            {SORTS.map((s) => <option key={s.id} value={s.id}>Sort: {s.label}</option>)}
          </Select>
          <Select aria-label="Group by" value={by} onChange={(e) => onGrouping(e.target.value as Grouping)}>
            {GROUPINGS.map((g) => <option key={g.id} value={g.id}>Group by {g.label}</option>)}
          </Select>
        </>
      )}
      </div>
    </div>
  );

  const list = (
    <div className="stack">
      {count === 0 ? (
        <div className="empty-state"><div><div className="pixel">This pack is empty</div><p>Drop a payload or a mod here, or search on the left and press + (or Enter). Dependencies come along automatically.</p></div></div>
      ) : shown === 0 ? (
        <div className="empty-state"><div><div className="pixel">Nothing matches</div><p>{filter ? <>No mod matches “{filter}”{activeFilters(listView.filter) ? " with the filters on" : ""}.</> : "No mod matches the filters."}</p>
          <div className="row" style={{ justifyContent: "center" }}>
            {filter && <Button size="small" onClick={() => onFilter("")}>Clear the search</Button>}
            {activeFilters(listView.filter) > 0 && <Button size="small" onClick={() => onListView({ ...listView, filter: NO_FILTER })}>Clear the filters</Button>}
          </div></div></div>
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
                      {e.tags.length > 0 && <span className="entry__tags"> · {e.tags.map((t) => `#${t}`).join(" ")}</span>}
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
    </div>
  );

  const onDropList = (e: React.DragEvent) => { const d = dragged(e); endDrag(); if (!d) return; e.preventDefault(); if (d.kind === "payload") onDropPayload(d.id); else onDropHit(d.hit); };
  return (
    <Panel className="pane" title={`Pack · ${count} mod${count === 1 ? "" : "s"}`} actions={
      <Tabs label="View (G)" value={view} onChange={onView} tabs={[{ id: "list", label: "List" }, { id: "graph", label: "Graph" }, { id: "overrides", label: overrideAlerts ? `Overrides (${overrideAlerts})` : "Overrides" }]} />
    }>
      {view === "list" ? (
        <div className="pane__scroll" ref={scroller} onScroll={onScroll} onDragOver={acceptDrag} onDrop={onDropList}>
          {topArea}
          {bar}
          {list}
        </div>
      ) : (
        <>
          <div className="pane__fixed stack">{topArea}{bar}</div>
          {view === "graph" ? graph : overrides}
        </>
      )}
    </Panel>
  );
}
