// Orphan config cleaner: compare a config folder (a Prism instance's, or a
// template's) with the mods installed in an instance, and move the entries no
// installed mod uses into a trash folder you can restore them from.
import { useEffect, useMemo, useState } from "react";
import { api, type AppError, type CleanEntry, type CleanView, type Template } from "../api";
import { Button, ErrorNotice, Modal, Notice, Select, Tooltip } from "../components/kit";
import { IS_MAC } from "../components/Shortcuts";
import { fmtBytes } from "./Templates";

const IS_WINDOWS = typeof navigator !== "undefined" && /Win/.test(navigator.platform);
const HIDDEN_FILES_HOW = IS_MAC
  ? "In Finder, press ⌘ ⇧ . (Command, Shift and the full stop) to show hidden files."
  : IS_WINDOWS
    ? "In File Explorer, choose View → Show → Hidden items."
    : "In most file managers, press Ctrl+H to show hidden files.";

function Row({ e, ticked, onTick }: { e: CleanEntry; ticked?: boolean; onTick?: (v: boolean) => void }) {
  const body = (
    <span className="grow">
      <strong>{e.name}{e.isDir ? "/" : ""}</strong>
      <span className="muted"> · {e.isDir ? `${e.files} file${e.files === 1 ? "" : "s"}, ` : ""}{fmtBytes(e.size)}</span>
      <span className="hit__meta" style={{ display: "block" }}>{e.reason}{e.owner ? `: ${e.owner}` : ""}</span>
    </span>
  );
  return (
    <li className="entry clean-row">
      {onTick ? <label className="mc-check grow"><input type="checkbox" checked={!!ticked} onChange={(x) => onTick(x.target.checked)} />{body}</label> : body}
    </li>
  );
}

