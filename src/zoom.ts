// Whole-interface zoom (⌘/Ctrl + = / − / 0, and Settings → Interface).
// In the app this is the webview's own zoom, so layout, hit-testing and the
// graph stay consistent. The browser dev bridge has no webview API, so there
// it falls back to CSS zoom (dev only).
import { getPrefs, setPref } from "./prefs";

export const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
export const MIN_ZOOM = ZOOM_STEPS[0];
export const MAX_ZOOM = ZOOM_STEPS[ZOOM_STEPS.length - 1];

const inTauri = () => !!(window as unknown as { __TAURI_INTERNALS__?: { metadata?: unknown } }).__TAURI_INTERNALS__?.metadata;
const clamp = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

/** Apply a zoom level to the window (doesn't save it). */
export async function applyZoom(z: number) {
  z = clamp(z);
  if (inTauri()) {
    try {
      const { getCurrentWebview } = await import("@tauri-apps/api/webview");
      await getCurrentWebview().setZoom(z);
      return;
    } catch { /* fall back below */ }
  }
  document.documentElement.style.zoom = z === 1 ? "" : String(z);
}

/** Set, apply and remember the zoom level. */
export function setZoom(z: number) {
  z = clamp(Math.round(z * 100) / 100);
  setPref("uiZoom", z);
  void applyZoom(z);
}

/** The next step up or down from the current level. */
export function stepZoom(dir: 1 | -1) {
  const z = getPrefs().uiZoom;
  const next = dir > 0 ? ZOOM_STEPS.find((s) => s > z + 0.001) : [...ZOOM_STEPS].reverse().find((s) => s < z - 0.001);
  setZoom(next ?? z);
}

/** ⌘/Ctrl + = (or +), − and 0. Works while typing too, like a browser. */
export function zoomShortcut(e: KeyboardEvent): boolean {
  if (!(e.metaKey || e.ctrlKey) || e.altKey) return false;
  const k = e.key, c = e.code;
  if (k === "=" || k === "+" || c === "Equal" || c === "NumpadAdd") { stepZoom(1); return true; }
  if (k === "-" || k === "_" || c === "Minus" || c === "NumpadSubtract") { stepZoom(-1); return true; }
  if ((k === "0" || c === "Digit0" || c === "Numpad0") && !e.shiftKey) { setZoom(1); return true; }
  return false;
}
