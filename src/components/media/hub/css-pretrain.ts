// Rules here are scoped under `.md` and use the Mission tokens (--ink, --dim, --line, --now, ...).
// The shared classes (.tx, .pri, .sec, .lb, .po, .row, .trk, ...) live in css.ts; do not repeat them.
// Part 1: the Pretrain tab (.pt-*) and the Theater (.thr-*).
export const PRETRAIN_CSS = `
/* Line under the header */
.md .pt-line{display:flex;align-items:center;flex-wrap:wrap;gap:4px 12px}

/* The pick */
.md .pt-pick{display:flex;flex-wrap:wrap;gap:24px 40px;align-items:center}
.md .pt-pic{flex:1 1 380px;max-width:440px;min-width:0}
.md .pt-pic.pt-po{flex:0 0 200px}
.md .pt-text{flex:1 1 380px;min-width:0;display:flex;flex-direction:column;gap:16px}
.md .pt-clamp{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;overflow-wrap:anywhere}
.md .pt-meta{margin:0;font-size:13px;color:var(--ink2)}
.md .pt-dl{margin:0;display:grid;grid-template-columns:72px 1fr;gap:8px 12px;align-items:baseline}
.md .pt-dl dd{margin:0;font-size:13px;color:var(--ink2)}
.md .pt-text .tx[aria-pressed=true]{color:var(--ink)}

/* After that */
.md .pt-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 16px}
.md .pt-qs{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px}
.md .pt-two{display:flex;flex-direction:column;min-width:0}
.md .pt-top{object-position:top}
.md .pt-txt{padding:12px;overflow:hidden;font-size:13px;line-height:1.5;color:var(--ink2);display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:5;white-space:normal}
.md .pt-more{align-self:flex-start}

/* The Theater: the whole window, the feed's TheaterView on the dark ground */
@keyframes feedPulse{0%,100%{box-shadow:0 0 0 0 rgba(255,255,255,.35)}50%{box-shadow:0 0 0 7px rgba(255,255,255,0)}}
.md .thr{position:fixed;inset:0;z-index:50;overflow:auto;overscroll-behavior:contain;background:var(--bg);color:var(--ink);font:14px/1.5 var(--sans);outline:none}
.md .thr-bar{position:sticky;top:0;z-index:30;height:61px;display:flex;align-items:center;gap:16px;padding:0 32px;background:var(--bg);border-bottom:1px solid var(--line)}
.md .thr-from{flex:1 1 auto;min-width:0}
.md .thr-acts{display:flex;align-items:center;gap:16px;margin-left:auto;flex:none}
.md .thr-x{margin:0;align-self:center}
.md .thr-in{max-width:1500px;margin:0 auto;padding:24px 32px 56px;display:flex;flex-direction:column;gap:16px}
.md .thr-help{margin:0;display:flex;flex-wrap:wrap;gap:4px 16px;font-size:13px;color:var(--ink2)}
.md .thr-help kbd{display:inline-block;min-width:20px;padding:0 6px;border:1px solid var(--line2);border-radius:6px;font:500 11px/18px var(--mono);color:var(--ink);text-align:center}

/* The toast's Undo stays pressable while the Theater (a modal) is open. */
.md .toast{pointer-events:auto}

@media (max-width:640px){
.md .pt-pic.pt-po{flex:0 0 160px}
.md .thr-bar{padding:0 16px;gap:12px}
.md .thr-from,.md .thr-keys{display:none}
.md .thr-in{padding:16px 16px calc(40px + env(safe-area-inset-bottom))}
}
`;
