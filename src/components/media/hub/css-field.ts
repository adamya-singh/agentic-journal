// Rules here are scoped under `.md` and use the Mission tokens (--ink, --dim, --line, --now, ...).
// The shared classes (.tx, .pri, .sec, .lb, .po, .row, .trk, ...) live in css.ts; do not repeat them.
// The field (FindAdd: .fa*) and the foot line (NeedsYou: .ny*).
export const FIELD_CSS = `
.md .fa{position:relative;flex:0 1 360px;min-width:0}
.md .fa>.add{width:100%;height:auto;min-height:40px}
.md .fa textarea{flex:1;min-width:0;display:block;margin:0;padding:9px 0;font:inherit;line-height:20px;color:var(--ink);outline:none;border:0;background:transparent;resize:none;overflow:auto;white-space:pre;scrollbar-width:none}
.md .fa textarea::-webkit-scrollbar{display:none}
.md .fa-pic.c40{flex-basis:40px}
.md .fa-pan{position:fixed;z-index:30;width:min(440px,calc(100vw - 32px));max-height:640px;overflow:auto;overscroll-behavior:contain;padding:16px;border-radius:12px;background:var(--panel);border:1px solid var(--line2);box-shadow:0 20px 40px -20px rgba(0,0,0,.8);display:flex;flex-direction:column;gap:24px;font:14px/1.5 var(--sans);color:var(--ink);text-align:left}
.md .fa-row{display:flex;align-items:center;gap:12px;width:100%;min-height:48px;padding:8px 0;border-top:1px solid var(--line);text-align:left;color:var(--ink)}
.md .rows>.fa-row:first-child{border-top:0}
.md button.fa-row:hover:not(:disabled) .ti{text-decoration:underline;text-underline-offset:3px}
.md .fa-row>svg{flex:none;color:var(--dim)}
.md .fa-pic{flex:0 0 32px}
.md .fa-pic.wide{flex-basis:56px}
.md .fa-sub{padding-left:16px}
.md .fa-it{padding-top:16px;border-top:1px solid var(--line)}
.md .fa-hit{display:flex;align-items:center;gap:12px;min-width:0}
.md .fa-hit .ti:hover{text-decoration:underline;text-underline-offset:3px}
.md .fa-fs{margin:0;padding:0;border:0;display:flex;flex-direction:column;min-width:0}
.md .fa-cand{display:flex;align-items:center;gap:12px;min-height:40px;cursor:pointer;min-width:0}
.md .fa-cand+.fa-cand{border-top:1px solid var(--line)}
.md .fa-cand input,.md .fa-ck input{flex:none;margin:0;width:16px;height:16px;accent-color:var(--ink2)}
.md .fa-st[aria-checked=true]{border-color:var(--ink)}
.md .fa-ck{display:inline-flex;align-items:center;gap:8px;min-height:32px;font-size:14px;color:var(--ink);cursor:pointer}
.md .fa-hint{display:flex;align-items:center;height:40px;padding:0 12px;border-radius:12px;border:1px solid var(--line)}
.md .fa-hint:focus-within{border-color:var(--line2)}
.md .fa-hint input{flex:1;min-width:0;font:inherit;color:var(--ink);outline:none;border:0;background:transparent}
.md .fa-pulse{animation:mdPulse 1.4s ease-in-out infinite}
@keyframes mdPulse{0%,100%{opacity:.35}50%{opacity:1}}

.md .ny{display:inline-flex;align-items:center;flex-wrap:wrap;gap:4px 12px;min-width:0;max-width:100%}
.md .ny-say{display:inline-flex;align-items:baseline;gap:8px;min-width:0;color:var(--ink2)}
.md .ny-say>.dot{transform:translateY(-1px)}
.md .tx.ny{gap:8px}

@media (max-width:640px){
.md .fa{flex:1 1 100%}
.md .fa textarea{font-size:16px}
.md .fa-pan{left:16px;right:16px!important;width:auto}
}
`;
