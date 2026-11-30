import { useEffect, useState } from "react";
import { api, inTauri } from "./api";

// Icons are fetched by the core (cached 30 days) and handed over as data URLs.
const iconCache = new Map<string, Promise<string | null>>();
let active = 0;
const queue: (() => void)[] = [];
const MAX_PARALLEL = 6;

function loadIcon(url: string): Promise<string | null> {
  let p = iconCache.get(url);
  if (!p) {
    p = new Promise<string | null>((resolve) => {
      const run = () => {
        active++;
        api.icon(url).then(resolve, () => resolve(null)).finally(() => { active--; queue.shift()?.(); });
      };
      if (active < MAX_PARALLEL) run(); else queue.push(run);
    });
    iconCache.set(url, p);
  }
  return p;
}

/** Icon as a data URL from the core's cache (shared queue + memo). */
export const loadIconUrl = (url: string) => loadIcon(url);

export function useIcon(url?: string | null): string | null {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    setSrc(null);
    if (!url || !inTauri()) return;
    let live = true;
    loadIcon(url).then((s) => { if (live) setSrc(s); });
    return () => { live = false; };
  }, [url]);
  return src;
}

export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

export const fmtCompact = new Intl.NumberFormat(undefined, { notation: "compact" });
export const fmtDate = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString() : "unknown");

/** True when the keyboard event target is a text field (so global shortcuts should stand down). */
export const typingIn = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
};

/**
 * Ticked items in a list, with Shift+click ranges: Shift+click (or Shift+Space)
 * gives every item between the last one clicked and this one the clicked item's
 * new state. Ticks for items that leave the list are dropped.
 */
export function useTicks(ids: string[]) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const key = ids.join("\u0000");
  useEffect(() => {
    setPicked((p) => { const n = new Set([...p].filter((id) => ids.includes(id))); return n.size === p.size ? p : n; });
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const click = (id: string, e?: { shiftKey?: boolean }) => {
    const on = !picked.has(id);
    const n = new Set(picked);
    const i = ids.indexOf(id), j = anchor ? ids.indexOf(anchor) : -1;
    const range = e?.shiftKey && j >= 0 ? ids.slice(Math.min(i, j), Math.max(i, j) + 1) : [id];
    for (const x of range) { if (on) n.add(x); else n.delete(x); }
    setPicked(n);
    setAnchor(id);
  };
  const setAll = (on: boolean) => { setPicked(on ? new Set(ids) : new Set()); setAnchor(null); };
  return { picked, click, setAll, clear: () => setAll(false) };
}
