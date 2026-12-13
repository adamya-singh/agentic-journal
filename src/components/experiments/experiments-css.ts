// The Experiments page's own looks: the workspace an experiment opens into (cream, as a card to decide is on
// Sunrise) and the history under the horizon (the ground going down into the dark, one line per direction).
import { darkCss } from '@/lib/dark-css';

export const HUES = ['#f2b441', '#4cc3d9', '#ee6f8c', '#9d8cf7', '#57c78a', '#6aa6f8', '#f5804f', '#d58be8', '#b7c94a', '#a3aec6'] as const;
export const STATUS_COLOURS = { worked: '#3f9f6c', failed: '#d5484f', mixed: '#c98a12', finding: '#3f7fd6', running: '#7b8499', ready: '#c77d3a', planned: '#9b8fc4' } as const;

// One chart (chart-engine.ts), apart from the rest so a page that is not the Experiments page can draw one too (the
// Status page's hardware chart): CHART_CSS is all a chart needs, under a parent that sets --sans and --mono.
const CHART_DAYLIGHT_CSS = `/* One chart of the band (chart-engine.ts, chart-view.ts): a title, the line that says why it is drawn this way, the key,
   the plot on a canvas and its caption. Its choices stay folded behind "Adjust". The canvas reads its colours from the
   --xc- tokens on the chart's root. */
.xc{margin:0;display:grid;grid-template-columns:minmax(0,1fr);gap:10px;min-width:0;color:var(--xc-ink);
  --xc-bg:#ffffff;--xc-ink:#22130a;--xc-dim:#8a7767;--xc-rule:rgba(34,19,10,.10);--xc-wash:#f6f1ea;--xc-accent:#a8541c;
  --xc-other:#b9b3ab;--xc-tip:#fffdfa;--xc-focus:#c2551b;
  --xc-s1:#257de0;--xc-s2:#f47230;--xc-s3:#00b894;--xc-s4:#f2a600;--xc-s5:#ee7fac;--xc-s6:#008a17;--xc-s7:#6a4ce2;--xc-s8:#ec4647}
.xc [hidden]{display:none!important}
.xc-head{display:flex;flex-wrap:wrap;gap:4px 14px;align-items:baseline}
.xc-head h5{margin:0;font:600 16px/1.3 var(--sans);color:var(--xc-ink)}
.xc-head small{font:12px var(--sans);color:var(--xc-dim)}
.xc-right{margin-left:auto;display:flex;gap:16px}
.xc-pick{display:flex;flex-wrap:wrap;gap:2px 12px;align-items:baseline}
.xc-pick button,.xc-link{all:unset;cursor:pointer;font:500 13px var(--sans);color:var(--xc-dim);padding:2px 0;border-bottom:1.5px solid transparent}
.xc-pick button:hover,.xc-link:hover{color:var(--xc-ink)}
.xc-pick button[aria-pressed="true"]{color:var(--xc-ink);border-bottom-color:var(--xc-ink)}
.xc-pick button:focus-visible,.xc-link:focus-visible,.xc-key button:focus-visible{outline:2px solid var(--xc-focus);outline-offset:3px;border-radius:3px}
.xc-adjust{display:flex;flex-wrap:wrap;gap:8px 26px;align-items:center;padding:10px 12px;border-radius:10px;background:var(--xc-wash)}
.xc-group{display:flex;flex-wrap:wrap;gap:2px 12px;align-items:baseline}
.xc-group>span{font:12px var(--sans);color:var(--xc-dim)}
.xc-adjust input[type=range]{width:96px;accent-color:var(--xc-accent);vertical-align:middle}
.xc-key{display:flex;flex-wrap:wrap;gap:2px 16px;font:12.5px var(--sans);color:var(--xc-dim);min-height:19px}
.xc-key button{all:unset;cursor:pointer;display:inline-flex;align-items:center;gap:6px;color:var(--xc-ink)}
.xc-key button i{flex:none;width:8px;height:8px;border-radius:50%;background:var(--c)}
.xc-key button i.dash{width:16px;height:0;border-radius:0;background:none;border-top:2px dashed var(--xc-ink)}
.xc-key button.off{color:var(--xc-dim);text-decoration:line-through}
.xc-key button.off i{background:none;box-shadow:inset 0 0 0 1.5px var(--c)}
.xc-plot{position:relative;border-radius:6px;outline:0}
.xc-plot:focus-visible{box-shadow:0 0 0 2px var(--xc-focus)}
.xc-plot canvas{display:block;width:100%;touch-action:pan-y;cursor:crosshair}
.xc-plot.grab canvas{cursor:grabbing}
.xc-tip{position:absolute;z-index:3;pointer-events:none;min-width:140px;max-width:280px;background:var(--xc-tip);border:1px solid var(--xc-rule);border-radius:9px;padding:7px 10px;box-shadow:0 8px 24px rgba(0,0,0,.14);font:12px var(--sans);color:var(--xc-dim)}
.xc-at{font:500 11px var(--mono);margin-bottom:4px}
.xc-row{display:grid;grid-template-columns:8px minmax(0,1fr) auto;gap:8px;align-items:center}
.xc-row i{width:8px;height:8px;border-radius:50%;background:var(--c)}
.xc-row i.dash{height:0;border-radius:0;background:none;border-top:2px dashed var(--xc-ink)}
.xc-row span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.xc-row b{font:500 12px var(--mono);color:var(--xc-ink);font-variant-numeric:tabular-nums}
.xc-row.near span{color:var(--xc-ink);font-weight:600}
.xc-row i.sq{border-radius:2px}
.xc-at.xc-more{margin:6px 0 4px;padding-top:6px;border-top:1px solid var(--xc-rule)}
.xc-toast{position:absolute;left:50%;top:10px;transform:translateX(-50%);z-index:4;pointer-events:none;background:var(--xc-ink);color:var(--xc-bg);font:500 12px var(--sans);border-radius:999px;padding:5px 12px;opacity:0;transition:opacity .2s}
.xc-toast.on{opacity:.9}
.xc .xc-why{margin:-4px 0 0;font-size:12.5px;line-height:1.45;color:var(--xc-dim);max-width:72ch}
.xc .xc-why::before{content:'Why  ';font-weight:500;color:var(--xc-ink);white-space:pre}
.xc-flat{display:flex;flex-wrap:wrap;gap:6px 36px;align-items:baseline;padding:4px 0 2px}
.xc-flat div{display:flex;gap:8px;align-items:baseline}
.xc-flat b{font:500 30px/1.1 var(--sans);font-variant-numeric:tabular-nums;color:var(--xc-ink)}
.xc-flat span{font-size:13px;color:var(--xc-dim)}
.xc-flat .ref b{font-size:16px;color:var(--xc-dim)}
.xc figcaption{font-size:13.5px;line-height:1.5;color:var(--xc-dim);max-width:68ch}
@media (prefers-reduced-motion:reduce){.xc-toast{transition:none}}
/* End of the chart's block. */
`;
const CHART_DARK_CSS = `.dark .xc{--xc-bg:#11100f;--xc-ink:#ddc7bb;--xc-dim:#9c8d7f;--xc-rule:rgba(241,235,226,.11);--xc-wash:#221d19;--xc-accent:#e9a06a;
  --xc-other:#7a7269;--xc-tip:#221d19;--xc-focus:#ffb37a;
  --xc-s1:#338ced;--xc-s2:#e76624;--xc-s3:#00a888;--xc-s4:#d28e05;--xc-s5:#e24d8b;--xc-s6:#0aac23;--xc-s7:#9887ef;--xc-s8:#eb6263}
`;
export const CHART_CSS = CHART_DAYLIGHT_CSS + CHART_DARK_CSS;

