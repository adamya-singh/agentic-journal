// Rules here are scoped under `.md` and use the Mission tokens (--ink, --dim, --line, --now, ...).
// The shared classes (.tx, .pri, .sec, .lb, .po, .row, .trk, ...) live in css.ts; do not repeat them.
// uw- is the Unwind tab, fs- the files sheet.
export const UNWIND_CSS = `
.md .uw-line{display:flex;align-items:center;flex-wrap:wrap;gap:4px 12px}
.md .uw-time{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 24px}
.md .uw-pick{display:flex;flex-wrap:wrap;align-items:center;gap:24px 40px}
.md .uw-po{flex:0 0 168px}
.md .uw-four{flex:0 1 280px;min-width:0;display:grid;grid-template-columns:1fr 1fr;gap:6px}
.md .uw-four .th{border-radius:8px}
.md .uw-body{flex:1 1 380px;min-width:0;display:flex;flex-direction:column;gap:16px}
.md .uw-meta{margin:0;font-size:13px;color:var(--ink2)}
.md .uw-trk{max-width:320px}
.md .uw-why{margin:0;display:grid;grid-template-columns:72px 1fr;gap:8px 12px;align-items:baseline}
.md .uw-why dd{margin:0;font-size:13px;color:var(--ink2);max-width:560px}
.md .uw-also{display:flex;flex-wrap:wrap;align-items:center;gap:0 16px;font-size:13px;color:var(--dim)}
.md .uw-tx{display:flex;flex-direction:column;min-width:0}
.md .fs-rel{font:12px/1.5 var(--mono);color:var(--ink)}
.md .fs-find{display:flex;align-items:center;gap:8px;height:40px;padding:0 4px 0 12px;border-radius:12px;border:1px solid var(--line)}
.md .fs-find:focus-within{border-color:var(--line2)}
.md .fs-find input{flex:1;min-width:0;font:inherit;color:var(--ink);outline:none;border:0;background:transparent}
@media (max-width:640px){
.md .uw-po{flex-basis:120px}
.md .uw-four{flex-basis:100%}
}
`;
