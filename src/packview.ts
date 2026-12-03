// Finding, filtering and sorting the pack's own mods (M22): the search box's
// syntax, the Filter menu and the Sort choice. The list and the graph share it.
import type { Analysis, EntryKindT } from "./api";
import { isLibrary, prettyCategory, type Pack, type PackEntry } from "./model";

// ---------------------------------------------------------------- search syntax
/**
 * Words match name, slug, type, notes, tags and categories. `#word` matches
 * tags only, `@modrinth` / `@curseforge` (or `@mr` / `@cf`) the site in use,
 * `@both` / `@one` how many sites it's linked on. A leading `-` excludes.
 */
export interface Query { words: string[]; not: string[]; tags: string[]; notTags: string[]; sites: SiteTerm[]; notSites: SiteTerm[] }
export type SiteTerm = "modrinth" | "curseforge" | "both" | "one";
const SITE_WORDS: Record<string, SiteTerm> = { modrinth: "modrinth", mr: "modrinth", curseforge: "curseforge", cf: "curseforge", both: "both", one: "one" };

export function parseQuery(q: string): Query {
  const out: Query = { words: [], not: [], tags: [], notTags: [], sites: [], notSites: [] };
  for (const raw of q.toLowerCase().split(/\s+/).filter(Boolean)) {
    const neg = raw.length > 1 && raw.startsWith("-");
    const t = neg ? raw.slice(1) : raw;
    if (t.startsWith("#") && t.length > 1) (neg ? out.notTags : out.tags).push(t.slice(1));
    else if (t.startsWith("@") && SITE_WORDS[t.slice(1)]) (neg ? out.notSites : out.sites).push(SITE_WORDS[t.slice(1)]);
    else if (t !== "#" && t !== "@") (neg ? out.not : out.words).push(t);
  }
  return out;
}

const linkedBoth = (e: PackEntry) => !!e.ref.modrinthId && e.ref.curseforgeId != null;
function siteIs(e: PackEntry, s: SiteTerm) {
  if (s === "both") return linkedBoth(e);
  if (s === "one") return !linkedBoth(e);
  return e.ref.preferred === s;
}

export function queryMatches(e: PackEntry, q: Query): boolean {
  const hay = [e.display.name, e.display.slug, e.kind, e.notes ?? "", ...e.tags.map((t) => `#${t}`), ...e.tags, ...e.display.categories, ...e.display.categories.map(prettyCategory)]
    .join("\n").toLowerCase();
  const tags = e.tags.map((t) => t.toLowerCase());
  return q.words.every((w) => hay.includes(w)) && !q.not.some((w) => hay.includes(w))
    && q.tags.every((t) => tags.some((x) => x.includes(t))) && !q.notTags.some((t) => tags.some((x) => x.includes(t)))
    && q.sites.every((s) => siteIs(e, s)) && !q.notSites.some((s) => siteIs(e, s));
}

// ---------------------------------------------------------------- Filter menu
export type Flag = "problems" | "pinned" | "notes" | "tagged" | "untagged" | "library" | "notLibrary";
export interface ListFilter {
  /** The site in use. */
  source: "any" | "modrinth" | "curseforge";
  /** Linked on both sites, or one only. */
  linked: "any" | "both" | "one";
  /** How it got into the pack. */
  reason: "any" | "user" | "dependency" | "payload";
  kind: "any" | EntryKindT;
  flags: Flag[];
}
export const NO_FILTER: ListFilter = { source: "any", linked: "any", reason: "any", kind: "any", flags: [] };
export const FLAG_LABEL: Record<Flag, string> = {
  problems: "Has errors or warnings", pinned: "Pinned to a file", notes: "Has notes", tagged: "Has tags", untagged: "No tags",
  library: "Libraries only", notLibrary: "No libraries",
};

/** How many filter settings differ from "show everything". */
export function activeFilters(f: ListFilter): number {
  return (f.source !== "any" ? 1 : 0) + (f.linked !== "any" ? 1 : 0) + (f.reason !== "any" ? 1 : 0) + (f.kind !== "any" ? 1 : 0) + f.flags.length;
}

