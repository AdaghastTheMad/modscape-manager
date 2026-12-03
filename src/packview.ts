// Finding, filtering and sorting the pack's own mods (M22): the search box's
// syntax, the Filter menu and the Sort choice. The list and the graph share it.
import type { Analysis, EntryKindT } from "./api";
import { isLibrary, prettyCategory, type Pack, type PackEntry } from "./model";

// ---------------------------------------------------------------- search syntax
/**
 * Plain words match name, mod id, type, notes and tags. A prefix, in number-row
 * order, looks at one thing only (a leading `-` excludes):
 *   !site  the site in use (`!m`, `!c`) or the sites linked (`!both`, `!one`)
 *   @name  the mod's name          #tag   its tags: the mod's own and yours
 *   $note  your notes on the mod   %type  mod, resource pack, shader, datapack, library
 *   ^why   how it got in (you, dependency, payload)    &id   the mod id (slug)
 * For `!`, `%` and `^` the start of a word is enough; a word they don't know is
 * skipped, so it never empties the list.
 */
export type SiteTerm = "modrinth" | "curseforge" | "both" | "one";
export type KindTerm = EntryKindT | "library";
export type ReasonTerm = PackEntry["reason"];
type Field = "name" | "tag" | "note" | "id";
interface Term { field: "word" | Field | "site" | "kind" | "reason"; value: string; not: boolean }
export interface Query { terms: Term[] }

const SITE_WORDS: [string, SiteTerm][] = [["modrinth", "modrinth"], ["mr", "modrinth"], ["curseforge", "curseforge"], ["cf", "curseforge"], ["both", "both"], ["one", "one"]];
const KIND_WORDS: [string, KindTerm][] = [["mod", "mod"], ["resourcepack", "resourcepack"], ["rp", "resourcepack"], ["texturepack", "resourcepack"], ["shader", "shader"], ["datapack", "datapack"], ["dp", "datapack"], ["library", "library"]];
const REASON_WORDS: [string, ReasonTerm][] = [["you", "user"], ["user", "user"], ["dependency", "dependency"], ["payload", "payload"]];

/** What `x` stands for, when it starts exactly one kind of word in the list. */
function pick<T>(words: [string, T][], x: string): T | null {
  const hits = new Set(words.filter(([w]) => w.startsWith(x)).map(([, t]) => t));
  return hits.size === 1 ? [...hits][0] : null;
}
export const siteTerm = (x: string) => pick(SITE_WORDS, x);

const PREFIX: Record<string, Field | "site" | "kind" | "reason"> = { "!": "site", "@": "name", "#": "tag", "$": "note", "%": "kind", "^": "reason", "&": "id" };
const ENUMS = { site: SITE_WORDS, kind: KIND_WORDS, reason: REASON_WORDS } as const;

export function parseQuery(q: string): Query {
  const terms: Term[] = [];
  for (const raw of q.toLowerCase().split(/\s+/).filter(Boolean)) {
    const not = raw.length > 1 && raw.startsWith("-");
    const t = not ? raw.slice(1) : raw;
    const field = PREFIX[t[0]];
    if (!field) { terms.push({ field: "word", value: t, not }); continue; }
    const rest = t.slice(1);
    if (!rest) continue; // still typing
    if (field === "site" || field === "kind" || field === "reason") {
      const v = pick<string>(ENUMS[field] as [string, string][], rest);
      if (v) terms.push({ field, value: v, not }); // unknown words are skipped
    } else terms.push({ field, value: rest, not });
  }
  return { terms };
}

const linkedBoth = (e: PackEntry) => !!e.ref.modrinthId && e.ref.curseforgeId != null;
function siteIs(e: PackEntry, s: string) {
  if (s === "both") return linkedBoth(e);
  if (s === "one") return !linkedBoth(e);
  return e.ref.preferred === s;
}

/** Every tag a mod carries, lower-cased: its own (slug and readable name) and yours. */
function tagsOf(e: PackEntry): string[] {
  return [...e.tags, ...e.display.categories, ...e.display.categories.map(prettyCategory)].map((t) => t.toLowerCase());
}

export function queryMatches(e: PackEntry, q: Query): boolean {
  const tags = tagsOf(e);
  const name = e.display.name.toLowerCase(), id = e.display.slug.toLowerCase(), notes = (e.notes ?? "").toLowerCase();
  const hay = [name, id, e.kind, notes, ...tags].join("\n");
  const test = (t: Term): boolean => {
    switch (t.field) {
      case "word": return hay.includes(t.value);
      case "name": return name.includes(t.value);
      case "id": return id.includes(t.value);
      case "note": return notes.includes(t.value);
      case "tag": return tags.some((x) => x.includes(t.value));
      case "site": return siteIs(e, t.value);
      case "kind": return t.value === "library" ? isLibrary(e) : e.kind === t.value;
      case "reason": return e.reason === t.value;
    }
  };
  return q.terms.every((t) => test(t) !== t.not);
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
