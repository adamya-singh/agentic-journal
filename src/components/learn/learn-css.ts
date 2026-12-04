// The Learn page's own looks: dawn paper, Instrument Serif headings, and cards drawn like the practice sheets'
// surfaces (white on cream, hairlines, the workspace's accent), not a new visual language. Dark like the rest of the
// app: the same rules with every colour turned over (lib/dark-css.ts). The overlay a card's workspace opens in
// (.lw) is on the sky's own dark glass in either theme, so it is left out of the turning.
import { darkCss } from '@/lib/dark-css';

const DAYLIGHT_CSS = `
.ln{--serif:var(--font-instrument-serif),'Instrument Serif',Georgia,serif;--sans:var(--font-geist-sans),Geist,system-ui,sans-serif;--mono:var(--font-geist-mono),'Geist Mono',ui-monospace,monospace;
  --ln-ink:#22130a;--ln-dim:#7a6656;--ln-rule:rgba(34,19,10,.12);--ln-wash:#efe5d8;--ln-a:#c2551b;
  min-height:calc(100svh - var(--app-header-h,48px));background:linear-gradient(180deg,#fbf7f1 0%,#f7efe4 100%);color:#22130a;font:14.5px/1.5 var(--sans);-webkit-font-smoothing:antialiased}
.ln *{box-sizing:border-box}
.ln-in{max-width:1320px;margin:0 auto;padding:28px max(16px,env(safe-area-inset-right,0px)) 64px max(16px,env(safe-area-inset-left,0px));display:grid;grid-template-columns:minmax(0,1fr);gap:22px}
.ln-in p{margin:0}
.ln-k{font:600 10px var(--mono);letter-spacing:.1em;text-transform:uppercase;color:#a8541c}
.ln-dim{color:#7a6656;font-size:13.5px}
.ln-err{color:#a3361a;font-size:13.5px}
.ln-link{border:0;background:none;padding:0;color:#7a6656;font:inherit;font-size:13px;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.ln-link:hover{color:#22130a}
.ln-in button:focus-visible,.ln-in textarea:focus-visible{outline:2px solid #c2551b;outline-offset:2px}
.ln-b{min-height:36px;padding:0 16px;border:1px solid rgba(34,19,10,.25);border-radius:999px;background:#fff;color:#22130a;font:500 13px var(--sans);cursor:pointer}
.ln-b:hover:not(:disabled){border-color:#c2551b}
.ln-b:disabled{opacity:.5;cursor:default}
.ln-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px}

/* Asking for a card: one field, one button, a line on what helps. */
.ln-ask{display:grid;gap:8px;max-width:760px}
.ln-about{font:400 19px/1.35 var(--serif);color:#4a382c;max-width:60ch;margin-bottom:6px}
.ln-q{font:400 30px/1.1 var(--serif);letter-spacing:-.01em;color:#22130a}
.ln-ask textarea{width:100%;min-height:84px;resize:vertical;padding:12px 14px;border:1px solid rgba(34,19,10,.22);border-radius:14px;background:#fff;color:#22130a;font:15px/1.5 var(--sans);box-shadow:0 12px 26px -24px rgba(34,19,10,.6)}
.ln-ask textarea::placeholder{color:#a8968a}
.ln-hint{font-size:13px;color:#7a6656}
.ln-go{min-height:44px;padding:0 22px;border:1px solid #22130a;border-radius:999px;background:#22130a;color:#fff6ec;font:500 14.5px var(--sans);cursor:pointer;box-shadow:0 10px 22px -12px rgba(34,19,10,.8)}
.ln-go:hover:not(:disabled){background:#3a2112}
.ln-go:disabled{opacity:.45;cursor:default;box-shadow:none}
.ln-warn{flex:1 1 280px;font-size:13px;color:#8a4a12;background:#fdecd8;border-radius:10px;padding:7px 12px}

/* The grid: about 340-420px a card, one column on a phone. */
.ln-grid{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr));gap:16px;align-items:start}
@media (min-width:1400px){.ln-grid{grid-template-columns:repeat(auto-fill,minmax(380px,1fr))}}
.ln-card{position:relative;display:grid;grid-template-columns:minmax(0,1fr);gap:10px;align-content:start;min-height:200px;padding:16px 18px 18px;border:1px solid rgba(34,19,10,.12);border-radius:16px;background:#fffdfa;box-shadow:0 1px 0 rgba(255,255,255,.9) inset,0 14px 30px -26px rgba(34,19,10,.55)}
.ln-card.ready:hover{border-color:rgba(194,85,27,.55)}
.ln-card.ready:has(.ln-open:focus-visible){outline:2px solid #c2551b;outline-offset:2px}
.ln-top{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;min-height:24px}
.ln-due{font:600 11px var(--mono);letter-spacing:.03em;border-radius:999px;padding:2px 10px;background:#efe5d8;color:#5b4230}
.ln-due.near,.ln-due.today{background:#fde3cc;color:#9a3d0c}
.ln-due.past{background:none;border:1px solid rgba(34,19,10,.18);color:#7a6656}
.ln-streak{font:12px var(--mono);color:#7a6656}
.ln-x{position:relative;z-index:2;margin-left:auto;min-height:28px;padding:0 4px;border:0;background:none;color:#a8968a;font:12px var(--sans);cursor:pointer}
.ln-x:hover{color:#a3361a;text-decoration:underline;text-underline-offset:3px}
.ln-name{margin:0;font:400 26px/1.1 var(--serif);letter-spacing:-.01em;text-wrap:balance;color:#22130a}
/* The whole card is one button: its name's, stretched over it. */
.ln-open{all:unset;cursor:pointer}
.ln-open::after{content:"";position:absolute;inset:0;z-index:1;border-radius:16px}
.ln-in .ln-open:focus-visible{outline:none}
.ln-goal{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;color:#4a382c;font-size:14px}
.ln-ready{display:flex;align-items:center;gap:10px;margin-top:2px}
.ln-meter{flex:1;max-width:220px;height:8px;border-radius:4px;background:#efe5d8;overflow:hidden}
.ln-meter i{display:block;height:100%;border-radius:4px;background:#c2551b}
.ln-ready b{font:600 15px var(--mono);font-variant-numeric:tabular-nums;color:#22130a}
.ln-ready small{font-size:12.5px;color:#7a6656}
.ln-solved{font:12.5px var(--mono);color:#5b4230;font-variant-numeric:tabular-nums}
.ln-next{display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px 10px;align-items:baseline;padding-top:10px;border-top:1px solid rgba(34,19,10,.12)}
.ln-next>span:last-child{display:grid;min-width:0}
.ln-next b{font-weight:500;color:#22130a;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ln-next small{font-size:12.5px;color:#7a6656}
.ln-weak{display:grid;gap:6px}
.ln-weak ul{list-style:none;margin:0;padding:0;display:grid;gap:5px}
.ln-weak li{display:grid;grid-template-columns:minmax(0,1fr) 84px auto;gap:10px;align-items:center;font-size:13px}
.ln-weak .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ln-bar{position:relative;height:6px;border-radius:3px;background:#efe5d8}
.ln-bar i{position:absolute;left:0;top:0;bottom:0;border-radius:3px;background:#a8541c}
.ln-bar .tg{position:absolute;top:-3px;bottom:-3px;width:2px;margin-left:-1px;border-radius:1px;background:#22130a}
.ln-weak .sc{min-width:62px;white-space:nowrap;font:12px var(--mono);color:#7a6656;text-align:right;font-variant-numeric:tabular-nums}
.ln-weak .sc b{font-weight:600;color:#22130a}

/* A card being built: what he asked, and what OpenClaw says it is doing. */
.ln-card:not(.ready){background:#fbf6ef;border-style:dashed;border-color:rgba(34,19,10,.2)}
.ln-asked{margin:0;padding:2px 0 2px 12px;border-left:2px solid rgba(34,19,10,.18);color:#4a382c;font:400 17px/1.35 var(--serif);display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}
.ln-card .ln-asked.lead{padding:0;border:0;color:#22130a;font-size:22px;line-height:1.2;-webkit-line-clamp:5}
.ln-state{display:grid;gap:8px;justify-items:start}
.ln-st{font-size:13.5px;color:#4a382c}
.ln-st b{font-weight:600;color:#22130a}
.ln-st small{font-size:12.5px;color:#7a6656}
.ln-state.live .ln-st i{display:inline-block;width:8px;height:8px;margin-right:8px;border-radius:50%;background:#c2551b;vertical-align:1px}
@media (prefers-reduced-motion:no-preference){.ln-state.live .ln-st i{animation:ln-breathe 2.4s ease-in-out infinite}}
@keyframes ln-breathe{50%{opacity:.3}}
.ln-state.bad .ln-why{font-size:13px;color:#a3361a}
.ln-notes{list-style:none;margin:0;padding:0;display:grid;gap:3px;font-size:12.5px;color:#7a6656}
.ln-notes li{position:relative;padding-left:14px}
.ln-notes li::before{content:"";position:absolute;left:2px;top:.6em;width:5px;height:5px;border-radius:50%;background:rgba(34,19,10,.25)}
.ln-notes li:last-child{color:#4a382c}
.ln-confirm{position:relative;z-index:2;display:grid;gap:8px;padding:10px 12px;border-radius:10px;background:#f6ece0;font-size:13px}

/* Questions OpenClaw asked him: above the card's notes (and the workspace's brief), each with its answers. */
.ln-due.needs{background:#22130a;color:#fff6ec}
.ln-qs{list-style:none;margin:0;padding:0;display:grid;gap:8px;position:relative;z-index:2}
.ln-qa{display:grid;gap:6px;padding:10px 12px;border:1px solid rgba(34,19,10,.14);border-radius:12px;background:#fff}
.ln-qa.blocking{border-color:rgba(194,85,27,.55);box-shadow:0 10px 22px -20px rgba(194,85,27,.9)}
.ln-qa p{margin:0}
.ln-qa-q{font:400 18px/1.3 var(--serif);color:#22130a}
.ln-qa-why{font-size:12.5px;color:#7a6656}
.ln-qa-opts{gap:6px}
.ln-qa-opts .ln-b{min-height:32px;padding:0 12px}
.ln-qa-own{display:flex;gap:6px;align-items:center}
.ln-qa-own input{flex:1;min-width:0;min-height:34px;padding:0 12px;border:1px solid rgba(34,19,10,.22);border-radius:999px;background:#fffdfa;color:#22130a;font:13.5px var(--sans)}
.ln-qa-own input::placeholder{color:#a8968a}
.ln-qa-own input:focus-visible,.ln-qa button:focus-visible{outline:2px solid #c2551b;outline-offset:2px}
.ln-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.lb .ln-qs{margin-top:4px}

/* A phone: one column, thumb-sized controls, 16px fields so the browser does not zoom into them. */
@media (max-width:699px){
  .ln-in{padding-top:18px;gap:18px}
  .ln-q{font-size:26px}
  .ln-ask textarea{font-size:16px}
  .ln-go{width:100%}
  .ln-b{min-height:44px}
  .ln-x{min-height:40px}
  .ln-card{padding:14px 16px 16px}
  .ln-name{font-size:24px}
  .ln-qa-own input{min-height:44px;font-size:16px}
}

/* A learning card in its workspace's brief. */
.lb{display:grid;gap:8px;color:#22130a}
.lb p{margin:0}
.lb-k{display:block;font:600 10px var(--mono);letter-spacing:.1em;text-transform:uppercase;color:#a8541c}
.lb-name{margin:0;font:400 26px/1.1 var(--serif);letter-spacing:-.01em;text-wrap:balance}
.lb-goal{font-size:14px;color:#4a382c}
.lb-facts{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px;font:12px var(--mono);color:#7a6656}
.lb-facts b{font-weight:600;color:#22130a}
.lb-due{font:600 11px var(--mono);border-radius:999px;padding:2px 10px;background:#efe5d8;color:#5b4230}
.lb-due.near,.lb-due.today{background:#fde3cc;color:#9a3d0c}
.lb-ready{display:inline-flex;align-items:center;gap:7px}
.lb-meter{display:inline-block;width:70px;height:6px;border-radius:3px;background:#efe5d8;overflow:hidden}
.lb-meter i{display:block;height:100%;background:#c2551b}
.lb-basis{margin-top:4px;font-size:13px;color:#5b4230}
.lb-src ul{margin:4px 0 0;padding:0 0 0 16px;font-size:13px;color:#4a382c}
`;

// The overlay a card's workspace opens in: the whole window, the pane on the sky's dark glass with a rim round it
// (a phone: the whole screen, Sunrise's .narrow>.sr-pane.full). The page under it is held still. Its selectors outweigh
// Sunrise's own (.sr-hero .sr-sky), which come later on the page.
const OVERLAY_CSS = `
html[data-lw-open],html[data-lw-open] body{overflow:hidden;overscroll-behavior:none}
.sr-hero.lw{position:static;background:none}
.sr-hero.lw>.lw-sky{position:fixed;inset:0;z-index:60;height:auto;overflow:hidden;background:rgba(5,7,13,.72);backdrop-filter:blur(4px)}
.sr-hero.lw>.lw-sky>.lw-pane{left:12px;top:12px;width:calc(100% - 24px);height:calc(100% - 24px);transition:opacity .3s ease}
`;

export const LEARN_CSS = DAYLIGHT_CSS + darkCss(DAYLIGHT_CSS, { under: '.dark', only: /\.(ln|lb)(?![a-z])/ }) + OVERLAY_CSS
  + '.dark .ln-ask textarea{color-scheme:dark}\n';
