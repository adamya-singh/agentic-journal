// The daily practice's own looks (LeetCode and TensorTonic alike): two sheets of the daily task's workspace, in daylight on the pane's
// paper. They are written in the experiments' vocabulary (.xw page, .xw-lab, .xw-b, .xw-chip, .xw-link, .xw-step,
// .xw-none, .xw-stale; .xo for the introduction), so EXPERIMENTS_CSS is on the page with this; what is new is here.
import { darkCss } from '@/lib/dark-css';

const DAYLIGHT_CSS = `
.lc{container:lc/inline-size;--lc-rule:rgba(34,19,10,.14);--lc-dim:#7a6656;--lc-wash:#efe5d8;--lc-card:#faf3ea;
  --lc-cols:minmax(0,1.6fr) minmax(150px,1.3fr) 66px minmax(56px,.7fr) 96px}
.xw .lc-stale{font:12px var(--mono);color:var(--lc-dim)}
.lc-k{font:600 10px var(--mono);letter-spacing:.09em;text-transform:uppercase;color:var(--lc-dim)}
.lc-row{align-items:center}
.lc .xw-b:disabled{opacity:.45;cursor:default}
.lc .xw-link:disabled{opacity:.45;cursor:default;text-decoration:none}

/* Today: the problem as one calm header. */
.lc-head{display:grid;gap:6px;padding-top:4px}
.lc-kick{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px}
.lc-diff{font:600 10.5px var(--mono);letter-spacing:.08em;text-transform:uppercase;border:1px solid currentColor;border-radius:5px;padding:1px 7px}
.lc-diff.easy{color:#2f7d4f}.lc-diff.medium{color:#9a6a08}.lc-diff.hard{color:#c2452d}
.lc-tool{font:600 10.5px var(--mono);letter-spacing:.04em;color:var(--lc-dim);background:var(--lc-wash);border:1px solid transparent;border-radius:5px;padding:1px 7px}
.xw .lc-title{margin:2px 0 0;font:400 36px/1.08 var(--serif);letter-spacing:-.01em;text-wrap:balance}
.lc-title .no{color:var(--lc-dim)}
.xw .lc-topic{font:12.5px var(--mono);color:var(--lc-dim)}
.lc-topic b{font:600 13.5px var(--sans);color:#22130a}
.xw .lc-why{font-size:15.5px;color:#4a382c}
.xw .lc-quiet{font-size:12.5px;color:var(--lc-dim)}

/* The ways in: the track's site in his own browser first and largest, then here, then the quiet ones. */
.lc-ways{display:flex;flex-wrap:wrap;align-items:center;gap:10px 12px;padding:4px 0 2px}
.lc-open{display:inline-flex;align-items:center;gap:9px;box-sizing:border-box;min-height:46px;padding:0 22px;border-radius:999px;background:#22130a;color:#fff6ec;font:500 15.5px var(--sans);text-decoration:none;box-shadow:0 10px 22px -12px rgba(34,19,10,.8)}
.lc-open .arrow{color:#ffc98a}
.lc-open:hover{background:#3a2112}
.lc-open:focus-visible{outline:2px solid var(--a,#c2551b);outline-offset:3px}
.lc .lc-b{min-height:46px;padding:0 20px;font-size:14.5px}
.lc-more{display:inline-flex;flex-wrap:wrap;align-items:center;gap:4px 18px;margin-left:6px}
.lc .lc-more .xw-link{font:13px var(--sans);color:var(--lc-dim)}
.lc .lc-more .xw-link:not(:disabled):hover{color:#22130a}
@media (prefers-reduced-motion:no-preference){.lc-open{transition:transform .15s ease,background .15s ease}.lc-open:hover{transform:translateY(-1px)}}

/* A learning card's item: where it comes from under the title, then the question itself, whole, set apart as the
   thing to do (it is what the problem's page is on a site). Its math scrolls sideways inside its block on a phone. */
.xw .lc-from{font-size:12.5px;color:var(--lc-dim)}
.xw section.lc-q{gap:8px;margin-top:4px;padding:16px 20px 18px;border:1px solid var(--lc-rule);border-left:3px solid var(--a,#c2551b);border-radius:12px;background:#fff;box-shadow:0 14px 30px -26px rgba(34,19,10,.5)}
.lc-q .xo,.lc-ansin .xo{max-width:none;margin:0;gap:12px;font-size:16px;line-height:1.6}
.lc-q .xo p,.lc-ansin .xo p{max-width:72ch}
.lc .katex{font-size:1.08em}
.lc .katex-display{margin:.3em 0;padding:4px 2px;overflow-x:auto;overflow-y:hidden;-webkit-overflow-scrolling:touch;scrollbar-width:thin}
.lc .katex-display>.katex{text-align:left}
.lc-q .xw-tw td,.lc-ansin .xw-tw td{font-family:var(--sans);font-size:14px;white-space:normal}
.lc-q .xw-tw th,.lc-ansin .xw-tw th{white-space:normal}
.lc-more.alone{margin-left:0}
.xw section.lc-ans{gap:12px;margin-top:6px}
.lc .lc-ansb{justify-self:start}
.lc-ansin{display:grid;gap:8px;padding:14px 18px 16px;border-radius:12px;background:var(--lc-card);border-left:3px solid #2f7d4f}
.lc-count{font:12px var(--mono);color:var(--lc-dim);margin-left:auto}
.lc-it{font-weight:500}

/* A learning card's map: its goal, deadline and readiness over the topics, and how OpenClaw weighted them. */
.lc-card{display:grid;gap:8px;padding:4px 0 10px;border-bottom:1px solid var(--lc-rule)}
.xw .lc-goal{font:400 19px/1.3 var(--serif);text-wrap:pretty}
.lc-due{font:600 11px var(--mono);letter-spacing:.03em;border-radius:999px;padding:2px 10px;background:var(--lc-wash);color:#5b4230}
.lc-due.near,.lc-due.today{background:#fde3cc;color:#9a3d0c}
.lc-due.past{color:var(--lc-dim)}
.lc-ready{display:inline-flex;align-items:center;gap:8px}
.lc-meter{display:inline-block;width:90px;height:6px;border-radius:3px;background:var(--lc-wash);overflow:hidden}
.lc-meter i{display:block;height:100%;border-radius:3px;background:var(--a,#c2551b)}
.xw .lc-basis{font-size:13.5px;color:#5b4230;max-width:78ch}
.lc-basis .lc-k{display:block;margin-bottom:2px}

/* How it went: at the foot of the sheet, always open. */
.xw section.lc-say{gap:14px;margin-top:18px;background:var(--lc-card);border-radius:14px;padding:16px 18px 18px}
.lc-seen{display:flex;align-items:center;gap:9px;font-size:14.5px}
.lc-seen::before{content:"";flex:none;width:8px;height:8px;border-radius:50%;background:#2f7d4f;box-shadow:0 0 0 3px rgba(47,125,79,.18)}
.lc-form{display:grid;grid-template-columns:minmax(0,1fr);gap:14px}
.lc-choices{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.lc-choice{display:grid;gap:3px;align-content:start;box-sizing:border-box;min-height:66px;padding:11px 14px;border:1px solid rgba(34,19,10,.22);border-radius:12px;background:#fff;color:#22130a;font:inherit;text-align:left;cursor:pointer}
.lc-choice b{display:flex;align-items:center;gap:8px;font:500 15.5px/1.25 var(--sans)}
.lc-choice i,.lc-out i{flex:none;width:9px;height:9px;border-radius:50%;background:var(--c)}
.lc-choice small{font-size:12.5px;line-height:1.35;color:var(--lc-dim)}
.lc-choice.alone,.lc-out.alone{--c:#2f7d4f}.lc-choice.hint,.lc-out.hint{--c:#c98a1a}.lc-choice.failed,.lc-out.failed{--c:#c2452d}
.lc-choice:hover{border-color:var(--c)}
.lc-choice:focus-visible{outline:2px solid var(--a,#c2551b);outline-offset:2px}
.lc-choice[aria-pressed=true]{background:#22130a;border-color:#22130a;color:#fff6ec;box-shadow:0 0 0 3px color-mix(in srgb,var(--c) 40%,transparent)}
.lc-choice[aria-pressed=true] small{color:rgba(255,246,236,.74)}
.lc-fields{display:flex;flex-wrap:wrap;align-items:center;gap:12px 24px}
.lc-mins{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.lc-mins .lc-k{margin-right:2px}
.lc input{box-sizing:border-box;min-width:0;min-height:36px;padding:6px 10px;border:1px solid rgba(34,19,10,.25);border-radius:9px;background:#fff;color:#22130a;font:14px var(--sans)}
.lc input:focus-visible{outline:2px solid var(--a,#c2551b);outline-offset:1px}
.lc-mins input{width:78px;font-family:var(--mono)}
.lc .lc-mins .xw-chip{min-width:42px;font-family:var(--mono)}
.lc .xw-chip[aria-pressed=true]{background:#22130a;border-color:#22130a;color:#fff6ec}
.lc-notef{flex:1 1 240px;display:flex;align-items:center;gap:8px;min-width:0}
.lc-notef input{flex:1;width:100%}
.lc-row .xw-dim{font-size:12.5px}
.lc-said{display:grid;gap:4px}
.lc-said p{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 14px;font-size:15.5px}
.xw .lc-said .lc-note{display:block;color:#4a382c;border-left:2px solid var(--lc-rule);padding-left:12px;font-size:14.5px}
.lc-out{display:inline-flex;align-items:center;gap:7px;font-weight:600}
.lc-min,.lc-by{font:12px var(--mono);color:var(--lc-dim)}
.lc-moves{list-style:none;margin:0;padding:0;display:grid;gap:3px;font:12.5px var(--mono);font-variant-numeric:tabular-nums}
.lc-moves li{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 10px}
.lc-moves .nm{font:13.5px var(--sans)}
.lc-moves b{font-weight:600}
.lc-moves b.up{color:#2f7d4f}.lc-moves b.down{color:#c2452d}
.lc-ok{display:inline-flex;align-items:center;gap:7px;font:500 13.5px var(--sans);color:#2f7d4f}
.lc-ok i{font-style:normal;font-weight:700}

/* The map: where practice pays most, then each topic by tier. */
.lc-lead{display:grid;gap:6px;padding-top:4px}
.xw .lc-best{font:400 26px/1.15 var(--serif);text-wrap:balance}
.lc-best b{font-weight:400;color:var(--a,#c2551b)}
.xw .lc-facts{display:flex;flex-wrap:wrap;gap:4px 20px;margin-top:2px;font:12px var(--mono);color:var(--lc-dim)}
.lc-facts b{font-weight:600;color:#22130a}
.lc-tier{display:grid;grid-template-columns:minmax(0,1fr);gap:2px;margin-top:6px}
.lc-tier>.xw-lab{padding:0 8px 4px}
.lc-map{list-style:none;margin:0;padding:0}
.lc-map>li{border-top:1px solid var(--lc-rule)}
.lc-map>li.today>*{box-shadow:inset 3px 0 0 var(--a,#c2551b)}
.lc-rowb{all:unset;box-sizing:border-box;width:100%;min-height:46px;padding:8px 8px 8px 11px;border-radius:9px;cursor:pointer}
.lc-cols,.lc-rowb{display:grid;grid-template-columns:var(--lc-cols);gap:4px 14px;align-items:center}
.lc-cols{padding:6px 8px 4px 11px;font:600 9.5px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--lc-dim)}
.lc-rowb:hover{background:rgba(255,255,255,.75)}
.lc-rowb:focus-visible{outline:2px solid var(--a,#c2551b);outline-offset:-2px}
.lc-rowb[aria-expanded=true]{background:var(--lc-card);border-radius:9px 9px 0 0}
.lc-name{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 8px;min-width:0}
.lc-name .nm{font:500 14.5px/1.3 var(--sans)}
.lc-name small{flex-basis:100%;font-size:12px;color:var(--lc-dim)}
.lc-tag{font:600 9.5px var(--mono);font-style:normal;letter-spacing:.08em;text-transform:uppercase;color:#fff;background:var(--a,#c2551b);border-radius:5px;padding:1px 6px}
.lc-score{display:flex;align-items:center;gap:10px;min-width:0}
.lc-score>b{width:30px;text-align:right;font:600 13px var(--mono);font-variant-numeric:tabular-nums}
.lc-bar{position:relative;flex:1;min-width:0;display:grid;grid-template-columns:repeat(10,minmax(0,1fr));gap:2px;height:10px}
.lc-bar>i{position:relative;overflow:hidden;border-radius:2px;background:var(--lc-wash)}
.lc-bar>i>b{position:absolute;top:0;bottom:0;left:0;background:var(--a,#c2551b)}
.lc-target{position:absolute;top:-4px;bottom:-4px;width:2px;margin-left:-1px;border-radius:1px;background:#22130a}
.lc-w,.lc-last{font:12px var(--mono);color:var(--lc-dim);white-space:nowrap}
.lc-pays{display:flex;align-items:center;gap:6px;min-width:0}
.lc-pays small{display:none;font:12px var(--mono);color:var(--lc-dim)}
.lc-pbar{flex:1;min-width:24px;height:6px;border-radius:3px;background:var(--lc-wash);overflow:hidden}
.lc-pbar i{display:block;height:100%;border-radius:3px;background:#a8541c}
.lc-detail{padding:2px 11px 14px;border-radius:0 0 9px 9px;background:var(--lc-card);font-size:14px}
.lc-detail .xw-step{padding-top:6px}
.lc-adj{display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px}
.lc-step{width:32px;height:32px;padding:0;border:1px solid rgba(34,19,10,.25);border-radius:50%;background:#fff;color:#22130a;font:16px/1 var(--mono);cursor:pointer}
.lc-step:hover:not(:disabled){border-color:var(--a,#c2551b)}
.lc-step:disabled{opacity:.35;cursor:default}
.lc-step:focus-visible{outline:2px solid var(--a,#c2551b);outline-offset:2px}
.lc-adj output{min-width:34px;text-align:center;font:600 15px var(--mono);font-variant-numeric:tabular-nums}
.lc-adj .xw-dim{font-size:12.5px}

/* Recent: each try with the moves it made; moves by OpenClaw or by hand between them. */
.lc-recent{list-style:none;margin:0;padding:0}
.lc-recent>li{display:grid;grid-template-columns:84px minmax(0,1fr);gap:2px 14px;padding:9px 0;border-top:1px solid var(--lc-rule)}
.lc-when{font:12px/1.9 var(--mono);color:var(--lc-dim)}
.xw .lc-what{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 12px}
.lc-what a{color:#22130a;font-weight:500;text-decoration-color:rgba(34,19,10,.3);text-underline-offset:3px}
.lc-what a:hover{text-decoration-color:currentColor}
.lc-what a:focus-visible{outline:2px solid var(--a,#c2551b);outline-offset:2px;border-radius:3px}
.lc-recent .lc-moves{margin-top:4px}
.xw .lc-whyc{margin-top:2px;font-size:13px;color:#5b4230}

/* His account on the site. */
.lc-user{display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px}
.lc-user input{flex:0 1 260px;font-family:var(--mono)}
.lc-sync{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;font-size:13.5px;color:#5b4230}

/* His plan on the site: one checkbox, and a line on what it means now. */
.lc-paid{display:inline-flex;align-items:center;gap:10px;justify-self:start;font-size:14.5px;color:#22130a;cursor:pointer}
.lc .lc-paid input{flex:none;width:18px;height:18px;min-height:0;margin:0;padding:0;accent-color:#22130a;color-scheme:light;cursor:pointer}
.lc .lc-paid input:disabled{cursor:default}
.lc .lc-paid input:disabled+span{opacity:.6}

/* A narrow column (the phone, or a pane squeezed between the brief and the chats). */
@container lc (max-width:560px){
  .xw .lc-title{font-size:28px}
  .xw .lc-best{font-size:22px}
  .lc-ways .lc-open{flex:1 1 auto;justify-content:center}
  .lc-more{flex-basis:100%;margin-left:0}
  .lc-choices{grid-template-columns:minmax(0,1fr)}
  .lc-choice{min-height:54px}
  .lc-cols{display:none}
  .lc-rowb{grid-template-columns:auto minmax(0,1fr) auto;gap:6px 14px}
  .lc-name,.lc-score{grid-column:1/-1}
  .lc-pays small{display:inline}
  .lc-recent>li{grid-template-columns:minmax(0,1fr)}
  .lc-when{line-height:1.4}
  .xw section.lc-say{padding:14px 14px 16px}
  .xw section.lc-q{padding:14px 14px 16px}
  .lc-ansin{padding:12px 14px 14px}
  .lc-count{flex-basis:100%;margin-left:0}
  .xw .lc-goal{font-size:19px}
}
/* On a phone every control is a thumb's size, and fields are 16px so the browser does not zoom into them. */
.cols-1 .lc .xw-b,.cols-1 .lc .xw-chip{min-height:44px;padding-left:16px;padding-right:16px}
.cols-1 .lc input{min-height:44px;font-size:16px}
.cols-1 .lc .lc-paid{min-height:44px}
.cols-1 .lc .lc-paid input{width:22px;height:22px;min-height:0}
.cols-1 .lc .lc-step{width:44px;height:44px}
.cols-1 .lc .xw-link{display:inline-block;padding:12px 0}
.cols-1 .lc .lc-rowb{min-height:52px}
.cols-1 .lc .xo-seg button{min-height:40px}
.cols-1 .lc .xo-step button{width:40px;height:40px}
/* The post's zoom bar sticks inside the workspace's scrolling box (TaskPane's .srw-work), whose padding (20px; 14px
   on a phone) would show a sliver of text above it. Stuck, it rises through that padding to the box's edge, and it
   is the surface's own paper (half white over the pane's light gradient), not plain white. */
.lc .xo-bar{top:-20px;background:#fefcfa}
.cols-1 .lc .xo-bar{top:-14px}
`;

// Dark like the rest of the workspace: the same rules with every colour turned over (lib/dark-css.ts). The zoom
// bar's paper is the surface's dark glass over the pane's night (#151311), which the turned-over light one misses.
export const PRACTICE_CSS = DAYLIGHT_CSS + darkCss(DAYLIGHT_CSS, { under: '.dark', only: /\.lc(?![a-z])/ })
  + '.dark .lc .xo-bar{background:#11100f}\n'
  // The plan's checkbox is the browser's own: drawn for the theme it is on, whatever the page around it says.
  + '.dark .lc .lc-paid input{color-scheme:dark}\n';
