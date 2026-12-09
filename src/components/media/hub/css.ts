// The Media page in the Mission theme (A4 "one page"). Every rule is scoped under .md.
// Colours carry meaning: amber (--now) only on something he must act on, cyan (--em) only on
// the one primary action and the focus ring, blue (--dl) only on a running download, green
// (--ok) only on a "fine" dot. Spacing comes from 4, 8, 12, 16, 24, 40, 56.
import { missionBase } from '../../mission/mission-css';
import { FIELD_CSS } from './css-field';
import { LIBRARY_CSS } from './css-library';
import { PANELS_CSS } from './css-panels';
import { PRETRAIN_CSS } from './css-pretrain';
import { UNWIND_CSS } from './css-unwind';

export const MEDIA_CSS =
  missionBase('md') +
  `
.md{--panel:#060d1a;--dl:var(--c-ml);--ok:var(--c-offer);--bad:var(--c-reject);--raised:rgba(120,190,255,.06)}
.md a{color:inherit;text-decoration:none}
.md img{border:0}
.md input::placeholder,.md textarea::placeholder{color:var(--dim)}
.md button:disabled,.md select:disabled,.md input:disabled{opacity:.45;cursor:not-allowed}
/* Portalled layers (panel, sheet, toast) carry "md md-layer" for the tokens but draw no panel. */
.md.md-layer{display:contents}

/* Page column inside the rounded Mission panel */
.md-col{max-width:960px;margin:0 auto;padding:56px 32px 72px;display:flex;flex-direction:column;gap:56px}
.md .hrow{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:16px 40px}
.md .sws{display:flex;align-items:baseline;flex-wrap:wrap;gap:24px}

/* Stacks: a flex column with one gap. Sections are .s16 (label, then list); groups are 56 apart. */
.md .s4,.md .s8,.md .s12,.md .s16,.md .s24,.md .s40,.md .s56{display:flex;flex-direction:column;min-width:0}
.md .s4{gap:4px}.md .s8{gap:8px}.md .s12{gap:12px}.md .s16{gap:16px}.md .s24{gap:24px}.md .s40{gap:40px}.md .s56{gap:56px}
.md .acts{display:flex;align-items:center;flex-wrap:wrap;gap:8px 16px}

/* Type */
.md .vh{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
.md .lb{margin:0;font:500 11px var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--dim)}
.md .hs{margin:0;font:400 30px/1.15 var(--serif);letter-spacing:-.01em;color:var(--ink)}
.md .hx{margin:0;font:400 44px/1 var(--serif);letter-spacing:-.01em;color:var(--ink)}
.md .ln{margin:0;font-size:13px;color:var(--dim)}
.md .note{margin:0;font-size:13px;color:var(--ink2)}
.md .t1{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.md .tn{font-variant-numeric:tabular-nums}

/* Buttons: one .pri per screen at most; everything else .tx or .sec */
.md .tx{display:inline-flex;align-items:center;gap:6px;min-height:32px;font-size:13px;color:var(--ink2);text-align:left}
.md .tx:hover:not(:disabled){color:var(--ink)}
.md .tx.now{color:var(--now)}
.md .pri{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:40px;padding:0 20px;border-radius:12px;background:var(--em);color:#021018;font-weight:600;font-size:14px;white-space:nowrap}
.md .sec{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:32px;padding:0 12px;border-radius:10px;border:1px solid var(--line2);font-size:13px;font-weight:500;color:var(--ink);white-space:nowrap}
.md .sec:hover:not(:disabled){border-color:var(--em)}
.md .x{display:inline-grid;place-items:center;width:32px;height:32px;margin:-4px -4px 0 0;color:var(--ink2);align-self:flex-end;flex:none}
.md .x:hover{color:var(--ink)}

/* The switch (page title) and text tabs */
.md .sw{font:400 30px/1.15 var(--serif);letter-spacing:-.01em;color:var(--dim)}
.md .sw:hover{color:var(--ink2)}
.md .sw[aria-selected=true]{color:var(--ink)}
.md .tbs{display:flex;flex-wrap:wrap;gap:4px 24px}
.md .tb{min-height:32px;font-size:14px;color:var(--dim)}
.md .tb:hover{color:var(--ink2)}
.md .tb[aria-selected=true]{color:var(--ink);box-shadow:inset 0 -1px 0 var(--ink)}

/* Pictures: radius 10, no borders, no shadows. A div.po / div.th is the empty placeholder. */
.md .po{display:block;width:100%;aspect-ratio:2/3;object-fit:cover;border-radius:10px;background:#0b1424}
.md .th{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:10px;background:#0b1424}

/* Items: the whole item is one button; title (.ti) underlines on hover */
.md .it{display:flex;flex-direction:column;gap:8px;min-width:0;width:100%;text-align:left}
.md .it:hover .ti,.md .rw:hover .ti{text-decoration:underline;text-underline-offset:3px}
.md .rw{display:flex;flex-direction:column;flex:1;min-width:0;text-align:left}
.md .ti{font-size:14px;color:var(--ink);max-width:100%}
.md .sub{font-size:13px;color:var(--dim);max-width:100%}
.md .pgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(112px,100%),1fr));gap:20px}
.md .tgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(260px,100%),1fr));gap:24px}

/* List rows, hairline above each */
.md .rows{display:flex;flex-direction:column}
.md .row{display:flex;align-items:center;gap:16px;padding:12px 0;border-top:1px solid var(--line)}
.md .row>.pic{flex:0 0 40px}

/* The field: the screen's one raised surface */
.md .add{flex:0 1 360px;min-width:0;display:flex;align-items:center;gap:8px;height:40px;padding:0 12px;border-radius:12px;background:var(--raised);border:1px solid var(--line)}
.md .add:focus-within{border-color:var(--line2)}
.md .add input{flex:1;min-width:0;font:inherit;color:var(--ink);outline:none;border:0;background:transparent}
.md .add svg{flex:none;color:var(--dim)}

/* Quiet select */
.md .qs{font:inherit;font-size:13px;color:var(--ink2);background:transparent;border:1px solid var(--line);border-radius:10px;height:32px;padding:0 8px}
.md .qs option{background:var(--panel);color:var(--ink)}

/* 2px track: storage and "decided" bars are --ink2, a running download is blue */
.md .trk{display:block;height:2px;border-radius:1px;background:var(--line);overflow:hidden}
.md .trk>span{display:block;height:2px;border-radius:1px;background:var(--ink2)}
.md .trk.dl>span{background:var(--dl)}

/* Dots and the amber "act on" label */
.md .dot{display:inline-block;width:6px;height:6px;border-radius:50%;flex:none;background:var(--dim)}
.md .dot.now{background:var(--now)}
.md .dot.ok{background:var(--ok)}
.md .dot.bad{background:var(--bad)}
.md .act{margin:0;display:flex;align-items:center;gap:8px;font:500 11px var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--now)}
.md .act::before{content:'';width:6px;height:6px;border-radius:50%;background:var(--now);flex:none}
.md .act-say{margin:0;max-width:640px;font-size:14px;color:var(--ink)}

/* Foot line ("Needs you") and the quiet error line */
.md .foot{display:flex;flex-wrap:wrap;align-items:center;gap:8px 40px;padding-top:16px;border-top:1px solid var(--line);font-size:13px;color:var(--ink2)}
.md .oops{display:flex;align-items:center;flex-wrap:wrap;gap:4px 12px;margin:0;font-size:13px;color:var(--ink2)}
.md .oops::before{content:'';width:6px;height:6px;border-radius:50%;background:var(--bad);flex:none}

/* Overlays (portalled to <body> inside .md.md-layer) */
.md .scrim{position:fixed;inset:0;z-index:40;background:rgba(2,5,11,.6)}
.md .side{position:fixed;top:0;right:0;bottom:0;z-index:40;width:min(420px,100%);background:var(--panel);border-left:1px solid var(--line);padding:24px;display:flex;flex-direction:column;gap:24px;overflow:auto;overscroll-behavior:contain;color:var(--ink);font:14px/1.5 var(--sans);outline:none}
.md .sheet{position:fixed;z-index:40;top:96px;left:50%;transform:translateX(-50%);width:min(640px,calc(100% - 32px));max-height:calc(100dvh - 128px);overflow:auto;overscroll-behavior:contain;background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:32px;display:flex;flex-direction:column;gap:24px;color:var(--ink);font:14px/1.5 var(--sans);outline:none}
.md .sheet.wide{width:min(960px,calc(100% - 32px))}
.md .scrim[data-state=open]{animation:mdFade .16s ease-out}
.md .side[data-state=open]{animation:mdSide .2s ease-out}
.md .sheet[data-state=open]{animation:mdFade .16s ease-out}
@keyframes mdFade{from{opacity:0}to{opacity:1}}
@keyframes mdSide{from{transform:translateX(24px);opacity:0}to{transform:none;opacity:1}}

/* Toast: one line, bottom centre, above every overlay */
.md .toast{position:fixed;z-index:70;left:50%;bottom:24px;transform:translateX(-50%);max-width:calc(100% - 32px);display:flex;align-items:center;gap:16px;padding:8px 8px 8px 16px;border-radius:12px;background:var(--panel);border:1px solid var(--line2);font:13px/1.5 var(--sans);color:var(--ink);box-shadow:0 20px 40px -20px rgba(0,0,0,.8)}
.md .toast>span{min-width:0}

@media (max-width:640px){
.md-col{padding:24px 16px}
.md .add{flex:1 1 100%}
.md input,.md select,.md textarea,.md .qs{font-size:16px}
.md .hx{font-size:36px}
.md .side{width:100%;border-left:0;padding:16px 16px calc(24px + env(safe-area-inset-bottom))}
.md .sheet{top:auto;bottom:0;left:0;transform:none;width:100%;max-height:calc(100dvh - 24px);border-radius:16px 16px 0 0;border-width:1px 0 0;padding:24px 16px calc(24px + env(safe-area-inset-bottom))}
.md .sheet.wide{width:100%}
.md .toast{bottom:calc(16px + env(safe-area-inset-bottom))}
}
@media (prefers-reduced-motion:reduce){
.md *,.md *::before,.md *::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}
}
` +
  PRETRAIN_CSS +
  UNWIND_CSS +
  LIBRARY_CSS +
  PANELS_CSS +
  FIELD_CSS;