export function ConfigCleanerDialog({ templateId, onClose, onChanged }: {
  /** Preselect cleaning this template's config folder (otherwise the instance's own). */
  templateId?: string;
  onClose: () => void;
  /** A template was cleaned (its files changed). */
  onChanged?: () => void;
}) {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [target, setTarget] = useState<string>(templateId ?? ""); // "" = the instance's own config folder
  const [view, setView] = useState<CleanView | null>(null);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState<{ moved: string[]; shownTo: string } | null>(null);

  useEffect(() => { api.listTemplates().then((l) => setTemplates(l.filter((t) => t.folders.includes("config") || t.files.some((f) => f.path.startsWith("config/")))), () => {}); }, []);

  const show = (v: CleanView) => {
    setView(v);
    setTicked(new Set(v.entries.filter((e) => e.verdict === "orphan").map((e) => e.name))); // only clear orphans start ticked
    setConfirming(false);
  };
  const run = async (fn: () => Promise<CleanView | null>) => {
    setBusy(true); setError(null);
    try { const v = await fn(); if (v) show(v); } catch (e) { setError(e as AppError); } finally { setBusy(false); }
  };

  const groups = useMemo(() => ({
    orphan: view?.entries.filter((e) => e.verdict === "orphan") ?? [],
    unsure: view?.entries.filter((e) => e.verdict === "unsure") ?? [],
    matched: view?.entries.filter((e) => e.verdict === "matched") ?? [],
  }), [view]);
  const tick = (name: string, v: boolean) => { const n = new Set(ticked); if (v) n.add(name); else n.delete(name); setTicked(n); setConfirming(false); };
  const picked = view?.entries.filter((e) => ticked.has(e.name)) ?? [];
  const forTemplate = view?.template != null;

  const trashNote = forTemplate
    ? <>Removed files are moved to the app's template trash (<code>{view!.shownTrash}/&lt;date&gt;/</code>) for easy recovery, and the template's version goes up.</>
    : <>Removed files are moved to <code>config/.modscape-trash/&lt;date&gt;/</code> for easy recovery. If you can't see it, be sure you have your OS's version of "Show Hidden Files" enabled!</>;

  return (
    <Modal title="Clean up configs" width={720} onClose={() => !busy && onClose()}>
      <div className="stack-lg">
        {!view && !done && (
          <>
            <p style={{ margin: 0 }}>
              Finds files and folders in <code>config/</code> that none of the installed mods use, for example ones left behind by mods you removed.
              It reads the mods' own jars for their ids, names and authors, and looks for each config's name inside them. You check the list, then the ones you tick are moved to a trash folder, never deleted.
            </p>
            <div className="row" style={{ gap: 8, alignItems: "center" }}>
              <span>Clean</span>
              <Select aria-label="Which config folder to clean" value={target} onChange={(e) => setTarget(e.target.value)}>
                <option value="">the instance's own config folder</option>
                {templates.map((t) => <option key={t.id} value={t.id}>the config folder of template "{t.name}"</option>)}
              </Select>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: 12 }}>
              {target ? "The template is checked against the mods of the instance you choose next." : "Close the game before cleaning: a running game writes its configs back."}
            </p>
            {error && <ErrorNotice error={error} />}
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button onClick={onClose}>Cancel</Button>
              <Button variant="primary" disabled={busy} onClick={() => run(() => api.configCleanPick(target || null))}>{busy ? "Checking…" : "Choose a Prism instance…"}</Button>
            </div>
          </>
        )}

        {view && !done && (
          <>
            <Notice tone={groups.orphan.length ? "warn" : "ok"}
              title={groups.orphan.length ? `${groups.orphan.length} of ${view.entries.length} entries look unused` : `All ${view.entries.length} entries belong to installed mods`}>
              <div className="muted" style={{ fontSize: 12 }}>
                {view.shownConfig}{forTemplate ? ` (template "${view.template}")` : ""}, checked against {view.modIds} mods and libraries in {view.jars} jars of {view.shownInstance}.
              </div>
              {view.notes.map((n, i) => <div key={i} className="muted" style={{ fontSize: 12 }}>{n}</div>)}
            </Notice>
            {groups.orphan.length > 0 && (
              <section className="stack" style={{ gap: 4 }}>
                <div className="pixel">Not used by any installed mod ({groups.orphan.length})</div>
                <ul className="entry-list clean-list">{groups.orphan.map((e) => <Row key={e.name} e={e} ticked={ticked.has(e.name)} onTick={(v) => tick(e.name, v)} />)}</ul>
              </section>
            )}
            {groups.unsure.length > 0 && (
              <section className="stack" style={{ gap: 4 }}>
                <div className="pixel">Not sure ({groups.unsure.length})</div>
                <p className="muted" style={{ margin: 0, fontSize: 12 }}>These resemble an installed mod, but not clearly. They're not ticked; tick any you know are left over.</p>
                <ul className="entry-list clean-list">{groups.unsure.map((e) => <Row key={e.name} e={e} ticked={ticked.has(e.name)} onTick={(v) => tick(e.name, v)} />)}</ul>
              </section>
            )}
            {groups.matched.length > 0 && (
              <details className="export-list">
                <summary>Used by installed mods ({groups.matched.length})</summary>
                <ul className="entry-list clean-list">{groups.matched.map((e) => <Row key={e.name} e={e} />)}</ul>
              </details>
            )}
            {error && <ErrorNotice error={error} />}
            {confirming && picked.length > 0 && (
              <Notice tone="warn" title={`Move ${picked.length} ${picked.length === 1 ? "entry" : "entries"} to the trash?`}>
                <div>{trashNote}</div>
                {!forTemplate && <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>{HIDDEN_FILES_HOW}</div>}
              </Notice>
            )}
            <div className="row" style={{ justifyContent: "space-between" }}>
              <Button disabled={busy} onClick={() => run(() => api.configCleanPlan(view.instance, view.template ? target || null : null))}>Check again</Button>
              <div className="row">
                <Button onClick={onClose} disabled={busy}>Close</Button>
                <Tooltip name="Where removed files go" lines={[trashNote, ...(forTemplate ? [] : [HIDDEN_FILES_HOW])]} placement="below">
                  <span className="sev-badge sev-badge--info" tabIndex={0} aria-label="Where removed files go">i</span>
                </Tooltip>
                {confirming ? (
                  <>
                    <Button onClick={() => setConfirming(false)} disabled={busy}>Cancel</Button>
                    <Button variant="danger" disabled={busy} onClick={async () => {
                      setBusy(true); setError(null);
                      try {
                        const r = await api.configCleanTrash(view.instance, view.template ? target || null : null, picked.map((e) => e.name));
                        setDone(r);
                        if (forTemplate) onChanged?.();
                      } catch (e) { setError(e as AppError); } finally { setBusy(false); }
                    }}>{busy ? "Moving…" : `Move ${picked.length} to the trash`}</Button>
                  </>
                ) : (
                  <Button variant="danger" disabled={picked.length === 0 || busy} onClick={() => setConfirming(true)}>
                    {picked.length ? `Remove ${picked.length}…` : "Nothing ticked"}
                  </Button>
                )}
              </div>
            </div>
          </>
        )}

        {done && (
          <>
            <Notice tone="ok" title={`Moved ${done.moved.length} ${done.moved.length === 1 ? "entry" : "entries"} to the trash`}>
              <div>They're in <code>{done.shownTo}</code>. To bring one back, move it from there into <code>config/</code> again.</div>
              {!forTemplate && <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>The folder's name starts with a dot, so it's hidden. {HIDDEN_FILES_HOW}</div>}
              <ul className="muted" style={{ fontSize: 12, margin: "6px 0 0" }}>{done.moved.map((m) => <li key={m}>{m}</li>)}</ul>
            </Notice>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button onClick={() => { setDone(null); run(() => api.configCleanPlan(view!.instance, view!.template ? target || null : null)); }}>Check again</Button>
              <Button variant="primary" onClick={onClose}>Done</Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
