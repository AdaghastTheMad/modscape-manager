import type { Suggestion } from "../../api";
import { Button, ModIcon } from "../../components/kit";
import { useTicks } from "../../hooks";

/**
 * Optional-dependency picker: tick any number (Shift+click ticks a range), then
 * "Add selected" / "Dismiss selected"; with nothing ticked the buttons act on all.
 */
export function SuggestionPicker({ suggestions, describe, onAdd, onDismiss, onDismissMany, busy }: {
  suggestions: Suggestion[];
  /** Secondary text per suggestion, e.g. "optional for Sodium Extra". */
  describe?: (s: Suggestion) => string;
  onAdd: (ids: string[]) => void;
  onDismiss?: (s: Suggestion) => void;
  onDismissMany?: (ids: string[]) => void;
  busy?: boolean;
}) {
  const ids = suggestions.map((s) => s.projectId);
  const { picked, click, setAll, clear } = useTicks(ids);
  if (!suggestions.length) return null;
  const chosen = picked.size ? ids.filter((id) => picked.has(id)) : ids;
  const allTicked = picked.size === ids.length;
  return (
    <div className="stack" style={{ gap: 4 }}>
      <ul className="issue-list">
        {suggestions.map((s) => (
          <li key={s.projectId} className="issue issue--info">
            <label className="mc-check" title={s.summary}>
              <input type="checkbox" checked={picked.has(s.projectId)} onChange={() => {}} onClick={(e) => click(s.projectId, e)} aria-label={`Select ${s.name}`} />
            </label>
            <ModIcon url={s.iconUrl} label={s.name} size={28} />
            <span className="issue__msg tickable" title={s.summary} onMouseDown={(e) => e.shiftKey && e.preventDefault()} onClick={(e) => click(s.projectId, e)}>
              <strong>{s.name}</strong>{describe && <span className="muted"> · {describe(s)}</span>}
            </span>
            {onDismiss && <Button size="small" onClick={() => onDismiss(s)} aria-label={`Dismiss ${s.name}`} title="Don't suggest this again">✕</Button>}
          </li>
        ))}
      </ul>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <Button size="small" variant="primary" disabled={busy} onClick={() => { onAdd(chosen); clear(); }}>
          {busy ? "Adding…" : picked.size ? `Add selected (${picked.size})` : `Add all (${suggestions.length})`}
        </Button>
        {onDismissMany && (
          <Button size="small" disabled={busy} onClick={() => { onDismissMany(chosen); clear(); }} title="Hide these suggestions (Recheck can bring them back)">
            {picked.size ? `Dismiss selected (${picked.size})` : `Dismiss all (${suggestions.length})`}
          </Button>
        )}
        {suggestions.length > 1 && <Button size="small" onClick={() => setAll(!allTicked)}>{allTicked ? "Untick all" : "Tick all"}</Button>}
        {picked.size > 0 && !allTicked && <Button size="small" onClick={clear}>Clear</Button>}
        {suggestions.length > 1 && <span className="muted" style={{ fontSize: 12 }}>Shift+click ticks a range</span>}
      </div>
    </div>
  );
}