/** What the Filter menu needs to know beyond the entry itself. */
export interface Facts { problems: Set<string> }
export function factsOf(analysis: Analysis | null): Facts {
  const problems = new Set<string>();
  for (const i of analysis?.issues ?? []) {
    if (i.severity === "info") continue;
    if (i.entryKey) problems.add(i.entryKey);
    if (i.kind === "incompatible" && i.otherKey) problems.add(i.otherKey);
  }
  return { problems };
}

export function filterMatches(k: string, e: PackEntry, f: ListFilter, facts: Facts): boolean {
  if (f.source !== "any" && e.ref.preferred !== f.source) return false;
  if (f.linked !== "any" && (f.linked === "both") !== linkedBoth(e)) return false;
  if (f.reason !== "any" && e.reason !== f.reason) return false;
  if (f.kind !== "any" && e.kind !== f.kind) return false;
  for (const fl of f.flags) {
    const ok = fl === "problems" ? facts.problems.has(k)
      : fl === "pinned" ? !!e.fileId
      : fl === "notes" ? !!e.notes?.trim()
      : fl === "tagged" ? e.tags.length > 0
      : fl === "untagged" ? e.tags.length === 0
      : fl === "library" ? isLibrary(e)
      : !isLibrary(e);
    if (!ok) return false;
  }
  return true;
}

/** Search text + Filter menu together: does this entry show? */
export function makeMatcher(pack: Pack, text: string, f: ListFilter, facts: Facts): (k: string) => boolean {
  const q = parseQuery(text);
  return (k) => {
    const e = pack.entries[k];
    return !!e && queryMatches(e, q) && filterMatches(k, e, f, facts);
  };
}

// ---------------------------------------------------------------- Sort
export type ListSort = "name" | "nameDesc" | "added" | "downloads" | "updated" | "fileDate" | "dependents";
export const SORTS: { id: ListSort; label: string }[] = [
  { id: "name", label: "Name A–Z" },
  { id: "nameDesc", label: "Name Z–A" },
  { id: "added", label: "Recently added" },
  { id: "downloads", label: "Most downloaded" },
  { id: "updated", label: "Last updated on the site" },
  { id: "fileDate", label: "Newest file" },
  { id: "dependents", label: "Most dependents" },
];

/** Comparator for entries within a group (ties go by name). */
export function sorter(by: ListSort, analysis: Analysis | null): (a: [string, PackEntry], b: [string, PackEntry]) => number {
  const name = (a: [string, PackEntry], b: [string, PackEntry]) => a[1].display.name.localeCompare(b[1].display.name);
  const desc = (f: (x: [string, PackEntry]) => number) => (a: [string, PackEntry], b: [string, PackEntry]) => f(b) - f(a) || name(a, b);
  const time = (s?: string | null) => (s ? Date.parse(s) || 0 : 0);
  switch (by) {
    case "nameDesc": return (a, b) => -name(a, b);
    case "added": return desc(([, e]) => time(e.addedAt));
    case "downloads": return desc(([, e]) => e.display.downloads ?? 0);
    case "updated": return desc(([, e]) => time(e.display.updated));
    case "fileDate": return desc(([k]) => time(analysis?.entries[k]?.file?.datePublished));
    case "dependents": return desc(([k, e]) => analysis?.entries[k]?.requiredBy.length ?? e.pulledInBy.length);
    default: return name;
  }
}

// ---------------------------------------------------------------- remembered per pack
export interface ListView { filter: ListFilter; sort: ListSort }
const VIEW_KEY = "modscape-manager.listView";
export function loadListView(packId: string): ListView {
  try {
    const v = JSON.parse(localStorage.getItem(VIEW_KEY) ?? "{}")[packId];
    if (v && typeof v === "object") return { filter: { ...NO_FILTER, ...v.filter, flags: Array.isArray(v.filter?.flags) ? v.filter.flags : [] }, sort: SORTS.some((s) => s.id === v.sort) ? v.sort : "name" };
  } catch { /* defaults */ }
  return { filter: NO_FILTER, sort: "name" };
}
export function saveListView(packId: string, v: ListView) {
  let all: Record<string, ListView> = {};
  try { all = JSON.parse(localStorage.getItem(VIEW_KEY) ?? "{}"); } catch { /* start over */ }
  if (activeFilters(v.filter) === 0 && v.sort === "name") delete all[packId]; else all[packId] = v;
  localStorage.setItem(VIEW_KEY, JSON.stringify(all));
}
