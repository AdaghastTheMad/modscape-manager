// Side-by-side panes with drag handles between them, like Finder's columns:
// dragging a handle grows one pane and shrinks only its neighbour. Widths are
// remembered per layout (webview localStorage) and scale with the window.
import { Children, Fragment, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";

const KEY = "modscape-manager.splits";
const STEP = 16;       // arrow keys
const BIG_STEP = 64;   // Shift + arrow keys

function load(id: string, defaults: number[]): number[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}")[id];
    if (Array.isArray(v) && v.length === defaults.length && v.every((x) => typeof x === "number" && x > 0)) return v;
  } catch { /* fall through */ }
  return defaults;
}
function store(id: string, fr: number[] | null) {
  let all: Record<string, number[]> = {};
  try { all = JSON.parse(localStorage.getItem(KEY) ?? "{}"); } catch { /* start over */ }
  if (fr) all[id] = fr.map((x) => Math.round(x * 1000) / 1000); else delete all[id];
  localStorage.setItem(KEY, JSON.stringify(all));
}
/** Danger zone (interface settings): forget every pane width. */
export function resetSplits() { localStorage.removeItem(KEY); }

/**
 * `defaults` are relative widths (fr), `mins` minimum widths in px, one per
 * pane. Falsy children are ignored. Double-clicking a handle resets the layout.
 */
export function Split({ id, defaults, mins, labels, className, children }: {
  id: string; defaults: number[]; mins: number[]; labels: string[]; className?: string; children: ReactNode;
}) {
  const panes = Children.toArray(children);
  const [fr, setFr] = useState(() => load(id, defaults));
  const box = useRef<HTMLDivElement>(null);
  // Another layout (list ⇄ graph): load its widths before the browser paints.
  useLayoutEffect(() => { setFr(load(id, defaults)); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Current pane widths in px (every other child is a handle). */
  const widths = () => [...(box.current?.children ?? [])].filter((_, i) => i % 2 === 0).map((el) => el.getBoundingClientRect().width);

  /** Move handle `i` by `dx` px: pane i grows, pane i+1 shrinks, the rest stay. */
  const move = (i: number, dx: number, start = widths()) => {
    const w = [...start];
    const d = Math.max(mins[i] - w[i], Math.min(dx, w[i + 1] - mins[i + 1]));
    w[i] += d; w[i + 1] -= d;
    // Widths as fr keep every pane's share of the space, so the layout scales with the window.
    setFr(w);
    return w;
  };

  const onPointerDown = (i: number) => (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget, x0 = e.clientX, start = widths();
    let last = start;
    handle.setPointerCapture(e.pointerId);
    document.body.classList.add("split-dragging");
    const onMove = (ev: globalThis.PointerEvent) => { last = move(i, ev.clientX - x0, start); };
    const onUp = () => {
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("pointercancel", onUp);
      document.body.classList.remove("split-dragging");
      store(id, last);
    };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("pointercancel", onUp);
  };

  const onKeyDown = (i: number) => (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? BIG_STEP : STEP;
    let dx = 0;
    if (e.key === "ArrowLeft") dx = -step;
    else if (e.key === "ArrowRight") dx = step;
    else if (e.key === "Home") dx = -1e6;
    else if (e.key === "End") dx = 1e6;
    else if (e.key === "Enter") { e.preventDefault(); reset(); return; }
    else return;
    e.preventDefault();
    store(id, move(i, dx));
  };

  const reset = () => { setFr(defaults); store(id, null); };

  const total = (i: number) => fr[i] + fr[i + 1];
  const cols = panes.map((_, i) => `minmax(${mins[i] ?? 0}px, ${fr[i] ?? 1}fr)`).join(" var(--split-gap) ");
  return (
    <div ref={box} className={`split${className ? ` ${className}` : ""}`} style={{ gridTemplateColumns: cols }}>
      {panes.map((p, i) => (
        <Fragment key={i}>
          {p}
          {i < panes.length - 1 && (
            <div className="split-handle" role="separator" aria-orientation="vertical" tabIndex={0}
              aria-label={`Resize ${labels[i]} and ${labels[i + 1]}`}
              aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((100 * fr[i]) / total(i))}
              title="Drag to resize · double-click to reset"
              onPointerDown={onPointerDown(i)} onKeyDown={onKeyDown(i)} onDoubleClick={reset} />
          )}
        </Fragment>
      ))}
    </div>
  );
}