const DAYLIGHT_CSS = `
/* A 3D picture is always on a dark stage, as a frame of video is. */
.art.look-scene,.xp-stage,.xh-pic{position:relative;overflow:hidden;background:radial-gradient(120% 100% at 50% 35%,#161c2c,#06080d 75%)}
.art.look-scene canvas,.xp-stage canvas,.xh-pic canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
.shape.full .p-media .art.look-scene{height:150px}
/* A tile's words stay inside it: the picture takes its share first. */
.s-tile.sm .cap{overflow:hidden}
.s-tile.sm .cap>*{min-width:0;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

.xs-add{display:inline-flex;align-items:center;gap:7px;float:right;font:500 13px var(--sans);color:#f3efe7;background:rgba(10,14,24,.55);border:1px solid rgba(255,255,255,.2);border-radius:999px;padding:7px 14px;cursor:pointer;backdrop-filter:blur(6px)}
.xs-add:hover,.xs-add:focus-visible{border-color:#ffd2a8;outline:none}
/* A new result on the sky: a small light at the corner of its form, until he marks it reviewed. */
.sr-sky .thing[data-fresh]::after{content:'';position:absolute;top:-3px;right:-3px;width:9px;height:9px;border-radius:50%;background:#ffd2a8;box-shadow:0 0 0 3px rgba(255,210,168,.22),0 0 14px 2px rgba(255,170,90,.75);pointer-events:none}
.sr-sky .thing:is(.opened,.gone)[data-fresh]::after{display:none}
.sr-sky .thing.hook[data-fresh]::after{top:8px;right:8px}
@media (prefers-reduced-motion:no-preference){.sr-sky .thing[data-fresh]::after{animation:xs-fresh 2.6s ease-in-out infinite}}
@keyframes xs-fresh{50%{box-shadow:0 0 0 5px rgba(255,210,168,.1),0 0 18px 4px rgba(255,170,90,.5)}}
/* The Planned box: under "+ Experiment", on the sky's own dark glass in both themes. */
.xb{float:right;clear:both;box-sizing:border-box;width:min(100%,280px);margin-top:10px;color:#f3efe7;background:rgba(10,14,24,.62);border:1px solid rgba(255,255,255,.16);border-radius:12px;backdrop-filter:blur(6px);font:12.5px/1.3 var(--sans);overflow:hidden}
.xb-head{display:flex;align-items:center;gap:8px;box-sizing:border-box;width:100%;padding:9px 12px 6px;border:0;background:none;color:#e9dcc6;font:600 10.5px var(--mono);letter-spacing:.09em;text-transform:uppercase;text-align:left;cursor:pointer}
.xb-head i{flex:none;width:5px;height:5px;margin:0 3px 0 auto;border:solid #a9b4c4;border-width:0 1.5px 1.5px 0;transform:rotate(-45deg)}
.xb-list{list-style:none;margin:0;padding:0 4px 5px}
.xb-row{display:flex;align-items:baseline;gap:8px;box-sizing:border-box;width:100%;min-width:0;padding:4px 8px;border:0;border-radius:7px;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
.xb-row b{flex:none;font:600 11.5px var(--mono);color:#b9aee0}
.xb-q{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.xb-pn{flex:none;font:500 10.5px var(--mono);letter-spacing:.04em;color:#a9b4c4}
.xb-row em{flex:none;font:10.5px var(--mono);font-style:normal;color:#ffd2a8}
.xb-more{display:block;box-sizing:border-box;width:100%;margin-top:-3px;padding:2px 12px 8px;border:0;background:none;color:#a9b4c4;font:11.5px var(--sans);text-align:left;cursor:pointer}
.xb-row:hover,.xb-head:hover,.xb-more:hover{color:#fff}
.xb-row:hover{background:rgba(255,255,255,.08)}
.xb :is(.xb-head,.xb-row,.xb-more):focus-visible{outline:2px solid #ffd2a8;outline-offset:-2px;border-radius:7px}
/* A phone: the box is a chip beside "+ Experiment"; pressed, it opens the Planned workspace. */
.narrow .xb{float:left;clear:none;width:auto;margin-top:0;border:0;background:none;backdrop-filter:none;overflow:visible}
.narrow .xb-head{width:auto;padding:9px 13px;border:1px solid rgba(255,255,255,.2);border-radius:999px;background:rgba(10,14,24,.55);backdrop-filter:blur(6px)}
.narrow .xb-head i{margin-left:2px}
.narrow .xb :is(.xb-list,.xb-more){display:none}
.narrow .xb-row{padding:11px 10px;font-size:13.5px}
/* The New results box, above it: the same glass, lit. */
.xb.xb-new{border-color:rgba(255,210,168,.5)}
.xb-new .xb-head{color:#ffd2a8;cursor:pointer}
.xb-new .xb-head::before{content:'';flex:none;width:7px;height:7px;border-radius:50%;background:#ffd2a8;box-shadow:0 0 10px 1px rgba(255,170,90,.8)}
.xb-new .xb-row b{color:#ffd2a8}
.narrow .xb.xb-new{margin-right:8px}
.narrow .xb-new .xb-head{border-color:rgba(255,210,168,.5)}
/* The project switch, at the top-left of the sky above the headline, in the sky's own pills (.sr-ctl). The showing
   project is lit as a pressed .sr-ctl pill is ("Locked in"). It never reaches the controls at the top centre
   (--xs-room, measured by ExperimentsView): past its room it scrolls sideways inside itself. */
.xs-proj{position:absolute;left:3%;top:9px;z-index:9;display:flex;gap:6px;align-items:center;box-sizing:border-box;max-width:min(36%,calc(97% - 340px),var(--xs-room,calc(47% - 172px)));padding:3px;overflow-x:auto;overflow-y:hidden;overscroll-behavior-x:contain;scrollbar-width:none;touch-action:pan-x}
.xs-proj::-webkit-scrollbar{display:none}
.xs-proj button{flex:none;display:inline-flex;align-items:center;gap:6px;border:1px solid rgba(255,255,255,.2);background:rgba(10,14,24,.5);color:rgba(243,239,231,.78);border-radius:999px;padding:4px 12px;font:500 11px var(--mono);cursor:pointer;white-space:nowrap;transition:border-color .15s ease,color .15s ease,background .15s ease}
.xs-proj button:hover,.xs-proj button:focus-visible{border-color:#ffd2a8;color:#fff}
.xs-proj button:focus-visible{outline:2px solid #ffd2a8;outline-offset:1px}
.xs-proj button[aria-pressed=true]{background:#ffd2a8;border-color:#ffd2a8;color:#1b0d05}
.xs-proj small{font:500 10px var(--mono);opacity:.6}
.xs-proj .xs-wait{display:inline-flex;align-items:center;gap:5px;color:#ffd2a8}
.xs-proj .xs-wait i{flex:none;width:7px;height:7px;border-radius:50%;background:#ffd2a8;box-shadow:0 0 0 2px rgba(255,210,168,.22),0 0 10px 2px rgba(255,170,90,.75)}
.xs-proj .xs-more{background:none;border-color:rgba(255,255,255,.13);color:rgba(243,239,231,.55)}
.xs-proj input{flex:none;width:190px;box-sizing:border-box;font:500 11px var(--mono);color:#f3efe7;background:rgba(10,14,24,.75);border:1px solid #ffd2a8;border-radius:999px;padding:4px 12px;outline:none}
.xs-proj input::placeholder{color:rgba(243,239,231,.45)}
.xs-proj[data-more=l]{-webkit-mask-image:linear-gradient(90deg,transparent,#000 28px);mask-image:linear-gradient(90deg,transparent,#000 28px)}
.xs-proj[data-more=r]{-webkit-mask-image:linear-gradient(270deg,transparent,#000 28px);mask-image:linear-gradient(270deg,transparent,#000 28px)}
.xs-proj[data-more=lr]{-webkit-mask-image:linear-gradient(90deg,transparent,#000 28px calc(100% - 28px),transparent);mask-image:linear-gradient(90deg,transparent,#000 28px calc(100% - 28px),transparent)}
.sr-hero.xs-projects .sr-say{top:46px}
.narrow .xs-proj{left:12px;top:4px;gap:4px;max-width:min(calc(100% - 64px),var(--xs-room,100%))}
.narrow .xs-proj :is(button,input){height:36px;padding:0 13px;background:rgba(10,14,24,.86);border-color:rgba(255,255,255,.3);color:#f3efe7;box-shadow:0 4px 14px -6px rgba(0,0,0,.7)}
.narrow .xs-proj button[aria-pressed=true]{background:#ffd2a8;border-color:#ffd2a8;color:#1b0d05}
.narrow .xs-proj input{border-color:#ffd2a8}
.sr-hero.xs-projects .narrow .sr-say{top:54px}
.sr-hero.xs-projects .narrow .sr-say h1::before{content:none}
.hz-on3d .xs-proj,.working .xs-proj{display:none}
/* A place in the GPU's line that belongs to a project not showing: its name in the brow, a little quieter. */
.gq-proj{flex:none;max-width:58%;font:600 9px/1.5 var(--mono);letter-spacing:.08em;text-transform:uppercase;color:#e9dcc6;border:1px solid rgba(233,220,198,.32);border-radius:4px;padding:0 5px}
.gq-node.other{opacity:.72;transition:opacity .15s ease}
button.gq-node.other:hover,button.gq-node.other:focus-visible{opacity:1}
.gq-node.on .gq-proj{color:#7a6656;border-color:rgba(60,30,10,.28)}
/* His notes on the showing project (ProjectNotes.tsx), at the foot of the page, on the history's dark ground. */
.xn{background:#0b0807;color:#f3efe7;font:14px/1.45 var(--sans);border-top:1px solid rgba(255,210,168,.12);padding:26px 0 56px;--serif:var(--font-instrument-serif),'Instrument Serif',Georgia,serif;--sans:var(--font-geist-sans),Geist,system-ui,sans-serif;--mono:var(--font-geist-mono),'Geist Mono',ui-monospace,monospace}
.xn-in{display:grid;gap:14px;max-width:1180px;margin:0 auto;padding:0 max(16px,env(safe-area-inset-right,0px)) 0 max(16px,env(safe-area-inset-left,0px))}
.xn h2{margin:0;font:400 30px/1.1 var(--serif)}
.xn h2 em{color:#ffd2a8;font-style:italic}
.xn-none{margin:0;color:#a9998a;font-size:13.5px}
.xn-list{list-style:none;margin:0;padding:0;display:grid;gap:22px}
.xn-list:empty{display:none}
.xn-q{all:unset;display:block;box-sizing:border-box;max-width:min(100%,29em);cursor:text;border-radius:8px;font:400 21px/1.42 var(--serif);color:#f3efe7}
.xn-q blockquote{margin:0;border-left:2px solid rgba(255,210,168,.5);padding:2px 0 2px 18px}
.xn-q p{margin:0;text-wrap:pretty}
.xn-q p+p{margin-top:.6em}
.xn-q:hover blockquote{border-left-color:#ffd2a8}
.xn-q:focus-visible{outline:2px solid #ffd2a8;outline-offset:6px}
.xn-by{margin:8px 0 0 20px;font:500 11px var(--mono);letter-spacing:.02em;color:#a9998a}
.xn-edit{display:grid;gap:10px;max-width:min(100%,620px)}
.xn-edit textarea{box-sizing:border-box;width:100%;min-height:150px;resize:vertical;font:400 19px/1.42 var(--serif);color:#f3efe7;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.2);border-radius:12px;padding:12px 14px}
.xn-edit textarea:focus-visible{outline:none;border-color:#ffd2a8}
.xn-edit textarea::placeholder{color:#7d6f63}
.xn .xn-save{border-color:#ffd2a8;background:rgba(255,210,168,.14)}
.xh-dir:disabled{opacity:.5;cursor:default}
.xn-hint{font:11px var(--mono);color:#a9998a}
.xn-err{margin:0;color:#ffb4a6;font-size:13px}
@media (max-width:600px){.xn h2{font-size:26px}.xn-q{font-size:19px}}
.xs-err{position:absolute;left:50%;bottom:96px;transform:translateX(-50%);z-index:31;font:12.5px var(--sans);color:#ffd9d2;background:rgba(60,14,10,.9);border:1px solid rgba(255,140,120,.5);border-radius:999px;padding:6px 14px}

/* The journal's brief, chat and done components were drawn for Dawn's night sky; they read these (as on home). */
.sr-hero{--hz-ink:#f3efe7;--hz-dim:#a9b4c4;--hz-em:#ffd2a8;--hz-serif:var(--font-instrument-serif),'Instrument Serif',serif;--hz-sans:var(--font-geist-sans),Geist,sans-serif;--hz-mono:var(--font-geist-mono),'Geist Mono',monospace}
.xp{color:#22130a;font:14px/1.5 var(--sans);--a:#c2551b;min-width:0}
.xp-in{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;padding:0 0 18px}
.xp-stage{aspect-ratio:16/8;border-radius:12px;touch-action:pan-y;cursor:grab}
.xp-stage.wide{aspect-ratio:2.5/1;min-width:640px;cursor:default}
.xp-wide{overflow-x:auto;border-radius:12px}
.xp-cap{margin:6px 0 0;font-size:12.5px;color:#7a6656}
.xp-top{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;font:500 11.5px var(--mono);color:#7a6656}
.xp-top b{color:#22130a;font-weight:600}
.xp-pn{font:600 10.5px var(--mono);letter-spacing:.06em;color:#7a6656;border:1px dashed rgba(60,30,10,.32);border-radius:5px;padding:1px 6px}
.xp-dir{display:inline-flex;align-items:center;gap:6px;color:#22130a}
.xp-dir i{width:8px;height:8px;border-radius:50%;background:var(--a)}
.xp-st{font:600 10.5px var(--mono);letter-spacing:.06em;text-transform:uppercase;color:var(--s);border:1px solid var(--s);border-radius:5px;padding:1px 7px}
.xp-new{display:inline-flex;align-items:center;gap:6px;font:600 10.5px var(--mono);letter-spacing:.06em;text-transform:uppercase;color:#9a4a12;background:#fdeacc;border-radius:5px;padding:2px 7px}
.xp-new i{width:6px;height:6px;border-radius:50%;background:#e8862e}
.xp-fl{font:600 10.5px var(--mono);letter-spacing:.06em;text-transform:uppercase;background:#c2410c;color:#fff;border-radius:5px;padding:2px 7px}
.xp-x{margin-left:auto;font:500 12px var(--sans);color:#7a6656;background:none;border:1px solid rgba(60,30,10,.2);border-radius:999px;padding:3px 12px;cursor:pointer}
.xp-x:hover,.xp-x:focus-visible{border-color:#e07a3a;color:#22130a;outline:none}
.xp h2{margin:0;font:400 25px/1.1 var(--serif);letter-spacing:-.01em;text-wrap:balance}
.xp-a{margin:0;font-size:15.5px}
.xp-n{display:flex;flex-wrap:wrap;gap:6px;margin:0;padding:0;list-style:none}
.xp-n li{font:500 12px var(--mono);background:rgba(194,85,27,.1);border-radius:6px;padding:2px 8px}
.xp-d{margin:0;color:#4a382c}
.xp-rel{margin:0;font-size:13px;color:#7a6656}
.xp-link{font:600 12.5px var(--mono);color:#b0521c;background:none;border:0;border-bottom:1px solid rgba(176,82,28,.35);padding:0 1px;margin:0 3px;cursor:pointer}
.xp-link:hover{color:#22130a;border-color:#22130a}
.xp-h{margin:0 0 5px;font:600 10.5px var(--mono);letter-spacing:.09em;text-transform:uppercase;color:#9a5a24}
.xp-acts{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.xp-b{border:1px solid rgba(60,30,10,.22);background:#fff;border-radius:999px;padding:5px 13px;font:500 12.5px var(--sans);cursor:pointer;color:#24140a}
.xp-b:hover,.xp-b:focus-visible{border-color:#e07a3a;outline:none}
.xp-b[aria-pressed=true]{background:#c2410c;border-color:#c2410c;color:#fff}
.xp-b.go{background:#22130a;border-color:#22130a;color:#fff6ec}
.xp-b.danger{color:#a3361a;border-color:rgba(163,54,26,.35);background:none}
.xp select,.xp input,.xp textarea{font:14px var(--sans);color:#22130a;background:#fff;border:1px solid rgba(60,30,10,.2);border-radius:9px;padding:7px 10px;min-width:0;width:100%}
.xp-acts select{width:auto;border-radius:999px;padding:4px 10px;font-size:12.5px}
.xp textarea{min-height:96px;resize:vertical;line-height:1.45}
.xp :is(select,input,textarea):focus-visible{outline:2px solid #e07a3a;outline-offset:1px}
.xp-saved{font:11.5px var(--mono);color:#9a8676;min-height:1em}
.xp-tags{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:0;padding:0;list-style:none}
.xp-tags li{display:inline-flex;align-items:center;gap:2px;font-size:12.5px;border:1px solid rgba(60,30,10,.2);border-radius:999px;padding:1px 4px 1px 10px;background:#fff}
.xp-tags li button{border:0;background:none;cursor:pointer;color:#9a8676;font-size:15px;line-height:1;padding:0 5px}
.xp-tags input{width:190px;border-radius:999px;padding:3px 12px;font-size:12.5px}
.xp details{border-top:1px solid rgba(60,30,10,.12);padding-top:12px}
.xp summary{cursor:pointer;font:500 13px var(--sans);color:#7a6656}
.xp-form{display:grid;gap:10px;margin-top:12px}
.xp-form label{display:grid;gap:3px;font-size:12px;color:#7a6656;min-width:0}
.xp-form .two{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.xp-err{margin:0;color:#a3361a;font-size:13px}

/* An experiment's write-up: a page to read, on the workspace's white. */
.xw{max-width:820px;margin:0 auto;display:grid;grid-template-columns:minmax(0,1fr);gap:14px;color:#22130a;font:14.5px/1.55 var(--sans);--xa:#a8541c}
.xw p{margin:0;max-width:74ch}
.xw section{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;margin-top:10px}
.xw h4{margin:0;font:400 21px/1.2 var(--serif);text-wrap:balance}
.xw-dim{color:#7a6656;font-size:13.5px}
.xw-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.xw-lab{font:600 10.5px var(--mono);letter-spacing:.1em;text-transform:uppercase;color:var(--xa)}
.xw-short{background:#faf3ea;border-radius:12px;padding:14px 16px;display:grid;gap:8px}
.xw-step{margin:0;display:grid;grid-template-columns:104px minmax(0,1fr);gap:6px 14px}
.xw-step.rule{border-top:1px solid rgba(34,19,10,.14);padding-top:10px}
.xw-step dt{font:600 10px/1.9 var(--mono);letter-spacing:.09em;text-transform:uppercase;color:var(--xa)}
.xw-step dd{margin:0;min-width:0}
.xw-preds{display:flex;flex-wrap:wrap;gap:4px 14px}
.xw-st{font:600 9.5px var(--mono);font-style:normal;letter-spacing:.08em;text-transform:uppercase;border:1px solid currentColor;border-radius:5px;padding:1px 6px;white-space:nowrap}
.xw-st.held{color:#22794f}.xw-st.failed{color:#b8322a}.xw-st.half{color:#9a6a08}.xw-st.open{color:#7a6656}
.xw-tw{overflow-x:auto;max-width:100%}
.xw table{border-collapse:collapse;font-size:13px}
.xw thead th{font:600 9.5px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:#7a6656;text-align:left;padding:6px 14px 6px 0;white-space:nowrap}
.xw tbody th,.xw td{border-top:1px solid rgba(34,19,10,.14);padding:7px 14px 7px 0;text-align:left;font-weight:400;white-space:nowrap}
.xw td{font:12.5px var(--mono);font-variant-numeric:tabular-nums}
.xw tr.baseline>*{color:#7a6656}
.xw tr.ours>*{background:#faf0fb}
.xw tr.ours>th{font-weight:500}
.xw-call{border-left:3px solid var(--xa);padding:2px 0 2px 13px}
.xw-check{list-style:none;margin:0;padding:0;display:grid;gap:5px}
.xw-check li{display:grid;grid-template-columns:20px minmax(0,1fr);position:relative}
.xw-check i{font-style:normal;font-weight:700;color:#22794f}
.xw-check .no i{color:#9a6a08}
.xw-next{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px}
.xw-next>div{border:1px solid rgba(34,19,10,.16);border-radius:12px;padding:12px 14px;display:grid;gap:6px;align-content:start}
.xw-next b{font:400 17px/1.2 var(--serif)}
.xw-next span{font-size:13px;color:#7a6656}
.xw-acts{display:flex;flex-wrap:wrap;gap:8px}
.xw-b,.xw-chip{font:500 12.5px var(--sans);color:#22130a;background:#fff;border:1px solid rgba(34,19,10,.25);border-radius:999px;padding:5px 13px;cursor:pointer}
.xw-b.go{background:#22130a;color:#fff6ec;border-color:#22130a}
/* A new result, at the top of its write-up: what it is, and the button that says he has read it. */
.xw-new{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding:10px 12px 10px 14px;border-radius:12px;background:#fdf1dc;border:1px solid rgba(201,138,18,.35);font-size:14px}
.xw-new i{flex:none;width:8px;height:8px;border-radius:50%;background:#e8862e;box-shadow:0 0 0 3px rgba(232,134,46,.2)}
.xw-new>span:first-of-type{flex:1;min-width:12ch}
.xw-new .xw-b:disabled{opacity:.6;cursor:default}
.xw .xw-reviewed{margin:0;max-width:none;font:12px var(--mono);color:#7a6656}
.xw-b:hover,.xw-chip:hover,.xw-b:focus-visible,.xw-chip:focus-visible{border-color:var(--xa);outline:none}
.xw-err{color:#a3361a;font-size:13px}
.xw-fold{border-top:1px solid rgba(34,19,10,.14);margin-top:10px;padding-top:12px}
.xw-fold summary{cursor:pointer;font:400 19px/1.2 var(--serif)}
.xw-fold summary small{font:600 9.5px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:#7a6656;margin-left:8px}
.xw-fold>*+*{margin-top:10px}
.xw-md p+p{margin-top:8px}
.xw,.xo{--foreground:#22130a;--background:#fff;--muted:#f6f1ea;--muted-foreground:#7a6656;--border:rgba(34,19,10,.14);--sidebar:rgba(34,19,10,.03);--primary:var(--xa);--primary-foreground:#fff6ec}
.xw-none{border:1px dashed rgba(34,19,10,.3);border-radius:12px;padding:14px 16px;display:grid;gap:8px}
.xw-none p{font-size:13.5px;color:#5b4230}
.xw-asks{display:flex;flex-wrap:wrap;gap:6px;align-items:center;border-top:1px solid rgba(34,19,10,.14);margin-top:10px;padding-top:12px}
.xw-asks>span{font:600 10px var(--mono);letter-spacing:.09em;text-transform:uppercase;color:#7a6656;margin-right:4px}
.xw-status{display:flex;flex-wrap:wrap;gap:4px 14px;align-items:baseline;background:#eef5ef;border-radius:12px;padding:11px 15px}
.xw-status b{font:600 11px var(--mono);letter-spacing:.09em;text-transform:uppercase}
.xw-status.live{background:#fdf1dc}
.xw-status.bad{background:#fbe9e5}
.xw-stale{border:1px dashed #b7860b;color:#8a6508;border-radius:10px;padding:8px 12px;font-size:13px}
.xw-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.xw-tile{display:grid;gap:3px;align-content:end;min-height:92px;border-radius:10px;padding:10px 12px;background:radial-gradient(120% 100% at 50% 35%,#161c2c,#06080d 75%);color:#f3efe7;text-decoration:none}
.xw-tile b{font:600 13px var(--sans)}
.xw-tile small{font:10.5px/1.35 var(--mono);color:#a9b4c4}
a.xw-tile:hover,a.xw-tile:focus-visible{outline:2px solid var(--xa);outline-offset:2px}
.xw-cmd{margin:0;background:#0d1018;color:#f3efe7;border-radius:10px;padding:10px 13px;font:12.5px/1.5 var(--mono);overflow-x:auto;white-space:pre}
.xw-stages{list-style:none;margin:0;padding:0}
.xw-stages li{display:grid;grid-template-columns:18px 150px minmax(0,1fr);gap:4px 10px;align-items:baseline;border-top:1px solid rgba(34,19,10,.14);padding:8px 0}
.xw-stages i{width:9px;height:9px;border-radius:50%;background:#22794f;align-self:center}
.xw-stages .trouble i{background:#9a6a08}.xw-stages .running i{background:#d9822b;box-shadow:0 0 0 4px rgba(217,130,43,.22)}.xw-stages .waiting i{background:transparent;border:1.5px solid #a9998a}
.xw-stages b{font:600 12.5px var(--mono)}
.xw-files{list-style:none;margin:0;padding:0;display:grid;gap:5px;font-size:13px}
.xw-files li{display:flex;flex-wrap:wrap;gap:2px 12px;align-items:baseline}
.xw-files code{font:12px var(--mono);overflow-wrap:anywhere}
.xw-files span{color:#7a6656}
/* An experiment's launch, at the top of its write-up: ready to queue, then where it is. Under it, the charts of its runs (.xw-live). */
.xw-launch{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;margin-top:0}
.xw-launch-done{font-size:13.5px;color:#5b4230;background:#eef5ef;border-radius:12px;padding:9px 15px;margin:0;max-width:none}
.xw-launch-done b{font:600 11px var(--mono);letter-spacing:.09em;text-transform:uppercase;color:#22130a}
.xw-no{color:#9a6a08}
.xw-launch .xw-check{font-size:13px}
.xw-launch .xw-check span{min-width:0;overflow-wrap:anywhere}
.xw-b:disabled{opacity:.45;cursor:default}
.xw-confirm{border:1px solid rgba(34,19,10,.2);border-radius:12px;padding:12px 14px;display:grid;gap:10px}
.xw-confirm code{font:.86em var(--mono);background:#f6f1ea;padding:1px 5px;border-radius:4px;overflow-wrap:anywhere}
.xw-seg{display:inline-flex;flex-wrap:wrap;justify-self:start;border:1px solid rgba(34,19,10,.2);border-radius:999px;padding:2px}
.xw-seg button{font:500 12px var(--sans);border:0;border-radius:999px;background:none;color:#7a6656;padding:4px 13px;cursor:pointer}
.xw-seg button[aria-checked="true"]{background:#22130a;color:#fff6ec}
.xw-seg button:focus-visible{outline:2px solid var(--xa);outline-offset:2px}
.xw-live{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;--rule:rgba(34,19,10,.14);--dim:#7a6656}
.xw-live-head{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:baseline}
.xw-live-head h4{margin:0}
.xw-live-head .xw-dim{flex:1 1 200px;min-width:0;font-size:12.5px}
.xw-wandb{text-decoration:none;white-space:nowrap}
.xw-link:disabled{opacity:.5;cursor:default}
.xw-top{display:flex;flex-wrap:wrap;gap:6px 16px;align-items:center;max-width:none}
.xw-top .xw-link{font:12.5px var(--mono)}
.xw .xw-live{margin-top:14px;border-top:1px solid var(--rule);padding-top:18px;scroll-margin-top:12px}
.xw-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:48px}
${CHART_DAYLIGHT_CSS}.xw-chart-none{display:grid;place-items:center;min-height:56px;border:1px dashed rgba(34,19,10,.2);border-radius:10px;font-size:13px;color:#7a6656}
.xo-plot.dense svg{min-width:0}
.xw-wb{display:inline-flex;flex-wrap:wrap;gap:2px 10px;margin-left:8px}
.xw-wb a{font:12px var(--mono);color:var(--xa);text-underline-offset:2px}
.xw-foot{font:12px var(--mono);color:#7a6656}
.xw-link{all:unset;cursor:pointer;color:var(--xa);text-decoration:underline;text-underline-offset:2px}
.xw-link:focus-visible{outline:2px solid var(--xa);outline-offset:2px}
/* A write-up as a post: one reading column, sections that zoom, charts under the sentence that points at them. */
.xo{max-width:660px;width:100%;margin:0 auto;display:grid;grid-template-columns:minmax(0,1fr);gap:16px;font-size:15.5px;line-height:1.6;--rule:rgba(34,19,10,.14);--dim:#7a6656;--wash:#f6f1ea}
.xo p{max-width:66ch}
.xo code{font:.86em var(--mono);background:var(--wash);padding:1px 5px;border-radius:4px}
.xo .jmd pre code{background:none;padding:0}
.xo a{color:var(--xa);text-underline-offset:2px}
.xo em{color:var(--dim)}
.xo-bar{position:sticky;top:0;z-index:3;background:#fff;border-bottom:1px solid var(--rule);display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;padding:8px 0;font:12px var(--mono);color:var(--dim)}
.xo-seg{display:inline-flex;border:1px solid rgba(34,19,10,.2);border-radius:999px;padding:2px}
.xo-seg button{font:500 12px var(--sans);border:0;border-radius:999px;background:none;color:var(--dim);padding:4px 13px;cursor:pointer}
.xo-seg button[aria-pressed="true"]{background:#22130a;color:#fff6ec}
.xo-seg button:focus-visible,.xo-step button:focus-visible,.xo-gist:focus-visible{outline:2px solid var(--xa);outline-offset:2px}
.xo-title{margin:6px 0 0;font:400 34px/1.1 var(--serif);letter-spacing:-.01em;text-wrap:balance}
.xo-tldr{border-left:3px solid var(--xa);padding-left:14px;font-size:16.5px}
.xw .xo-sec{gap:10px;margin-top:0;border-top:1px solid var(--rule);padding-top:13px}
.xo-head{display:flex;align-items:center;gap:10px;min-height:26px}
.xo-step{margin-left:auto;display:inline-flex;align-items:center;gap:7px}
.xo-step button{width:26px;height:26px;padding:0;border-radius:50%;border:1px solid rgba(34,19,10,.25);background:#fff;color:var(--dim);font:15px/1 var(--mono);cursor:pointer}
.xo-step button:hover:not(:disabled){border-color:var(--xa);color:#22130a}
.xo-step button:disabled{opacity:.3;cursor:default}
.xo-step .dots{display:inline-flex;gap:3px}
.xo-step .dots i{width:6px;height:6px;border-radius:50%;background:rgba(34,19,10,.16)}
.xo-step .dots i.on{background:var(--xa)}
.xo-gist{all:unset;display:block;cursor:zoom-in;border-radius:6px;max-width:66ch}
.xo-gist:hover{background:var(--wash);box-shadow:0 0 0 6px var(--wash)}
.xo-lv{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;animation:xo-in .24s ease-out}
.xo-lv.deep{border-left:2px solid var(--rule);padding-left:14px;font-size:14px}
@keyframes xo-in{from{opacity:0;transform:translateY(-5px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.xo-lv{animation:none}}
.xo-fig{margin:0;display:grid;grid-template-columns:minmax(0,1fr);gap:8px}
.xo-fig figcaption{font-size:13px;line-height:1.5;color:var(--dim);max-width:70ch}
.xo-fig figcaption strong{color:#22130a;font-weight:600}
.xo-plot{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;overflow-x:auto}
.xo-plot svg{display:block;width:100%;min-width:520px;height:auto}
.xo-plot text{font:11px var(--mono);fill:var(--dim)}
.xo-plot text.ink{fill:#22130a}
.xo-plot .grid{stroke:var(--rule)}
.xo-plot .axis{stroke:var(--dim)}
.xo-plot .mark{stroke:#22130a;stroke-dasharray:2 4}
.xo-key{display:flex;flex-wrap:wrap;gap:4px 16px;font:12px var(--mono);color:var(--dim)}
.xo-key i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;vertical-align:-1px}
.xo-key i.line{height:0;width:16px;border-top:2.5px solid;border-radius:0;vertical-align:3px}
.xo-bars{display:grid;grid-template-columns:max-content minmax(40px,1fr) 30px max-content;gap:7px 12px;align-items:center;font-size:14px}
.xo-bars .track{height:14px;background:var(--wash);border-radius:3px}
.xo-bars .track i{display:block;height:100%;border-radius:3px}
.xo-bars .n{font:13px var(--mono);text-align:right;font-variant-numeric:tabular-nums}
.xo-bars .note{font:12px var(--mono);color:var(--dim)}
.xo-bars .strong{font-weight:600}
.xo-grid{display:grid;gap:6px 4px;align-items:center;font:12px var(--mono)}
.xo-grid .h{color:var(--dim);text-align:center;font-size:11px}
.xo-grid .h.left{text-align:left}
.xo-grid .name{font:13px var(--sans)}
.xo-grid .tot{text-align:right;font-variant-numeric:tabular-nums}
.xo-grid .cell{display:flex;gap:2px;justify-content:center}
.xo-grid .cell i{width:8px;height:20px;border-radius:2px}
.xo-grid .sep{grid-column:1/-1;border-top:1px solid var(--rule)}
.xo-list{margin:0;font:12.5px/1.65 var(--mono);background:var(--wash);border-radius:10px;padding:14px 16px;overflow-x:auto;font-variant-numeric:tabular-nums}
.xo-list .ok{color:#2f7d4f}.xo-list .failed{color:#c2452d;font-weight:600}.xo-list .trouble{color:#9a6a08;font-weight:600}.xo-list .running{color:#a8541c;font-weight:600}.xo-list .waiting{color:#7a6656}
.xo-cmd{display:flex;gap:10px;align-items:center;background:var(--wash);border-radius:10px;padding:8px 10px 8px 16px}
.xo-cmd code{background:none;padding:0;flex:1;min-width:0;overflow-x:auto;white-space:nowrap;font-size:12.5px}
.xo .xw-files li{display:grid;gap:1px}
.xo-preds{list-style:none;margin:0;padding:0;display:grid;gap:7px}
.xo-preds li{display:grid;grid-template-columns:104px minmax(0,1fr);gap:10px;align-items:baseline}
.xo-preds em{justify-self:start;color:inherit}
.xw+.xw{margin-top:28px}
@media (max-width:600px){.xo-title{font-size:27px}.xo-bars{grid-template-columns:minmax(0,max-content) minmax(40px,1fr) 30px}.xo-bars .note{grid-column:1/-1;margin-top:-6px}.xo-bars .note:empty{display:none}}
@media (max-width:600px){.xw-step{grid-template-columns:minmax(0,1fr);gap:0 0}.xw-step dd{margin-bottom:6px}.xw-stages li{grid-template-columns:18px minmax(0,1fr)}.xw-stages li>span{grid-column:2}}

.xh{position:relative;background:linear-gradient(180deg,#17110d,#0b0807 420px);color:#f3efe7;font-family:var(--sans);--serif:var(--font-instrument-serif),'Instrument Serif',Georgia,serif;--sans:var(--font-geist-sans),Geist,system-ui,sans-serif;--mono:var(--font-geist-mono),'Geist Mono',ui-monospace,monospace}
.xh-head{display:grid;gap:10px;padding:22px max(16px,env(safe-area-inset-right,0px)) 6px max(16px,env(safe-area-inset-left,0px));max-width:1180px;margin:0 auto}
.xh-head h2{margin:0;font:400 30px/1.1 var(--serif)}
.xh-head h2 em{color:#ffd2a8;font-style:italic}
.xh-head p{margin:0;color:#a9998a;font-size:13.5px;max-width:70ch}
.xh-dirs{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.xh-dir{display:inline-flex;align-items:center;gap:7px;font:500 12.5px var(--sans);color:#f3efe7;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.14);border-radius:999px;padding:4px 11px 4px 9px;cursor:pointer}
.xh-dir i{width:9px;height:9px;border-radius:50%;background:var(--c);flex:none}
.xh-dir small{font:11px var(--mono);color:#a9998a}
.xh-dir[aria-pressed=true]{border-color:var(--c);background:color-mix(in srgb,var(--c) 14%,transparent)}
.xh-dir[aria-pressed=false] i{opacity:.4}
.xh-dir:hover,.xh-dir:focus-visible{border-color:#ffd2a8;outline:none}
.xh-new{display:inline-flex;gap:6px;align-items:center}
.xh-new input{font:12.5px var(--sans);color:#f3efe7;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.2);border-radius:999px;padding:4px 12px;width:170px}
.xh-find{font:13px var(--sans);color:#f3efe7;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.2);border-radius:999px;padding:5px 14px;width:min(320px,100%)}
.xh-scroll{overflow-x:auto;overflow-y:hidden;scrollbar-width:thin;scrollbar-color:#4a3020 transparent}
.xh-field{position:relative;margin:0 auto}
.xh-field svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.xh-name{position:absolute;top:14px;transform:translateX(-50%);font:400 19px/1 var(--serif);color:var(--c);white-space:nowrap;text-shadow:0 1px 8px #0b0807}
.xh-name small{font:10.5px var(--mono);color:#a9998a;margin-left:6px}
.xh-bar{position:absolute;left:0;right:0;height:0;border-top:2px solid #ffd2a8;box-shadow:0 0 18px 2px rgba(255,170,90,.35)}
.xh-bar span{position:absolute;top:0;transform:translate(-50%,-50%);display:inline-flex;align-items:center;gap:10px;font:600 10.5px var(--mono);letter-spacing:.1em;text-transform:uppercase;color:#e9dcc6;background:#17110d;border:1px solid #ffd2a8;border-radius:999px;padding:4px 14px;white-space:nowrap}
.xh-bar b{color:#ffd2a8;font-weight:600}
.xh-bar i{width:1px;height:11px;background:rgba(233,220,198,.4)}
.xh-month{position:absolute;transform:translate(-50%,-50%);font:600 10.5px var(--mono);letter-spacing:.1em;text-transform:uppercase;color:#e9dcc6;background:#17110d;border:1px solid rgba(233,220,198,.25);border-radius:999px;padding:2px 10px;white-space:nowrap}
.xh-card{position:absolute;display:grid;grid-template-columns:64px minmax(0,1fr);gap:9px;align-items:start;text-align:left;border-radius:12px;border:1px solid rgba(255,255,255,.14);background:#1a140f;color:#f3efe7;padding:8px 10px 8px 8px;cursor:pointer;overflow:hidden;box-shadow:0 8px 22px rgba(0,0,0,.35)}
.xh-card:hover,.xh-card:focus-visible{border-color:var(--c);outline:none;background:#211912}
.xh-card.dim{opacity:.25}
.xh-pic{width:64px;height:64px;border-radius:8px}
.xh-text{display:grid;gap:4px;min-width:0}
.xh-brow{display:flex;align-items:center;gap:6px;font:500 10.5px var(--mono);color:#a9998a;white-space:nowrap;overflow:hidden}
.xh-brow b{font:700 12.5px var(--mono);color:var(--c)}
.xh-brow i{width:7px;height:7px;border-radius:50%;background:var(--s);flex:none}
.xh-brow em{font-style:normal;color:var(--s)}
.xh-of{color:var(--c);overflow:hidden;text-overflow:ellipsis}
.xh-q{font:400 15.5px/1.15 var(--serif);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.xh-tags{position:absolute;top:0;right:10px;display:flex;gap:4px}
.xh-flag{font:600 9px var(--mono);letter-spacing:.06em;text-transform:uppercase;background:#ff8a4c;color:#1a0d05;border-radius:0 0 5px 5px;padding:1px 6px}
/* A new result: the sun's own light, on its card until he marks it reviewed. */
.xh-flag.new{background:#ffd2a8}
.xh-card.fresh{border-color:rgba(255,210,168,.75);box-shadow:0 0 0 1px rgba(255,210,168,.28),0 0 26px rgba(255,170,90,.22),0 8px 22px rgba(0,0,0,.35)}
.xh-start{position:absolute;transform:translate(-50%,0);font:11px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:#a9998a;white-space:nowrap}
/* On the GPU: the queue as a line, the one on the GPU at the left. Between the sky and the history. */
.gq{background:linear-gradient(#17110d,#16100c);color:#f3efe7;font:14px/1.45 var(--sans);padding:26px 0 22px;border-bottom:1px solid rgba(255,210,168,.12);--serif:var(--font-instrument-serif),'Instrument Serif',Georgia,serif;--sans:var(--font-geist-sans),Geist,system-ui,sans-serif;--mono:var(--font-geist-mono),'Geist Mono',ui-monospace,monospace;--gq-done:#57c78a;--gq-run:#ffb872;--gq-bad:#e2555c;--gq-rest:rgba(255,255,255,.14)}
.gq-in{max-width:1180px;margin:0 auto;padding:0 max(16px,env(safe-area-inset-right,0px)) 0 max(16px,env(safe-area-inset-left,0px))}
.gq-head{display:flex;flex-wrap:wrap;align-items:flex-end;gap:8px 18px;margin-bottom:10px}
.gq-head h2{margin:0;font:400 30px/1.1 var(--serif)}
.gq-head h2 em{color:#ffd2a8;font-style:italic}
.gq-head p{flex-basis:100%;margin:0;color:#a9998a;font-size:13.5px}
.gq-meta{margin-left:auto;display:flex;flex-wrap:wrap;gap:8px;align-items:center;font:500 11px var(--mono);color:#a9998a;margin-bottom:4px}
.gq-meta span{border:1px solid rgba(255,255,255,.14);border-radius:999px;padding:3px 10px;background:rgba(255,255,255,.04);white-space:nowrap}
.gq-meta b{color:#f3efe7;font-weight:600}
.gq-live{display:inline-flex;align-items:center;gap:6px}
.gq-live i{width:7px;height:7px;border-radius:50%;background:#57c78a;box-shadow:0 0 0 3px rgba(87,199,138,.2)}
.gq-live.off i{background:#e0a23a;box-shadow:0 0 0 3px rgba(224,162,58,.2)}
.gq-row{display:flex;align-items:stretch;overflow-x:auto;margin:0 -16px;padding:14px 16px 16px;scrollbar-width:thin;scrollbar-color:#4a3020 transparent}
.gq-gpu{flex:none;width:150px;border-radius:14px;border:1px solid #ffb872;background:radial-gradient(120% 90% at 50% 0,#4a2a12,#1d130c 70%);padding:12px 12px 11px;display:grid;gap:7px;align-content:start;box-shadow:0 0 34px rgba(255,160,80,.22)}
.gq-gpu.idle{border-color:rgba(255,255,255,.2);background:#1a140f;box-shadow:none}
.gq-gpu h3{margin:0;font:600 10.5px var(--mono);letter-spacing:.1em;text-transform:uppercase;color:#ffd2a8}
.gq-gpu strong{font:400 34px/1 var(--serif);color:#fff3e2}
.gq-gpu strong small{font:500 11px var(--mono);color:#d9b894;margin-left:4px}
.gq-bar{height:5px;border-radius:3px;background:rgba(255,255,255,.12);overflow:hidden}
.gq-bar i{display:block;height:100%;background:linear-gradient(90deg,#ffb872,#ff8a4c);border-radius:3px}
.gq-gpu dl{margin:0;display:grid;grid-template-columns:auto 1fr;gap:1px 8px;font:500 10.5px var(--mono);color:#b99f88}
.gq-gpu dd{margin:0;text-align:right;color:#f3efe7;white-space:nowrap}
.gq-link{flex:none;width:28px;position:relative;align-self:center;height:20px}
.gq-link:before{content:"";position:absolute;left:0;right:0;top:9px;border-top:2px dashed rgba(255,210,168,.38)}
.gq-link:after{content:"";position:absolute;left:1px;top:5px;width:8px;height:8px;border-left:2px solid #ffd2a8;border-bottom:2px solid #ffd2a8;transform:rotate(45deg)}
.gq-link.hot:before{border-top:2px solid #ffb872;box-shadow:0 0 10px rgba(255,160,80,.7)}
.gq-node{position:relative;flex:1 0 196px;min-width:0;text-align:left;border-radius:14px;border:1px solid rgba(255,255,255,.14);background:#1a140f;color:#f3efe7;padding:13px 13px 12px;display:flex;flex-direction:column;gap:9px;box-shadow:0 8px 22px rgba(0,0,0,.35);font:inherit}
button.gq-node{cursor:pointer}
button.gq-node:hover,button.gq-node:focus-visible{border-color:var(--c);background:#211912;outline:none}
.gq-node.loose{border-style:dashed}
.gq-pos{position:absolute;top:-11px;left:-11px;width:24px;height:24px;border-radius:50%;display:grid;place-items:center;font:700 11.5px var(--mono);background:#17110d;color:#e9dcc6;border:1px solid rgba(233,220,198,.4)}
.gq-top{display:grid;grid-template-columns:44px minmax(0,1fr);gap:10px;align-items:center}
.gq-pic.xh-pic{display:block;width:44px;height:44px;border-radius:8px}
.gq-who{min-width:0;display:grid;gap:2px}
.gq-brow{display:flex;align-items:center;gap:6px;font:500 10.5px var(--mono);color:#a9998a;white-space:nowrap;overflow:hidden}
.gq-brow b{font:700 13px var(--mono);color:var(--c)}
.gq-brow>span{overflow:hidden;text-overflow:ellipsis}
.gq-state{font:600 10px var(--mono);letter-spacing:.07em;text-transform:uppercase;color:#a9998a}
.gq-q{font:400 16px/1.16 var(--serif);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.gq-pips{display:flex;gap:3px}
.gq-pips i{flex:1;height:5px;border-radius:3px;background:var(--gq-rest)}
.gq-fail{font:600 10.5px var(--mono);color:var(--gq-bad)}
.gq-foot{margin-top:auto;display:flex;flex-direction:column;gap:1px;font:500 10.5px var(--mono);color:#a9998a;white-space:nowrap}
.gq-foot b{color:#e9dcc6;font-weight:500}
.gq-none{align-self:center;margin-left:16px;color:#a9998a;font:400 19px var(--serif)}
/* The one on the GPU: cream, as a running experiment is on the sky. */
.gq-node.on{flex:1.35 0 268px;background:linear-gradient(#fff8ee,#fbe9d2);color:#22130a;border-color:#ffb872;box-shadow:0 0 0 1px rgba(255,184,114,.5),0 10px 34px rgba(255,150,70,.28);--gq-done:#3f9f6c;--gq-run:#e2591c;--gq-bad:#c8323a;--gq-rest:rgba(60,30,10,.13)}
button.gq-node.on:hover,button.gq-node.on:focus-visible{background:#fffaf2;border-color:#ff8a4c}
.gq-node.on .gq-pos{background:#ff8a4c;border-color:#ff8a4c;color:#1a0d05}
.gq-node.on .gq-brow{color:#7a6656}
.gq-node.on .gq-brow b{color:color-mix(in srgb,var(--c) 62%,#10202a)}
.gq-node.on .gq-state{color:#c2410c;display:inline-flex;align-items:center;gap:5px}
.gq-node.on .gq-state:before{content:"";width:6px;height:6px;border-radius:50%;background:#e2591c;box-shadow:0 0 0 3px rgba(226,89,28,.22);flex:none}
.gq-node.on .gq-q{font-size:18px}
.gq-node.on .gq-pips i{height:7px}
.gq-now{display:grid;gap:2px;border-top:1px solid rgba(60,30,10,.12);padding-top:8px;min-width:0}
.gq-line{font-size:12.5px;color:#4a382c;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.gq-line b{color:#22130a;font-weight:600}
.gq-now code{font:500 11px var(--mono);color:#7a6656;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block}
.gq-node.on .gq-foot{flex-direction:row;justify-content:space-between;gap:8px;color:#7a6656}
.gq-node.on .gq-foot b{color:#22130a}
/* The GPU's workspace: its history is on a dark stage in either theme, as a 3D picture is. */
button.gq-gpu{font:inherit;text-align:left;cursor:pointer;color:inherit}
button.gq-gpu:hover,button.gq-gpu:focus-visible{border-color:#ffd2a8;outline:none;box-shadow:0 0 40px rgba(255,160,80,.4)}
.gq-gpu .gq-bar{display:block}
.gq-gpu.gh-card{width:auto;font-family:var(--sans)}
.gq-gpu.gh-card strong{font-size:50px}
.gq-gpu.gh-card dl{font-size:11.5px;gap:3px 10px}
.gh-now{display:grid;gap:5px;text-align:left;width:100%;border-radius:12px;border:1px solid #ffb872;background:linear-gradient(#fff8ee,#fbe9d2);color:#22130a;padding:11px 12px;cursor:pointer;font:inherit}
.gh-now:hover,.gh-now:focus-visible{border-color:#ff8a4c;outline:none}
.gh-now .row{font:600 10.5px var(--mono);letter-spacing:.06em;text-transform:uppercase;color:#c2410c}
.gh-now .row b{font:700 13px var(--mono);color:#0f7f95;letter-spacing:0;margin-right:4px}
.gh-now .q{color:#22130a;font:400 17px/1.15 var(--serif);display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}
.gh-now .sub{font:500 11px var(--mono);color:#7a6656}
.gh-next{display:block}
.gh{max-width:1100px;margin:0 auto;display:grid;grid-template-columns:minmax(0,1fr);gap:12px;background:#1a140f;color:#f3efe7;border-radius:14px;padding:18px 18px 16px;font:14px/1.45 var(--sans);--serif:var(--font-instrument-serif),'Instrument Serif',Georgia,serif;--sans:var(--font-geist-sans),Geist,system-ui,sans-serif;--mono:var(--font-geist-mono),'Geist Mono',ui-monospace,monospace}
.gh h2{margin:0;font:400 30px/1.1 var(--serif);color:#f3efe7}
.gh h2 em{color:#ffd2a8;font-style:italic}
.gh-row{display:flex;flex-wrap:wrap;gap:8px 10px;align-items:center}
.gh-seg{display:inline-flex;border:1px solid rgba(255,255,255,.16);border-radius:999px;padding:2px;background:rgba(255,255,255,.03)}
.gh-seg button{border:0;background:none;border-radius:999px;padding:4px 12px;font:500 12px var(--mono);cursor:pointer;color:#a9998a}
.gh-seg button[aria-pressed=true]{background:#ecd9c5;color:#22130a}
.gh-seg button:focus-visible,.gh-btn:focus-visible,.gh-tog:focus-visible{outline:2px solid #ffb872;outline-offset:2px}
.gh-live{margin-left:auto;display:inline-flex;align-items:center;gap:6px;font:600 10px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:#7fe0aa}
.gh-live i{width:7px;height:7px;border-radius:50%;background:#57c78a;box-shadow:0 0 0 3px rgba(87,199,138,.2)}
.gh-live.off{color:#a9998a}.gh-live.off i{background:#a9998a;box-shadow:none}
.gh-btn{border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.04);color:#f3efe7;border-radius:999px;padding:4px 13px;font:500 12px var(--sans);cursor:pointer}
.gh-btn:hover{border-color:#ffd2a8}
.gh-tog{display:inline-flex;align-items:center;gap:7px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.03);border-radius:999px;padding:4px 11px 4px 9px;font:500 12.5px var(--sans);cursor:pointer;color:#a9998a}
.gh-tog i{width:10px;height:10px;border-radius:3px;border:2px solid var(--c);flex:none}
.gh-tog b{font:500 11px var(--mono);color:inherit;font-variant-numeric:tabular-nums}
.gh-tog[aria-pressed=true]{color:#f3efe7;border-color:var(--c);background:color-mix(in srgb,var(--c) 13%,transparent)}
.gh-tog[aria-pressed=true] i{background:var(--c)}
.gh-quiet{margin:0;color:#a9998a;font-size:13.5px}
.gh-plot{position:relative;height:320px;touch-action:pan-y;cursor:crosshair}
.gh-plot svg{display:block;width:100%;height:100%}
.gh-y{position:absolute;left:0;width:38px;text-align:right;transform:translateY(-50%);font:500 10px var(--mono);color:#a9998a;pointer-events:none}
.gh-dot{position:absolute;width:10px;height:10px;border-radius:50%;background:var(--c);border:2px solid #1a140f;transform:translate(-50%,-50%);pointer-events:none}
.gh-cross{position:absolute;top:0;bottom:0;width:1px;background:rgba(255,210,168,.6);pointer-events:none}
.gh-tip{position:absolute;top:8px;z-index:3;min-width:230px;border:1px solid rgba(255,210,168,.4);border-radius:10px;background:rgba(15,11,8,.95);padding:8px 10px;pointer-events:none;box-shadow:0 10px 30px rgba(0,0,0,.5)}
.gh-tip .t{font:600 10.5px var(--mono);letter-spacing:.06em;text-transform:uppercase;color:#ffd2a8;margin-bottom:4px}
.gh-tip .r{display:flex;align-items:center;gap:7px;font-size:12.5px;color:#d8cdbf}
.gh-tip .r.dim{color:#8d7f72}
.gh-tip .r i{width:9px;height:9px;border-radius:3px;background:var(--c);flex:none}
.gh-tip .r.dim i{background:none;border:2px solid var(--c)}
.gh-tip .r b{margin-left:auto;font:600 12px var(--mono);color:#f3efe7;font-variant-numeric:tabular-nums;white-space:nowrap}
.gh-tip .r.dim b{color:#b3a596;font-weight:500}
.gh-tip .r small{width:38px;text-align:right;font:500 10.5px var(--mono);color:#a9998a}
.gh-tip .on{margin-top:5px;padding-top:5px;border-top:1px solid rgba(255,255,255,.1);font-size:12px;color:#a9998a;max-width:300px}
.gh-tip .on:empty{display:none}
.gh-tip .on b{color:#f3efe7;font-weight:500}
.gh-axis{position:relative;height:18px;margin-top:-6px}
.gh-axis span{position:absolute;top:0;transform:translateX(-50%);font:500 10px var(--mono);color:#a9998a;white-space:nowrap}
.gh-axis .now{transform:translateX(-100%);color:#ffd2a8}
.gh-label{margin:2px 0 -6px 4.6%;font:600 10px var(--mono);letter-spacing:.1em;text-transform:uppercase;color:#c98a55}
.gh-strip{position:relative}
.gh-strip:before{content:"";position:absolute;left:4.6%;right:1.2%;top:3px;bottom:3px;border-radius:5px;background:rgba(255,255,255,.05)}
.gh-strip>*{position:absolute;top:3px;bottom:3px;border:0;border-radius:4px;padding:0;font:700 10.5px var(--mono);color:#12100e;text-align:center;line-height:20px;overflow:hidden}
.gh .gh-strip>*{color:#12100e}
.gh-strip button{cursor:pointer}
.gh-strip button:hover,.gh-strip button:focus-visible{filter:brightness(1.2);outline:none}
.gh-note{margin:0;font-size:12.5px;color:#a9998a}
.gh-tablewrap{overflow-x:auto}
.gh table{border-collapse:collapse;width:100%;font:500 12px var(--mono);font-variant-numeric:tabular-nums}
.gh th,.gh td{padding:6px 10px;text-align:right;border-bottom:1px solid rgba(255,255,255,.08);white-space:nowrap}
.gh th{font-weight:600;color:#a9998a;font-size:10.5px;letter-spacing:.06em;text-transform:uppercase}
.gh th:first-child,.gh td:first-child{text-align:left}
@media (prefers-reduced-motion:no-preference){.gq-node.on .gq-state:before{animation:gq-beat 1.8s ease-in-out infinite}}
@keyframes gq-beat{50%{box-shadow:0 0 0 6px rgba(226,89,28,0)}}
`;

