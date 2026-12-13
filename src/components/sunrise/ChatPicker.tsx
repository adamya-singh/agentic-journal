'use client';

// Managing the list of chats in a workspace: rename a chat in place, pin it to the top, delete it (with Undo for a
// few seconds), and the list laid out as Pinned, then by day (lib/chat-picker.ts). The tools on a row stay quiet
// until the row is pointed at or has the focus; on a phone they are always there.
import React from 'react';

export const PICKER_CSS = `
.srk-grp{flex:none;margin:6px 2px -2px;font:500 9.5px var(--mono);letter-spacing:.12em;text-transform:uppercase;color:#8a6a52}
.srk-grp:first-child{margin-top:0}
.srk-tools{position:absolute;z-index:2;right:8px;bottom:6px;display:flex;align-items:center;gap:2px;padding:1px;border-radius:999px;background:rgba(255,255,255,.92);opacity:0;pointer-events:none;transition:opacity .12s ease}
.srk-row:hover>.srk-tools,.srk-row:focus-within>.srk-tools,.srk-tools.on{opacity:1;pointer-events:auto}
.srp .srk-tool{display:inline-grid;place-items:center;width:26px;height:24px;border:0;border-radius:999px;background:none;color:#8a6a52;cursor:pointer;padding:0}
.srp .srk-tool:hover{color:#22130a;background:rgba(120,70,30,.09)}
.srp .srk-tool.pinned{color:var(--a)}
.srp .srk-tool:disabled{opacity:.4;cursor:default}
.srk-tool:focus-visible{outline:2px solid var(--a);outline-offset:1px}
.srk-row .t .srk-pinmark{flex:none;align-self:center;color:var(--a);display:inline-flex}
.srk-rename{display:grid;grid-template-columns:minmax(0,1fr);gap:4px;min-width:0}
.srp .srk-rename input{width:100%;box-sizing:border-box;padding:4px 8px;margin:-4px -8px 0;border-radius:8px;border:1px solid var(--a);background:#fff;color:#22130a;font:600 13.5px/1.3 var(--sans);outline:0;box-shadow:0 0 0 3px color-mix(in srgb,var(--a) 20%,transparent)}
.srk-rename small{font:10.5px var(--mono);color:#8a6a52}
.srk-arow>.srk-rename{grid-column:2}
.srk-gone{flex:none;display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px;padding:9px 12px;border-radius:12px;border:1px dashed color-mix(in srgb,var(--a) 45%,transparent);font-size:12.5px;line-height:1.4;color:#4a2a14}
.srk-gone span{flex:1;min-width:160px}
.srp .srk-gone button{flex:none;font:600 12.5px var(--sans);color:#4a2a14;background:rgba(255,255,255,.75);border:1px solid color-mix(in srgb,var(--a) 30%,transparent);border-radius:999px;padding:3px 12px;cursor:pointer}
.srp .srk-gone button:hover{border-color:var(--a);background:#fff}
.srk-gone button:focus-visible{outline:2px solid var(--a);outline-offset:2px}
.cols-1 .srk-tools{opacity:1;pointer-events:auto;right:6px;bottom:4px;background:none}
.srp.cols-1 .srk-tool{width:36px;height:34px}
.cols-1 .srk-row{padding-bottom:12px}
.cols-1 .srk-row .srk-meta{padding-right:116px}
.srp.cols-1 .srk-rename input{font-size:16px;padding:8px 10px}
.srp.cols-1 .srk-gone button{min-height:40px;padding:0 16px}
`;

const Icon = ({ d }: { d: string }) => (
  <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d={d} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
const PENCIL = 'M10.8 2.7l2.5 2.5-7.6 7.6-3.1.6.6-3.1z M9.4 4.1l2.5 2.5';
const PIN = 'M6 2.5h4 M7 2.5v4L4.8 9h6.4L9 6.5v-4 M8 9v4.5';
const BIN = 'M3 4.5h10 M6.5 4.5V3h3v1.5 M4.5 4.5l.6 8.5h5.8l.6-8.5';

export function PinMark() {
  return <span className="srk-pinmark" title="Pinned"><Icon d={PIN} /></span>;
}

/** Rename, pin and delete on one row of the list. */
export function RowTools({ name, pinned, working, onRename, onPin, onDelete }: {
  name: string; pinned: boolean; working: boolean;
  onRename: () => void; onPin: () => void; onDelete: () => void;
}) {
  return (
    <span className="srk-tools">
      <button type="button" className="srk-tool" onClick={onRename} aria-label={`Rename “${name}”`} title="Rename"><Icon d={PENCIL} /></button>
      <button type="button" className={`srk-tool${pinned ? ' pinned' : ''}`} onClick={onPin} aria-pressed={pinned} aria-label={`${pinned ? 'Unpin' : 'Pin'} “${name}”`} title={pinned ? 'Unpin' : 'Pin to the top'}><Icon d={PIN} /></button>
      <button type="button" className="srk-tool" onClick={onDelete} disabled={working} aria-label={`Delete “${name}”`} title={working ? 'It is working: stop it, or wait for it, before you delete it' : 'Delete'}><Icon d={BIN} /></button>
    </span>
  );
}

/** The title as a field: Enter keeps the new name, Esc leaves it as it was. */
export function RenameField({ title, onSave, onCancel }: { title: string; onSave: (title: string) => void; onCancel: () => void }) {
  const [value, setValue] = React.useState(title);
  const done = React.useRef(false);
  const ref = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    const next = value.replace(/\s+/g, ' ').trim();
    if (save && next && next !== title) onSave(next); else onCancel();
  };
  return (
    <span className="srk-rename">
      <input ref={ref} value={value} maxLength={80} aria-label="The chat’s name"
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') { e.preventDefault(); finish(true); }
          if (e.key === 'Escape') { e.preventDefault(); finish(false); }
        }}
        onKeyUp={(e) => e.stopPropagation()}
        onBlur={() => finish(true)} />
      <small>Enter to keep · Esc to cancel</small>
    </span>
  );
}

/** A chat he just deleted: gone from the list, back with Undo for a few seconds. */
export function DeletedLine({ title, agent, onUndo }: { title: string; agent: string; onUndo: () => void }) {
  return (
    <div className="srk-gone" role="status">
      <span>Deleted “{title}” from this list. The {agent} session itself stays in {agent}.</span>
      <button type="button" onClick={onUndo}>Undo</button>
    </div>
  );
}
