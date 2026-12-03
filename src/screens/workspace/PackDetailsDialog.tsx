// Rename the pack and give it a description (M22). The description shows on the Packs screen.
import { useState } from "react";
import { Button, Input, Modal } from "../../components/kit";
import type { Pack } from "../../model";

export function PackDetailsDialog({ pack, onSave, onClose }: {
  pack: Pack; onSave: (name: string, description: string) => void; onClose: () => void;
}) {
  const [name, setName] = useState(pack.name);
  const [desc, setDesc] = useState(pack.description ?? "");
  const clean = name.trim();
  const changed = clean !== pack.name || desc.trim() !== (pack.description ?? "").trim();
  const save = () => { if (clean) { onSave(clean, desc.trim()); onClose(); } };
  return (
    <Modal title="Pack details" width={560} onClose={onClose}>
      <form className="stack-lg" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <label className="stack" style={{ gap: 4 }}>
          <span className="pixel">Name</span>
          <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus aria-label="Pack name" maxLength={120} />
          {!clean && <span className="err" style={{ fontSize: 12 }}>The pack needs a name.</span>}
        </label>
        <label className="stack" style={{ gap: 4 }}>
          <span className="pixel">Description</span>
          <textarea className="mc-input" rows={4} value={desc} onChange={(e) => setDesc(e.target.value)} aria-label="Pack description" maxLength={2000}
            placeholder="What this pack is for, shown under its name on the Packs screen." />
          <span className="muted" style={{ fontSize: 12 }}>Shown on the Packs screen. For longer notes on builds, use the Notes button.</span>
        </label>
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" disabled={!clean || !changed}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}