// The charts band under the dark theme, written by hand rather than turned by darkCss(): the charts' colours are the
// --xc- tokens (the canvas reads them too, so --xc-bg is the workspace's dark ground, for the halos behind its labels),
// and the series keep one set chosen to stay apart for colour-blind eyes on dark. The band's own words, which darkCss()
// turns a little too dim on this ground, are lifted to read.
const CHARTS_DARK_CSS = `
${CHART_DARK_CSS}.dark :is(.xw-live,.xw-top){--xa:#c46e39}
.dark .xw-live :is(.xw-dim,.xw-foot,.xw-chart-none){color:#9c8d7f}
.dark .xw-live .xw-stale{color:#a37e2d}
`;

// The Planned workspace's sheet (PlannedWorkspace.tsx): the planned experiments as cards on the workspace's ground,
// white in daylight and the history's dark cards under .dark, written out for both (darkCss() turns only .xp/.xw/.xo).
// And the way back to it, "‹ Planned", at the top-left of an unstarted experiment's workspace (TaskPane's `back`).
const PLANNED_CSS = `
.xb-planned{cursor:pointer}
.srp .srw-bar .srw-up{gap:3px;padding:0 13px 0 8px;font-weight:600}
.srw-up span{font:300 22px/1 var(--sans);margin-top:-3px}
.srp .srw-back.srw-up{width:auto;display:inline-flex;align-items:center;gap:1px;padding:0 10px 2px 6px;font:500 15px var(--sans)}
.srp .srw-back.srw-up span{font:300 34px/1 var(--sans);margin-top:-4px}
.srp .srw-back.srw-shut{width:44px;font:400 19px/1 var(--sans)}
.xq{max-width:1100px;margin:0 auto;display:grid;grid-template-columns:minmax(0,1fr);gap:14px;color:#22130a;font:14px/1.45 var(--sans)}
.xq-head{display:grid;gap:4px}
.xq-head h2{margin:0;font:400 30px/1.1 var(--serif);letter-spacing:-.01em;color:#22130a}
.xq-head h2 em{font-style:italic;color:#a8541c}
.xq-head p{margin:0;max-width:70ch;color:#7a6656;font-size:13.5px}
.xq-dirs{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.xq-dir{--c:#7a6656;display:inline-flex;align-items:center;gap:7px;font:500 12.5px var(--sans);color:#22130a;background:#fff;border:1px solid rgba(60,30,10,.16);border-radius:999px;padding:4px 11px 4px 9px;cursor:pointer}
.xq-dir:first-child{padding-left:12px}
.xq-dir i{width:9px;height:9px;border-radius:50%;background:var(--c);flex:none}
.xq-dir small{font:11px var(--mono);color:#9a8676}
.xq-dir[aria-pressed=true]{border-color:var(--c);background:color-mix(in srgb,var(--c) 16%,#fff)}
.xq-dir:hover,.xq-dir:focus-visible{border-color:#e07a3a;outline:none}
.xq-quiet{margin:0;color:#7a6656;font-size:14px}
.xq-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,270px),1fr));gap:14px;align-items:start}
.xq-card{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;align-content:start;min-width:0;box-sizing:border-box;padding:8px 8px 13px;text-align:left;color:inherit;font:inherit;background:#fff;border:1px solid rgba(60,30,10,.13);border-radius:14px;box-shadow:0 1px 2px rgba(80,40,10,.06),0 10px 26px -20px rgba(80,40,10,.45);cursor:pointer}
.xq-card:hover,.xq-card:focus-visible{border-color:var(--c);outline:none;box-shadow:0 0 0 1px var(--c),0 12px 30px -20px rgba(80,40,10,.5)}
.xq-pic.xh-pic{display:block;width:100%;height:auto;aspect-ratio:16/7;border-radius:9px}
.xq-text{display:grid;grid-template-columns:minmax(0,1fr);gap:6px;padding:0 6px}
.xq-of{display:inline-flex;align-items:center;gap:7px;font:500 11.5px var(--mono);color:#7a6656}
.xq-of i{width:8px;height:8px;border-radius:50%;background:var(--c);flex:none}
.xq-q{font:400 21px/1.15 var(--serif);letter-spacing:-.005em;color:#22130a;text-wrap:balance}
.xq-d{font-size:13.5px;color:#4a382c;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.xq-on{font-size:12.5px;color:#7a6656;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.xq-note{font:italic 13px/1.4 var(--sans);color:#5d4a3c;border-left:2px solid var(--c);padding-left:8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.xq-tags{display:flex;flex-wrap:wrap;gap:5px;margin-top:2px}
.xq-tag{font:600 9.5px var(--mono);letter-spacing:.07em;text-transform:uppercase;border-radius:5px;padding:2px 7px}
.xq-tag.wait{background:#fdeacc;color:#9a4a12}
.xq-tag.ok{background:rgba(31,122,74,.13);color:#1f7a4a}
.xq-tag.flag{background:#c2410c;color:#fff}
.xq-card.xq-plan{place-content:center;justify-items:center;gap:4px;min-height:120px;padding:18px;text-align:center;background:none;border:1.5px dashed rgba(60,30,10,.22);box-shadow:none;color:#7a6656}
.xq-plan span{font:500 14px var(--sans);color:#5d4a3c}
.xq-plan small{font-size:12px;max-width:30ch}
.xq-card.xq-plan:hover,.xq-card.xq-plan:focus-visible{border-color:#e07a3a;box-shadow:none}
.xq-plan:disabled{opacity:.6;cursor:default}
.xq-err{margin:0;color:#a3361a;font-size:13px}
.xq-counts{display:flex;flex-wrap:wrap;gap:6px 14px;margin:0;padding:0;list-style:none;font:500 12.5px var(--sans)}
.xq-counts b{margin-left:4px;font:600 11.5px var(--mono);color:#7a6656}
.xq-pills{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.xq-find{margin-left:auto;box-sizing:border-box;width:min(230px,100%);font:13px var(--sans);color:#22130a;background:#fff;border:1px solid rgba(60,30,10,.16);border-radius:999px;padding:5px 13px}
.xq-find::placeholder{color:#9a8676}
.xq-find:focus{outline:none;border-color:#e07a3a}
@media (max-width:600px){.xq-find{margin-left:0;width:100%}}
.xq-pn{margin-left:auto;font:600 10.5px var(--mono);letter-spacing:.06em;color:#9a8676;border:1px dashed rgba(60,30,10,.28);border-radius:5px;padding:1px 6px}
.dark .xq{color:#f3efe7}
.dark .xq-head h2{color:#f3efe7}
.dark .xq-head h2 em{color:#ffd2a8}
.dark :is(.xq-head p,.xq-quiet,.xq-of,.xq-on){color:#a9998a}
.dark .xq-dir{color:#f3efe7;background:rgba(255,255,255,.04);border-color:rgba(255,255,255,.14)}
.dark .xq-dir small{color:#a9998a}
.dark .xq-dir[aria-pressed=true]{border-color:var(--c);background:color-mix(in srgb,var(--c) 14%,transparent)}
.dark .xq-dir:first-child{--c:#e9dcc6}
.dark .xq-dir:hover,.dark .xq-dir:focus-visible{border-color:#ffd2a8}
.dark .xq-card{background:#1a140f;border-color:rgba(255,255,255,.12);box-shadow:0 10px 26px -18px rgba(0,0,0,.8)}
.dark .xq-card:hover,.dark .xq-card:focus-visible{background:#211912;border-color:var(--c);box-shadow:0 0 0 1px var(--c),0 12px 30px -18px rgba(0,0,0,.85)}
.dark .xq-q{color:#f3efe7}
.dark .xq-d{color:#cdbfb2}
.dark .xq-note{color:#d8c8b8}
.dark .xq-tag.wait{background:rgba(255,210,168,.15);color:#ffd2a8}
.dark .xq-tag.ok{background:rgba(87,199,138,.15);color:#8fe0b0}
.dark .xq-tag.flag{background:#ff8a4c;color:#1a0d05}
.dark .xq-card.xq-plan{background:none;border-color:rgba(255,255,255,.2);color:#a9998a;box-shadow:none}
.dark .xq-plan span{color:#e9dcc6}
.dark .xq-card.xq-plan:hover,.dark .xq-card.xq-plan:focus-visible{border-color:#ffd2a8}
.dark .xq-err{color:#ffb4a6}
.dark .xq-counts b{color:#a9998a}
.dark .xq-find{color:#f3efe7;background:rgba(255,255,255,.04);border-color:rgba(255,255,255,.14)}
.dark .xq-find::placeholder{color:#8a7c70}
.dark .xq-find:focus{border-color:#ffd2a8}
.dark .xq-pn{color:#a9998a;border-color:rgba(255,255,255,.22)}
`;

