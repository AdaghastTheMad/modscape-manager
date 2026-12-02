// Small UI preferences kept in the webview's localStorage (nothing leaves the machine).
import { useEffect, useState } from "react";

const KEY = "modscape-manager.prefs";
export interface Prefs {
  /** Keep the list's grouping and the graph's regions the same. Off by default. */
  syncGrouping: boolean;
  /** Click sound on buttons (and the shortcuts that do the same). Off by default. */
  clickSound: boolean;
  /** Also click when picking an item in a list (mods, payloads, templates…). Off by default. */
  clickSoundLists: boolean;
  /** Dark tiled backdrop behind the panels. */
  backdrop: boolean;
  /** Developer: show the Component kit tab. Off by default. */
  showKit: boolean;
  /** Whole-interface zoom, 0.5–2 (⌘/Ctrl + = / − / 0). */
  uiZoom: number;
  /** Recheck brings back dismissed checks and suggestions. On by default. */
  recheckRestores: boolean;
  /** Export: whether CurseForge mods that block downloads by other apps start ticked for bundling. */
  blockedInclusions: "ask" | "approved" | "all";
}
const DEFAULTS: Prefs = { syncGrouping: false, clickSound: false, clickSoundLists: false, backdrop: true, showKit: false, uiZoom: 1, recheckRestores: true, blockedInclusions: "ask" };

function read(): Prefs {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return DEFAULTS; }
}

const listeners = new Set<(p: Prefs) => void>();

/** Asks App to open Settings at a section (by element id). */
export function openSettingsAt(id: string) { window.dispatchEvent(new CustomEvent("modscape:open-settings", { detail: id })); }

/** Current prefs outside React (e.g. in event handlers). */
export const getPrefs = read;

/** Danger zone: back to the defaults. */
export function resetPrefs() {
  localStorage.removeItem(KEY);
  localStorage.removeItem("modscape-manager.splits"); // pane widths (components/Split.tsx)
  listeners.forEach((l) => l(DEFAULTS));
}

export function setPref<K extends keyof Prefs>(k: K, v: Prefs[K]) {
  const next = { ...read(), [k]: v };
  localStorage.setItem(KEY, JSON.stringify(next));
  listeners.forEach((l) => l(next));
}

export function usePrefs(): Prefs {
  const [p, setP] = useState(read);
  useEffect(() => { listeners.add(setP); return () => { listeners.delete(setP); }; }, []);
  return p;
}
