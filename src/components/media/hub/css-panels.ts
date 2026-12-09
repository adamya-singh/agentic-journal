// Rules here are scoped under `.md` and use the Mission tokens (--ink, --dim, --line, --now, ...).
// The shared classes (.tx, .pri, .sec, .lb, .po, .row, .trk, ...) live in css.ts; do not repeat them.
// tp-: the title panel. tu-: "How it is tuned". sv-: services. ts-: the taste card. yt-: YouTube.
export const PANELS_CSS = `
.md .pri.full{width:100%}
.md .tp-head{display:flex;gap:16px;align-items:flex-end}
.md .tp-pic{flex:0 0 96px}
.md .tp-pic.wide{flex-basis:160px}
.md .tp-why{margin:0;display:grid;grid-template-columns:72px 1fr;gap:8px 12px;align-items:baseline}
.md .tp-why dd{margin:0;font-size:13px;color:var(--ink2)}
.md .tp-seas{border:0;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:8px 24px}
.md .tp-seas>p{flex:1 1 100%}
.md .tp-seas label{display:inline-flex;align-items:center;gap:8px;min-height:32px;font-size:14px}
.md .tp-seas input,.md .ts-check{width:16px;height:16px;accent-color:var(--ink2)}
.md .tp-yr{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:40px;border-top:1px solid var(--line)}
.md .tp-yl{font-size:14px;color:var(--ink)}
.md .tp-yv{display:inline-flex;align-items:center;flex-wrap:wrap;justify-content:flex-end;gap:4px 16px}

/* The sheet's own heading names it; the hosted intake's "From YouTube" would repeat it. */
.md .yt-host #youtube-heading{display:none}
.md .tu-clamp,.md .tu-clamp2{display:-webkit-box;-webkit-box-orient:vertical;overflow:hidden;-webkit-line-clamp:3}
.md .tu-clamp2{-webkit-line-clamp:2}
.md .tu-pre{margin:0;max-height:320px;overflow:auto;white-space:pre-wrap;font:13px/1.5 var(--sans);color:var(--ink2);border-left:1px solid var(--line2);padding-left:12px}
.md .tu-dl{margin:0}
.md .tu-dl>div{display:flex;align-items:baseline;gap:12px;padding:8px 0;border-top:1px solid var(--line)}
.md .tu-dl dt{flex:0 0 112px;font-size:13px;color:var(--dim)}
.md .tu-dl dd{flex:1;min-width:0;margin:0;font-size:13px;color:var(--ink2)}
.md .tu-wrap{white-space:normal}
.md .tu-src{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:41px;padding:4px 0;border-top:1px solid var(--line)}
.md .tu-src>span:first-child{min-width:0;font-size:13px;color:var(--ink2)}
.md .tu-hid{margin:0;padding:0;list-style:none}
.md .tu-hid li{display:flex;align-items:center;justify-content:space-between;gap:16px;padding-left:12px;font-size:13px;color:var(--ink2)}

.md .sv-rows .dot{margin-left:2px}
.md .sv-setup{margin:0;padding-left:20px;font-size:13px;color:var(--ink);list-style:disc}

.md .in{width:100%;min-width:0;font:inherit;font-size:14px;line-height:1.5;color:var(--ink);background:transparent;border:1px solid var(--line);border-radius:10px;padding:6px 12px;outline:none}
.md textarea.in{resize:vertical}
.md .in:focus{border-color:var(--line2)}
.md .ts-two{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr));gap:24px 40px}
.md .ts-list{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:12px}
.md .ts-mood,.md .ts-rule{display:flex;align-items:center;gap:8px}
.md .ts-mood .x,.md .ts-rule .x{margin:0;align-self:center}
.md .ts-name{flex:0 0 192px}
.md .ts-indent{padding-left:24px;gap:8px}
.md .ts-off{opacity:.4;filter:grayscale(1)}
.md .ts-cal{margin:0;padding:0;list-style:none}
.md .ts-ans{display:flex;flex-wrap:wrap;gap:0 12px}
.md .ts-ans .tb{font-size:13px}
.md ul.pgrid{list-style:none;margin:0;padding:0}

@media (max-width:640px){
.md .in{font-size:16px}
.md .ts-mood{flex-wrap:wrap}
.md .ts-name{flex:1 1 0}
.md .ts-mood .in:not(.ts-name){order:3;flex-basis:100%}
.md .ts-indent{padding-left:0}
.md .tp-pic{flex-basis:80px}
.md .tp-pic.wide{flex-basis:128px}
}
`;