// The project's own chats (ProjectChat.tsx): a pill on the sky beside "+ Experiment", on the sky's glass in both
// themes, and the pane it opens at the right of the page, over it. The pane is a workspace's OpenClaw side alone:
// the same daylight ground, bar and chats (PANE_CSS draws them, and turns them over for the dark theme).
const PROJECT_CHAT_CSS = `
.xs-ask{display:inline-flex;align-items:center;gap:8px;float:right;margin-right:8px;font:500 13px var(--sans);color:#f3efe7;background:rgba(10,14,24,.55);border:1px solid rgba(255,255,255,.2);border-radius:999px;padding:7px 14px 7px 10px;cursor:pointer;backdrop-filter:blur(6px);white-space:nowrap}
.xs-ask:hover,.xs-ask:focus-visible{border-color:#ffd2a8;outline:none}
.xs-ask[aria-pressed=true]{background:#ffd2a8;border-color:#ffd2a8;color:#1b0d05}
.xs-ask-of{color:rgba(243,239,231,.62)}
.xs-ask[aria-pressed=true] .xs-ask-of{color:rgba(27,13,5,.62)}
.xs-orb{flex:none;width:12px;height:12px;border-radius:50%;background:radial-gradient(circle at 34% 30%,#fff,#ffc98a 46%,#c2551b 100%);box-shadow:0 0 0 3px rgba(255,201,138,.16),0 0 10px 1px rgba(255,150,70,.45)}
.xs-orb.working{animation:srp-breathe 1.1s ease-in-out infinite}
.xs-ask em{flex:none;min-width:16px;height:16px;padding:0 4px;border-radius:999px;background:#ffd2a8;color:#1b0d05;font:600 10px/16px var(--mono);font-style:normal;text-align:center}
.xs-ask[aria-pressed=true] em{background:#1b0d05;color:#ffd2a8}
/* A phone: the orb alone, beside "+ Experiment", so the chips below keep their rows. */
.narrow .xs-ask{width:38px;height:38px;justify-content:center;margin-right:8px;padding:0;position:relative}
.narrow .xs-ask-l{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.narrow .xs-orb{width:16px;height:16px}
.narrow .xs-ask em{position:absolute;right:-4px;top:-4px}
.xpc{position:fixed;right:0;bottom:0;z-index:60;width:clamp(400px,30vw,520px);border-radius:18px 0 0 0;overflow:hidden;box-shadow:-30px 0 70px -34px rgba(0,0,0,.75),-1px 0 0 rgba(255,255,255,.35);animation:xpc-in .32s cubic-bezier(.22,.8,.24,1) both}
@keyframes xpc-in{from{transform:translateX(36px);opacity:0}}
@media (prefers-reduced-motion:reduce){.xpc{animation:none}}
.xpc>.srp{--sans:var(--font-geist-sans),Geist,system-ui,sans-serif;--mono:var(--font-geist-mono),'Geist Mono',ui-monospace,monospace;--serif:var(--font-instrument-serif),'Instrument Serif',Georgia,serif}
.xpc .srw-bar{padding:10px 12px 10px 18px}
.xpc .srw-name h1{font-size:24px}
.xpc .srp-eyebrow{gap:7px}
.xpc-orb{flex:none;width:9px;height:9px;border-radius:50%;background:radial-gradient(circle at 34% 30%,#fff,var(--glow) 46%,var(--a) 100%);box-shadow:0 0 0 3px var(--a-soft)}
.xpc .wide>.srw-chats{padding:10px 12px 12px}
.xpc.phone{top:0;left:0;width:auto;z-index:80;border-radius:0;box-shadow:none;animation-name:xpc-up}
@keyframes xpc-up{from{transform:translateY(24px);opacity:0}}
`;

// The workspace parts (the brief's head, the write-up, its post) follow the site's dark theme; the sky and the
// history under the horizon are night already.
export const EXPERIMENTS_CSS = DAYLIGHT_CSS + darkCss(DAYLIGHT_CSS, { under: '.dark', only: /\.(xp|xw|xo)(?![a-z])/, keep: /\.(xp-stage|look-scene|xh-pic|xw-tile|xw-cmd)(?![\w-])/ }) + CHARTS_DARK_CSS + PLANNED_CSS + PROJECT_CHAT_CSS;
