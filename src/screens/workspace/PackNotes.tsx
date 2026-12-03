// The pack's own notes (M22), in the right-hand pane. Saved as you type. They
// have their own undo/redo, separate from the pack's, and snapshots never hold
// or change them.
import { useEffect, useRef, useState } from "react";
import { Button, Panel } from "../../components/kit";
import { IS_MAC } from "../../components/Shortcuts";

const PAUSE_MS = 700; // a pause in typing ends one undo step
const MAX_STEPS = 200;

export function PackNotes({ value, onChange, onClose, saveState }: {
  value: string; onChange: (text: string) => void; onClose: () => void; saveState: "saved" | "pending" | "error";
}) {
  const [text, setText] = useState(value);
  // Undo stack of whole texts; `pos` points at the current one.
  const steps = useRef<string[]>([value]);
  const pos = useRef(0);
  const lastEdit = useRef(0);
  const [, tick] = useState(0);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { box.current?.focus(); }, []);

  const record = (next: string) => {
    const now = Date.now();
    // Typing without a pause extends the current step instead of making a new one.
    if (now - lastEdit.current < PAUSE_MS && pos.current > 0) {
      steps.current[pos.current] = next;
    } else {
      steps.current = [...steps.current.slice(0, pos.current + 1), next].slice(-MAX_STEPS);
      pos.current = steps.current.length - 1;
    }
    steps.current = steps.current.slice(0, pos.current + 1);
    lastEdit.current = now;
  };
  const change = (next: string) => { setText(next); record(next); onChange(next); tick((n) => n + 1); };
  const go = (d: -1 | 1) => {
    const i = pos.current + d;
    if (i < 0 || i >= steps.current.length) return;
    pos.current = i;
    lastEdit.current = 0; // the next keystroke starts a new step
    const t = steps.current[i];
    setText(t); onChange(t); tick((n) => n + 1);
  };
  const canUndo = pos.current > 0, canRedo = pos.current < steps.current.length - 1;

  return (
    <Panel className="pane pack-notes" title="Pack notes" actions={<Button size="small" onClick={onClose} aria-label="Close the notes">✕ Close</Button>}>
      <div className="pane__fixed stack" style={{ gap: 6 }}>
        <p className="muted" style={{ margin: 0, fontSize: 12 }}>
          Notes on this pack and its builds. Saved as you type. Snapshots, rolling back and the pack's undo never change them; they have their own undo here.
        </p>
        <div className="row" style={{ gap: 6 }}>
          <Button size="small" disabled={!canUndo} onClick={() => go(-1)} title={`Undo in the notes (${IS_MAC ? "⌘Z" : "Ctrl+Z"})`}>↶ Undo</Button>
          <Button size="small" disabled={!canRedo} onClick={() => go(1)} title={`Redo in the notes (${IS_MAC ? "⇧⌘Z" : "Ctrl+Y"})`}>↷ Redo</Button>
          <span className="grow" />
          <span className={saveState === "error" ? "err" : "muted"} style={{ fontSize: 12 }} aria-live="polite">
            {saveState === "saved" ? "Saved" : saveState === "pending" ? "Saving…" : "Save failed"}
          </span>
        </div>
      </div>
      <textarea ref={box} className="mc-input pack-notes__text" value={text} aria-label="Pack notes"
        placeholder="e.g. Build 3: swapped Embeddium for Sodium, needs a fresh world for the new ores."
        onChange={(e) => change(e.target.value)}
        onKeyDown={(e) => {
          const mod = IS_MAC ? e.metaKey : e.ctrlKey;
          if (!mod || e.altKey) return;
          const k = e.key.toLowerCase();
          if (k === "z") { e.preventDefault(); go(e.shiftKey ? 1 : -1); }
          else if (k === "y" && !IS_MAC) { e.preventDefault(); go(1); }
        }} />
    </Panel>
  );
}
