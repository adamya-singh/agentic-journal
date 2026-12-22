'use client';

// What a task opens to in Sunrise: its workspace, the whole window less a rim of sky.
// - Across the top, a bar: what the task is and when, Let go and Done, and the switches that fold the sides.
// - Left, the brief, folded away unless the screen is very wide: what OpenClaw says about the task (why it is easy,
//   what it already did), the facts of the task in one strip, what OpenClaw wants him to know, and everything else
//   the Journal knows, folded.
// - Middle, the surfaces, one tab each. A real file of the task (a `file` block of its work: the deck's PDF, a
//   document) is shown as it is (FileSurface), with what he will say under each page; a task with a file opens on
//   it. "Work" is what OpenClaw started, each block drawn as the thing it is (a
//   letter on paper, a slide lit on a stage, a page with a margin, a list to tick), saving itself as he works; with
//   nothing started it offers to have OpenClaw start it, or to start it himself. Every real link the task has is a
//   web tab, shown live in OpenClaw's own browser (BrowserSurface); he can paste an address for another.
//   Any tab closes (its ×, a middle-click, Delete) and comes back from the + menu; tabs are dragged into his own
//   order; and two can be seen at once, side by side, each side with its own strip (right-click a tab, or drag it to
//   the edge). How he left them is kept in this browser for the task (lib/workspace-tabs-layout.ts).
// - Right, OpenClaw's pane, about a third of the width: what it waits on him for (TaskWorkStrip), then his chats
//   with it about the task (WorkspaceChats). Folded away, the chats' composer stays in one line under the surface.
//   The sides are dragged wider or narrower by the grips between the panes.
// On a phone it is the whole screen, one part at a time: Brief (with Done and Let go at its foot), Work (the
// surfaces' tabs across its top) and Chat, chosen at the foot, and as tall as the keyboard leaves room for. Nothing here is invented: a task with no links has no web tabs and a task with no chats has none.
// The engine grows the pane out of the task's form; this fills it.
import { darkCss } from '@/lib/dark-css';
import { BRIEF_CSS } from '@/components/horizon/TaskBriefCard';
import { CHAT_CSS } from '@/components/horizon/BriefChat';
import React from 'react';
import { Markdown } from '../markdown/Markdown';
import { getCurrentDateISO } from '@/lib/current-date';
import type { BriefAction, BriefRelated, TaskBrief } from '@/lib/task-brief';
import type { ResolvedWork } from '@/lib/hook-work';
import type { IconName, Part } from '@/lib/shapes/catalog';
import { isActive, type FileBlock, type WorkBlock } from '@/lib/shapes/work';
import { iconOf, renderPart } from '@/lib/shapes/render';
import type { SunriseData } from '@/lib/sunrise/data';
import { confirmText, runBriefAction } from '@/components/horizon/brief-actions';
import { surfaceActivity, type ChatSurfaceRef, type SurfaceActivity } from '@/lib/task-chat';
import { fileKind } from '@/lib/task-files';
import { defaultSurfaceId, deriveSurfaces, fileSurfaceId, pageKey, readPastedPages, safeWebUrl, surfaceId, withoutPastedPage, type Surface, type WebSurface } from '@/lib/task-surfaces';
import { BROWSER_SURFACE_CSS, BrowserSurface, type OpenedTab } from './BrowserSurface';
import { CHATS_CSS, ChatsPanel, MiniChat, useTaskChats } from './WorkspaceChats';
import { FILE_SURFACE_CSS, FileSurface } from './FileSurface';
import { SESSIONS_PANEL_CSS, TaskSessions } from './WorkspaceSessions';
import { CODE_SESSIONS_CSS } from './code-sessions/styles';
import { useCodeSessions } from './code-sessions/useCodeSessions';
import { codeLinkOf } from '@/lib/code-sessions-ui';
import { TASK_WORK_CSS, TaskWorkStrip, useTaskWork } from './TaskWorkStrip';
import type { ThreadStep } from '@/lib/interviews/thread';
import { keptWords, type StepUndo } from '@/lib/sunrise/step-advance-view';
import { stageChip, stepLabel, stepSheetId, type ThreadWait } from '@/lib/sunrise/job-thread-view';
import { JOB_THREAD_CSS, shownMove, StepHead, ThreadOverview, ThreadRail, useJobThread, type MoveLine } from './JobThread';
import { PROJECT_RAIL_CSS, ProjectRail } from './ProjectRail';
import { POSTING_GUESS_CSS, PostingGuessLine } from './PostingGuessLine';
import { sameStep, workChecklist } from '@/lib/task-standing';
import {
  closedTabsKey, GROUP_MIN, groupOf, moveTab, nextAfterClose, otherGroup, placeTabs, ratioWithin, readClosedTabs, readTabsLayout, revealTab, settleTabs,
  showTab, splitTab, tabsLayoutKey, tabsLayoutToStore, viewTabs, withGone, withRatio, type TabGroup, type TabsLayout, type TabsView,
} from '@/lib/workspace-tabs-layout';
import { TabMenu, TabStrip, useTabDrag, type DropTarget, type MenuEntry, type StripTab } from './WorkspaceTabs';

const BRIEF_AND_WORK_CSS = `
/* Daylight, tinted by what the task is: a low sun in its colour, sky above it, and the work on top. */
.srp{--a:#c2551b;--glow:#ffc98a;--sky:#cfe4ff;--a-soft:color-mix(in srgb,var(--a) 14%,transparent);
  position:absolute;inset:0;display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr);overflow:hidden;color:#22130a;font:14px/1.5 var(--sans);isolation:isolate;
  background:radial-gradient(90% 70% at 14% 112%,var(--glow) 0%,color-mix(in srgb,var(--glow) 55%,transparent) 34%,transparent 62%),radial-gradient(70% 60% at 96% -8%,var(--sky) 0%,color-mix(in srgb,var(--sky) 50%,transparent) 40%,transparent 70%),linear-gradient(180deg,#fbfcff 0%,#fffaf5 55%,#fff4e8 100%)}
.srp::before{content:"";position:absolute;z-index:-1;left:-10%;bottom:-34%;width:60%;aspect-ratio:1;border-radius:50%;background:radial-gradient(circle,color-mix(in srgb,var(--a) 42%,transparent),transparent 68%);filter:blur(14px);pointer-events:none;animation:srp-drift 16s ease-in-out infinite alternate}
.srp::after{content:"";position:absolute;z-index:-1;right:-14%;top:-30%;width:48%;aspect-ratio:1;border-radius:50%;background:radial-gradient(circle,color-mix(in srgb,var(--sky) 80%,transparent),transparent 66%);filter:blur(18px);pointer-events:none;animation:srp-drift 21s ease-in-out infinite alternate-reverse}
.srp-glass{background:linear-gradient(180deg,rgba(255,255,255,.72),rgba(255,255,255,.46));backdrop-filter:blur(22px) saturate(1.5);-webkit-backdrop-filter:blur(22px) saturate(1.5);border:1px solid rgba(255,255,255,.95);border-radius:20px;
  box-shadow:inset 0 1px 0 #fff,inset 0 -1px 0 rgba(255,255,255,.4),0 18px 44px -26px rgba(120,60,10,.55),0 2px 6px -3px rgba(120,60,10,.18)}

/* The bar: what it is and when, quietly, and the ways out. */
.srp-bar{display:flex;align-items:center;gap:12px;padding:14px 16px 4px 22px}
.srp-eyebrow{flex:1;min-width:0;overflow:hidden;display:flex;align-items:center;gap:8px;font:500 10.5px var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--a);white-space:nowrap}
.srp-eyebrow .icon{flex:none;width:15px;height:15px;color:var(--a)}
.srp-name{flex:1 1 0;min-width:60px;overflow:hidden;text-overflow:ellipsis;letter-spacing:0;text-transform:none;font:500 13px var(--sans);color:#5b4230}
.srp-due{flex:none;letter-spacing:.04em;text-transform:none;font:500 11.5px var(--mono);padding:2px 9px;border-radius:999px;background:rgba(255,255,255,.7);border:1px solid color-mix(in srgb,var(--a) 28%,transparent);color:#4a2a14}
.srp-due.soon{background:var(--a);border-color:var(--a);color:#fff}
.srp-due.over{background:#22130a;border-color:#22130a;color:#ffd9b8}
.srp-where{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;letter-spacing:.02em;text-transform:none;font:12px var(--sans);color:#6a4a32}
.srp-acts{flex:none;display:flex;gap:8px;align-items:center}
.srp-acts button{border:1px solid rgba(60,30,10,.16);background:rgba(255,255,255,.6);border-radius:999px;padding:7px 15px;font:500 13px var(--sans);cursor:pointer;color:#22130a;transition:transform .15s ease,border-color .15s ease,background .15s ease}
.srp-acts button:hover{border-color:var(--a);background:#fff;transform:translateY(-1px)}
.srp-acts button:disabled{opacity:.5;cursor:default;transform:none}
.srp-acts .doneb{background:#22130a;color:#fff6ec;border-color:#22130a;box-shadow:0 8px 18px -10px rgba(34,19,10,.8)}
.srp-acts .doneb:hover{background:#3a2112;border-color:#3a2112}
.srp-acts .x{width:36px;height:36px;padding:0;display:grid;place-items:center;font-size:15px}

/* One column that scrolls: OpenClaw speaks, then the work, then the rest. */
.srp-scroll{min-height:0;overflow:auto;overscroll-behavior:contain;padding:10px 26px 104px}
.srp-col{max-width:760px;margin:0 auto;display:grid;grid-template-columns:minmax(0,1fr);gap:20px}
.scene-deck .srp-col,.scene-pick .srp-col,.srp.desk .srp-col{max-width:900px}
.wide.scene-deck .srp-col{max-width:1120px}
.scene-letter:not(.desk) .srp-col,.scene-verdict .srp-col{max-width:680px}

/* OpenClaw speaks first. */
.srp-say{display:grid;grid-template-columns:auto minmax(0,1fr);gap:0 18px;align-items:start;padding-top:10px}
.srp-orb{width:32px;height:32px;margin-top:20px;border-radius:50%;background:radial-gradient(circle at 34% 30%,#fff,var(--glow) 46%,var(--a) 100%);box-shadow:0 0 0 6px var(--a-soft),0 0 30px 6px color-mix(in srgb,var(--a) 38%,transparent);animation:srp-breathe 4.4s ease-in-out infinite}
.srp-orb.busy{animation-duration:1.1s}
.srp-who{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font:500 10.5px var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--a)}
.srp-who em{font-style:normal;letter-spacing:.02em;text-transform:none;color:#8a6a52}
.srp-who button{border:0;background:none;padding:0;cursor:pointer;font:500 11px var(--sans);letter-spacing:0;text-transform:none;color:var(--a);text-decoration:underline;text-underline-offset:3px}
.srp-say h2{margin:4px 0 0;font:400 clamp(27px,3vw,38px)/1.06 var(--serif);letter-spacing:-.008em;text-wrap:balance;animation:srp-up .55s .05s both}
.srp-say .why{margin:8px 0 0;max-width:60ch;font:400 16px/1.45 var(--sans);color:#4a3424;animation:srp-up .55s .16s both}
.srp-trail{display:flex;flex-wrap:wrap;gap:6px 8px;margin:14px 0 0;padding:0;list-style:none}
.srp-trail li{font:12.5px var(--sans);color:#3d2a1c;padding:3px 11px 3px 8px;border-radius:999px;background:rgba(255,255,255,.66);border:1px solid rgba(255,255,255,.95);box-shadow:0 1px 2px rgba(120,60,10,.08);animation:srp-pop .45s both}
.srp-trail li::before{content:"✓";color:#1f8a52;font-weight:700;margin-right:6px}
.srp-doors{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:16px;animation:srp-up .5s .5s both}
.srp .srp-door{display:inline-flex;align-items:baseline;gap:8px;padding:9px 17px;border-radius:999px;border:0;background:#22130a;color:#fff6ec;font:500 14px var(--sans);text-decoration:none;cursor:pointer;box-shadow:0 10px 22px -12px rgba(34,19,10,.8);transition:transform .15s ease}
.srp-door:hover{transform:translateY(-1px)}
.srp-door span{color:var(--glow)}
.srp-links{display:contents}
.srp-links a{display:inline-flex;align-items:baseline;gap:6px;max-width:260px;padding:6px 12px;border-radius:999px;background:rgba(255,255,255,.7);border:1px solid rgba(60,30,10,.14);color:#22130a;text-decoration:none;font-size:12.5px}
.srp-links a:hover{border-color:var(--a);background:#fff}
.srp-links a small{font:9.5px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--a)}
.srp-links a span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.srp-when{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:14px;font:13px var(--sans);color:#6a4426}
.srp .srp-chip{border:1px solid rgba(60,30,10,.18);background:rgba(255,255,255,.7);border-radius:999px;padding:4px 12px;font:500 12.5px var(--sans);cursor:pointer;color:#22130a}
.srp-chip:hover{border-color:var(--a);background:#fff}
.srp-chip:disabled{opacity:.5;cursor:default}
.srp-placed{margin:10px 0 0;font:12.5px/1.4 var(--sans);color:#8a6a52}
.srp-theirs{flex:none;padding:3px 10px;border-radius:999px;border:1px dashed rgba(20,110,98,.6);background:rgba(232,255,250,.7);color:#0d5c50;font:500 11.5px var(--sans);white-space:nowrap}
.srp-acts .approveb{border-color:rgba(20,110,98,.55);color:#0d5c50}
.srp-when input{border:1px solid rgba(60,30,10,.18);border-radius:999px;background:rgba(255,255,255,.8);color:#22130a;height:28px;padding:0 10px;font:12px var(--sans)}
.srp-err{margin:8px 0 0;color:#a3361a;font-size:12.5px}

/* What OpenClaw wants him to know before he starts: said, not boxed. */
.srp-asides{display:grid;gap:8px;animation:srp-up .5s .4s both}
.srp-flag{padding:1px 0 1px 14px;border-left:2px solid rgba(60,30,10,.16);font-size:14px;color:#5b4230}
.srp-flag.warn{border-left-color:var(--a);border-left-width:3px;color:#2e1808;font-weight:500}
.srp-flag.gap{border-left-style:dashed}
.srp-act{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:7px;font-size:12.5px;font-weight:400}
.srp-act pre{flex:1 1 100%;margin:0;padding:7px 9px;border-radius:9px;background:rgba(255,255,255,.7);white-space:pre-wrap;max-height:120px;overflow:auto;font:12px/1.4 var(--sans)}
.srp-act .ok{color:#1f7a4a;font-weight:500}
.srp-act .err{color:#a3361a}
.srp-oc{margin-left:6px;font:9.5px var(--mono);font-weight:400;letter-spacing:.04em;color:#a08268;white-space:nowrap}

/* The facts of it, large, in one strip; and the stages to it as a path. */
.srp-ribbon{display:flex;flex-wrap:wrap;gap:12px 0;padding:14px 0;border-top:1px solid rgba(60,30,10,.12);border-bottom:1px solid rgba(60,30,10,.12);animation:srp-up .5s .3s both}
.srp-ribbon div{flex:1 1 140px;min-width:0;padding:0 18px;border-left:1px solid rgba(60,30,10,.1)}
.srp-ribbon div:first-child{padding-left:0;border-left:0}
.srp-ribbon b{display:block;font:400 20px/1.2 var(--serif);color:#22130a;overflow-wrap:anywhere}
.srp-ribbon span{display:block;margin-top:3px;font:500 9.5px var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--a)}
.srp-path{display:flex;align-items:flex-start;margin:0;padding:4px 0 0;list-style:none;animation:srp-up .5s .3s both}
.srp-path li{flex:1;min-width:0;position:relative;padding:22px 6px 0;text-align:center;font:500 13px/1.25 var(--sans);color:#7a5a42}
.srp-path li::before{content:"";position:absolute;z-index:1;top:3px;left:50%;width:12px;height:12px;margin-left:-6px;border-radius:50%;background:#fff;border:2px solid rgba(60,30,10,.3);box-sizing:border-box}
.srp-path li::after{content:"";position:absolute;top:8px;right:50%;width:100%;height:2px;background:rgba(60,30,10,.14)}
.srp-path li:first-child::after{display:none}
.srp-path li.did{color:#5b4230}
.srp-path li.did::before{background:#1f8a52;border-color:#1f8a52}
.srp-path li.did::after,.srp-path li.now::after{background:var(--a)}
.srp-path li.now{color:#22130a;font-weight:600}
.srp-path li.now::before{background:var(--a);border-color:var(--a);box-shadow:0 0 0 5px var(--a-soft);animation:srp-pulse 2.2s ease-in-out infinite}
.srp-path li small{display:block;margin-top:2px;font:11px var(--mono);font-weight:400;color:#8a6a52}
.srp-parts{--fg:#22130a;--sub:rgba(34,19,10,.62);--accent:var(--a);--line:rgba(60,30,10,.16);--fill:#fff;--soft:rgba(34,19,10,.08);--hot:#d2451a;--good:#1f7a4a;--good-soft:rgba(31,122,74,.13);display:grid;gap:12px;color:var(--fg);font-size:14px;animation:srp-up .5s .34s both}
.srp-parts .p-quote{font-size:21px;line-height:1.3}
.srp-parts .p-value b{font-size:40px}
.srp-parts .p-line{font-size:15px}

/* The work. Each block is an object he already knows how to use: a mail draft, a notes page, a list of
   reminders, a slide presenter, a form, a book. Its title bar says what it is and how it stands. */
.srp-work{display:grid;grid-template-columns:minmax(0,1fr);gap:18px;align-items:start;animation:srp-rise .65s .28s both}
.srp-work.again{animation:srp-up .22s both}
.srp-work.desk{grid-template-columns:minmax(0,1.75fr) minmax(0,1fr)}
.srp-work.desk.listfirst{grid-template-columns:minmax(0,1fr) minmax(0,1.75fr)}
.srp-work.desk>.srp-jumprow,.srp-work.desk>.srp-foot{grid-column:1/-1}
.srp-jumprow{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px}
.srp .srp-jump{display:inline-flex;align-items:center;gap:10px;max-width:100%;padding:9px 18px 9px 12px;border-radius:999px;cursor:pointer;text-align:left;color:#fff;font:600 14.5px var(--sans);border:1px solid color-mix(in srgb,var(--a) 70%,#000);
  background:linear-gradient(180deg,color-mix(in srgb,var(--a) 78%,#fff) 0%,var(--a) 52%,color-mix(in srgb,var(--a) 88%,#000) 100%);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.55),inset 0 -1px 0 rgba(0,0,0,.18),0 2px 0 color-mix(in srgb,var(--a) 60%,#000),0 12px 22px -12px color-mix(in srgb,var(--a) 90%,#000);transition:transform .08s ease,box-shadow .08s ease}
.srp-jump:hover{filter:brightness(1.06)}
.srp-jump:active{transform:translateY(2px);box-shadow:inset 0 2px 4px rgba(0,0,0,.3),0 0 0 color-mix(in srgb,var(--a) 60%,#000)}
.srp-jump .play{flex:none;width:22px;height:22px;border-radius:50%;background:rgba(255,255,255,.95);color:var(--a);display:grid;place-items:center;font-size:10px;padding-left:2px;box-shadow:0 1px 2px rgba(0,0,0,.25)}
.srp-jump span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.srp-jumprow a,.srp-under a{color:var(--a);text-decoration:none;font:500 12.5px var(--sans);white-space:nowrap}
.srp-jumprow a:hover,.srp-under a:hover{text-decoration:underline}
.srp-lab{display:flex;align-items:baseline;gap:10px;margin-bottom:8px;font:500 9.5px var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--a)}
.srp-foot{display:flex;flex-wrap:wrap;gap:8px;align-items:center;font:12px var(--sans);color:#7a5a42}

/* A window: the object's frame. The bar names it and shows its state; nothing on it is for show. */
.srp-win{min-width:0;border-radius:13px;overflow:hidden;background:#fff;border:1px solid rgba(40,22,10,.2);box-shadow:inset 0 1px 0 #fff,0 34px 60px -34px rgba(40,22,10,.6),0 4px 10px -3px rgba(40,22,10,.16)}
.srp-title{display:flex;align-items:center;gap:8px;min-height:34px;padding:0 12px;border-bottom:1px solid rgba(40,22,10,.14);background:linear-gradient(180deg,#fbf9f6,#ece6de);box-shadow:inset 0 1px 0 #fff;font:600 12.5px var(--sans);color:#3a2616}
.srp-title .icon{flex:none;width:15px;height:15px;color:var(--a)}
.srp-title b{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.srp-title .r{margin-left:auto;flex:none;display:flex;align-items:center;gap:8px;font:500 11px var(--mono);color:#8a6a52;white-space:nowrap}
.srp-title .r .led{width:7px;height:7px;border-radius:50%;background:#2aa860;box-shadow:0 0 0 2px rgba(42,168,96,.2)}
.srp-title .r .led.busy{background:#e0a020;box-shadow:0 0 0 2px rgba(224,160,32,.25);animation:srp-pulse 1s ease-in-out infinite}
.srp-title .r .led.bad{background:#d2451a;box-shadow:0 0 0 2px rgba(210,69,26,.2)}
.srp-body{padding:16px 20px 18px}
.srp-under{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding:10px 14px;border-top:1px solid rgba(40,22,10,.1);background:linear-gradient(180deg,#f8f5f1,#f0ebe4);font:12px var(--sans);color:#7a5a42}
.srp-under .sp{margin-left:auto}
/* Notes: a yellow bar, warm paper, a margin line. */
.win-notes .srp-title{background:linear-gradient(180deg,#ffeaa6,#ffd766);border-bottom-color:rgba(120,90,0,.25)}
.win-notes .srp-title .icon{color:#8a6500}
.win-notes{background:#fffdf2}
.win-notes .srp-body{padding:20px 26px 24px 54px;background:linear-gradient(90deg,transparent 37px,rgba(214,90,70,.38) 37px,rgba(214,90,70,.38) 38.5px,transparent 38.5px)}
/* Reminders: a clean list, one row per thing, and a pip for each. */
.win-list .srp-body{padding:6px 8px 8px}
.srp-pips{display:flex;gap:4px;align-items:center}
.srp-pips i{width:9px;height:9px;border-radius:50%;background:rgba(40,22,10,.08);box-shadow:inset 0 1px 2px rgba(40,22,10,.28);transition:background .25s ease}
.srp-pips i.on{background:radial-gradient(circle at 35% 30%,#8ff0b6,#1f9a58);box-shadow:inset 0 -1px 1px rgba(0,0,0,.2),0 0 0 1px rgba(31,138,82,.35)}
.win-list .srp-line{padding:9px 10px;margin:0;border-radius:9px}
.win-list .srp-line+.srp-line{box-shadow:0 -1px 0 rgba(40,22,10,.07)}
.win-list .srp-line textarea,.win-list .srp-line .shown{font-size:15px;line-height:1.45}
/* Mail: who, about what, the words, and that it has gone nowhere yet. */
.win-mail .srp-title{background:linear-gradient(180deg,#f4f8ff,#dfe9fb)}
.win-mail .srp-title .r{color:var(--a);font-weight:600;letter-spacing:.06em;text-transform:uppercase}
.srp-letter label{display:grid;grid-template-columns:64px minmax(0,1fr);align-items:baseline;padding:8px 20px;border-bottom:1px solid rgba(40,22,10,.09);font:12px var(--sans);color:#8a6a52}
.srp-letter label input,.srp-slides .ttl{width:100%;border:0;outline:0;background:transparent;color:#22130a;font:14.5px var(--sans);padding:2px 0}
.srp-letter .srp-body{padding:20px 26px 22px}
.srp-letter .srp-line textarea,.srp-letter .srp-line .shown{font:400 17px/1.6 var(--serif)}
/* A problem on squared paper. */
.win-problem .srp-body{background:linear-gradient(rgba(60,110,190,.08) 1px,transparent 1px) 0 0/100% 24px,linear-gradient(90deg,rgba(60,110,190,.08) 1px,transparent 1px) 0 0/24px 100%,#fdfefe}
.srp-problem .prompt{margin:0 0 10px;font:400 22px/1.3 var(--serif);color:#22130a;white-space:pre-wrap}
.srp-problem pre{margin:0 0 12px;padding:10px 12px;border-radius:10px;background:#22130a;color:#ffe9d2;font:12.5px/1.55 var(--mono);overflow:auto;white-space:pre}
.srp-problem .srp-line textarea,.srp-problem .srp-line .shown{font:15px/1.6 var(--mono)}
/* A form: labels on the left, wells to type in, and a mark on what only he can answer. */
.win-form{background:#f4f1ec}
.srp-fields label{display:grid;grid-template-columns:minmax(110px,32%) minmax(0,1fr);gap:4px 14px;align-items:center;padding:6px 0;font:13px var(--sans);color:#5b4230}
.srp-fields label>span{text-align:right}
.srp-fields input{width:100%;border:1px solid rgba(40,22,10,.22);border-radius:7px;outline:0;padding:7px 10px;background:#fff;color:#22130a;font:14.5px var(--sans);box-shadow:inset 0 1px 2px rgba(40,22,10,.14)}
.srp-fields input:focus{border-color:var(--a);box-shadow:inset 0 1px 2px rgba(40,22,10,.14),0 0 0 3px color-mix(in srgb,var(--a) 28%,transparent)}
.srp-fields label.needs input{border-color:var(--a);background:color-mix(in srgb,var(--a) 6%,#fff)}
.srp-fields label i{grid-column:2;font:500 11px var(--sans);font-style:normal;color:var(--a)}
/* A choice: big tiles that press in, one at a time. */
.srp-choices .prompt{margin:0 0 10px 2px;font:400 22px/1.25 var(--serif)}
.srp-choices .opts{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}
.srp-choices .opts button{position:relative;display:flex;flex-direction:column;gap:6px;text-align:left;padding:16px 16px 14px 44px;cursor:pointer;color:#22130a;font:13px/1.4 var(--sans);border-radius:14px;border:1px solid rgba(40,22,10,.2);background:linear-gradient(180deg,#fff,#f4efe9);box-shadow:inset 0 1px 0 #fff,0 3px 0 rgba(40,22,10,.14),0 14px 24px -16px rgba(40,22,10,.5);transition:transform .08s ease,box-shadow .08s ease}
.srp-choices .opts button::before{content:"";position:absolute;left:14px;top:18px;width:18px;height:18px;border-radius:50%;background:#fff;border:1.5px solid rgba(40,22,10,.35);box-shadow:inset 0 1px 2px rgba(40,22,10,.2);box-sizing:border-box}
.srp-choices .opts button:hover{transform:translateY(-1px)}
.srp-choices .opts button:active,.srp-choices .opts button.on{transform:translateY(3px);box-shadow:inset 0 2px 5px rgba(40,22,10,.18),0 0 0 2px var(--a)}
.srp-choices .opts button.on{background:color-mix(in srgb,var(--a) 7%,#fff)}
.srp-choices .opts button.on::before{border-color:var(--a);background:radial-gradient(circle,var(--a) 0 42%,#fff 46%)}
.srp-choices .opts b{font:400 21px/1.15 var(--serif)}
.srp-choices .opts span{color:#5b4230}
.srp-choices .opts ul{margin:0;padding-left:16px;color:#5b4230;font-size:12.5px}
/* A presenter: the slides down the side, the one being worked on lit, and what he will say under it. */
.win-deck{background:#231a2b;border-color:#120c18}
.win-deck .srp-title{background:linear-gradient(180deg,#4a3b58,#32263f);border-bottom-color:#120c18;box-shadow:inset 0 1px 0 rgba(255,255,255,.18);color:#f1e8ff}
.win-deck .srp-title .icon{color:var(--glow)}
.win-deck .srp-title .r{color:rgba(255,255,255,.6)}
.srp-slides{display:grid;grid-template-columns:150px minmax(0,1fr)}
.srp-slides .strip{display:flex;flex-direction:column;gap:10px;padding:14px 12px;background:rgba(0,0,0,.28);border-right:1px solid rgba(0,0,0,.4);overflow:auto}
.srp-slides .strip button{position:relative;aspect-ratio:16/9;display:flex;align-items:flex-end;text-align:left;padding:6px 7px;margin-left:16px;border-radius:4px;border:2px solid transparent;background:#fffefb;cursor:pointer;color:#3d2a1c;font:500 9.5px/1.2 var(--sans);box-shadow:0 2px 6px rgba(0,0,0,.5)}
.srp-slides .strip button small{position:absolute;left:-18px;top:2px;font:10px var(--mono);color:rgba(255,255,255,.6)}
.srp-slides .strip button span{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.srp-slides .strip button.on{border-color:var(--glow);box-shadow:0 0 0 2px color-mix(in srgb,var(--a) 70%,transparent),0 2px 8px rgba(0,0,0,.5)}
.srp-slides .strip button.on small{color:var(--glow)}
.srp-slides .stage{min-width:0;padding:22px 26px 16px}
.srp-slides .slide{aspect-ratio:16/9;display:flex;flex-direction:column;gap:8px;overflow:auto;padding:24px 28px;border-radius:5px;background:#fffefb;box-shadow:0 0 0 1px rgba(255,255,255,.15),0 0 60px 4px color-mix(in srgb,var(--glow) 40%,transparent)}
.srp-slides .ttl{font:400 28px/1.12 var(--serif);padding:0}
.srp-slides .slide .srp-doc{flex:1}
.srp-slides .notes{display:grid;gap:4px;margin-top:14px;font:500 9.5px var(--mono);letter-spacing:.12em;text-transform:uppercase;color:rgba(255,255,255,.55)}
.srp-slides .notes textarea{resize:vertical;border:0;outline:0;background:transparent;color:rgba(255,255,255,.9);font:14px/1.5 var(--sans);letter-spacing:0;text-transform:none}
.srp-slides .notes textarea::placeholder{color:rgba(255,255,255,.35)}
/* A timer: the time left, big, and its steps. */
.srp-timer{display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px 18px;align-items:center}
.srp-timer .face{grid-row:1/3;width:140px;height:140px;border-radius:50%;display:grid;place-content:center;justify-items:center;background:radial-gradient(circle at 36% 28%,#fff,#f1ece6 70%);border:6px solid #3a2616;box-shadow:inset 0 2px 6px rgba(40,22,10,.3),0 10px 20px -10px rgba(40,22,10,.6)}
.srp-timer .face b{font:400 40px/1 var(--serif);font-variant-numeric:tabular-nums}
.srp-timer .face span{max-width:104px;text-align:center;font:10px var(--mono);letter-spacing:.06em;text-transform:uppercase;color:#6a4a32}
.srp-timer .ctl{display:flex;gap:8px;align-items:center}
.srp-timer .steps{grid-column:2;margin:0;padding:0;list-style:none;display:flex;flex-wrap:wrap;gap:6px;font-size:12.5px}
.srp-timer .steps li{padding:3px 10px;border-radius:999px;background:rgba(34,19,10,.06);color:#5b4230}
.srp-timer .steps li.now{background:#22130a;color:#fff6ec}
.srp-timer .steps li.did{text-decoration:line-through;color:#9a8676}
/* Something to read: the thing itself, with a passage from it and the way in. */
.srp-reading{display:grid;grid-template-columns:auto minmax(0,1fr);gap:10px 26px;align-items:center}
.srp-cover{grid-row:1/4;width:168px;min-height:224px;display:flex;flex-direction:column;justify-content:space-between;padding:18px 16px 16px;border-radius:4px 12px 12px 4px;color:#fff;background:linear-gradient(90deg,rgba(0,0,0,.28) 0,rgba(0,0,0,0) 9px),linear-gradient(160deg,color-mix(in srgb,var(--a) 82%,#000),var(--a) 55%,color-mix(in srgb,var(--a) 70%,#fff));box-shadow:inset 0 1px 0 rgba(255,255,255,.3),4px 4px 0 -1px #f4efe6,5px 5px 0 -1px rgba(40,22,10,.3),0 30px 50px -28px color-mix(in srgb,var(--a) 80%,#000);transform:rotate(-2deg);transition:transform .2s ease}
.srp-cover:hover{transform:rotate(0) translateY(-3px)}
.srp-cover b{font:400 20px/1.14 var(--serif);overflow-wrap:anywhere}
.srp-cover span{font:10.5px/1.35 var(--mono);opacity:.85}
.srp-reading blockquote{margin:0;font:italic 400 21px/1.36 var(--serif);color:#2e1c10}
.srp-reading .srp-btn{justify-self:start;text-decoration:none}
.srp-pic{padding:4px 0}
/* A verdict: the one thing left is to say so. */
.srp-verdict{display:flex;flex-wrap:wrap;align-items:center;gap:12px;animation:srp-up .5s .5s both}
.srp-verdict span{font:13px var(--sans);color:#7a5a42}

/* The document: every line is its own field, drawn as what it is. */
.srp-doc{display:grid;gap:1px}
.srp-line{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:start;column-gap:9px;padding:2px 8px;margin:0 -8px;border-radius:9px;transition:background .2s ease,box-shadow .2s ease}
.srp-line textarea{grid-column:2;display:block;width:100%;resize:none;overflow:hidden;border:0;outline:0;padding:0;margin:0;background:transparent;color:#22130a;font:15.5px/1.6 var(--sans)}
.srp-line textarea::placeholder{color:rgba(34,19,10,.3)}
.srp-line textarea,.srp-line .shown{grid-row:1}
.srp-line .shown{grid-column:2;pointer-events:none;white-space:pre-wrap;overflow-wrap:anywhere;color:#22130a;font:15.5px/1.6 var(--sans)}
.srp-line.p .shown{grid-column:1/-1}
.srp-line .shown b{font-weight:650}
.srp-line .shown mark{background:rgba(255,214,84,.55);color:inherit;border-radius:4px;padding:0 2px}
.srp-line .shown code{font:13.5px var(--mono);background:rgba(120,70,30,.09);border-radius:5px;padding:1px 4px}
.srp-line.rich:not(:focus-within) textarea{color:transparent}
.srp-line.rich:focus-within .shown{display:none}
.srp-line.done .shown{color:#9a8676;text-decoration:line-through}
.srp-line.rule:not(:focus-within){background:linear-gradient(rgba(120,70,30,.22),rgba(120,70,30,.22)) center/calc(100% - 16px) 1px no-repeat}
.srp-line.rule:not(:focus-within) textarea{color:transparent}
.srp-line .mk{grid-column:1;min-width:18px;padding-top:1px;font:15.5px/1.6 var(--sans);color:var(--a);text-align:right;user-select:none}
.srp-line.p .mk{display:none}
.srp-line.p textarea{grid-column:1/-1}
/* On a phone what is typed in is 16px or more: iOS zooms the page in on a smaller field when it is focused. */
.cols-1 .srp-line textarea,.cols-1 .srp-line .shown,.cols-1 .srp-line .mk{font-size:16px}
.cols-1 .srp-letter .srp-line textarea,.cols-1 .srp-letter .srp-line .shown{font-size:17px}
.srp-line.h1 textarea{font:400 30px/1.15 var(--serif);padding:4px 0 2px}
.srp-line.h2 textarea{font:400 23px/1.25 var(--serif);padding:8px 0 1px}
.srp-line.h3 textarea{font:600 12.5px/1.6 var(--sans);letter-spacing:.08em;text-transform:uppercase;color:var(--a);padding-top:8px}
.srp-line.h1 .mk,.srp-line.h2 .mk,.srp-line.h3 .mk{display:none}
.srp-line.h1 textarea,.srp-line.h2 textarea,.srp-line.h3 textarea{grid-column:1/-1}
.srp-line.quote{border-left:3px solid color-mix(in srgb,var(--a) 55%,transparent);border-radius:0 9px 9px 0;padding-left:12px;margin-left:0}
.srp-line.quote .mk{display:none}
.srp-line.quote textarea{grid-column:1/-1;font:italic 400 17px/1.45 var(--serif);color:#3d2a1c}
.srp-line .tick{grid-column:1;width:19px;height:19px;margin-top:4px;border-radius:6px;border:1.5px solid rgba(120,70,30,.45);background:#fff;display:grid;place-items:center;cursor:pointer;padding:0;color:transparent;font-size:12px;line-height:1;transition:background .15s ease,border-color .15s ease,transform .15s ease}
.srp-line .tick:hover{border-color:var(--a);transform:scale(1.12)}
.srp-line.done .tick{background:#1f8a52;border-color:#1f8a52;color:#fff}
.srp-line.done textarea{color:#9a8676;text-decoration:line-through}
.srp-line.dim textarea{font-size:12.5px;color:#9a8676}
.cols-1 .srp-line.h3 textarea,.cols-1 .srp-line.dim textarea{font-size:16px}
.srp-line.blank:not(:focus-within):not(.here) textarea{height:9px!important}
.srp-line.here{background:linear-gradient(90deg,color-mix(in srgb,var(--a) 20%,transparent),color-mix(in srgb,var(--a) 6%,transparent));box-shadow:inset 3px 0 0 var(--a)}
.srp-line:focus-within{background:color-mix(in srgb,var(--a) 9%,transparent)}

/* No work yet. */
.srp-empty{padding:4px 0;display:grid;gap:14px;align-content:start;justify-items:start}
.srp-empty p{margin:0;max-width:56ch;font-size:15px;color:#5b4230}
.srp-empty .acts{display:flex;flex-wrap:wrap;gap:8px}
.srp-working{display:inline-flex;align-items:center;gap:9px;font:14px var(--sans);color:#5b4230}
.srp-working i{width:9px;height:9px;border-radius:50%;background:var(--a);animation:srp-pulse 1.4s ease-in-out infinite}
.srp .srp-btn{border:1px solid #22130a;background:#22130a;color:#fff6ec;border-radius:999px;padding:8px 16px;font:500 13px var(--sans);cursor:pointer}
.srp .srp-btn.quiet{background:rgba(255,255,255,.7);color:#22130a;border-color:rgba(60,30,10,.2)}
.srp .srp-btn:hover{filter:brightness(1.15)}
.srp .srp-btn.quiet:hover{filter:none;border-color:var(--a);background:#fff}

/* Everything else the Journal knows, folded away under the work. */
.srp-more{border-top:1px solid rgba(60,30,10,.12);padding-top:12px}
.srp-more>summary{cursor:pointer;list-style:none;display:flex;align-items:center;gap:8px;font:500 13px var(--sans);color:#6a4a32}
.srp-more>summary::-webkit-details-marker{display:none}
.srp-more>summary::before{content:"›";font-size:16px;color:var(--a);transition:transform .2s ease}
.srp-more[open]>summary::before{transform:rotate(90deg)}
.srp-more>summary em{font-style:normal;font-weight:400;color:#a08268}
.srp-more .in{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:18px 34px;padding:16px 0 4px}
.srp-sec h4{margin:0 0 7px;font:500 9.5px var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--a)}
.srp-sec p{margin:0;font-size:13.5px;color:#4a3424}
.srp-steps{margin:0;padding:0;list-style:none;display:grid;gap:5px;font-size:13.5px}
.srp-steps li{display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px}
.srp-steps li::before{content:"";width:13px;height:13px;margin-top:3px;border-radius:4px;border:1.5px solid rgba(120,70,30,.4)}
.srp-steps li.done{color:#9a8676}
.srp-steps li.done::before{background:#1f8a52;border-color:#1f8a52}
.srp-steps a{color:var(--a)}
.srp-facts{margin:0;display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px 12px;font-size:13.5px}
.srp-facts dt{font:11px var(--mono);color:#8a6a52;padding-top:2px}
.srp-facts dd{margin:0}
.srp-rel{margin:0 -9px;padding:0;list-style:none;display:grid;gap:2px}
.srp-rel button{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:8px;align-items:baseline;width:100%;text-align:left;padding:5px 9px;border-radius:10px;border:0;background:transparent;cursor:pointer;font-size:13.5px;color:#22130a}
.srp-rel button:hover:not(:disabled){background:rgba(255,255,255,.75)}
.srp-rel button:disabled{cursor:default}
.srp-rel i{width:8px;height:8px;border-radius:50%;border:1.5px solid #a08a78;align-self:center}
.srp-rel i.over{background:#e2661f;border-color:#e2661f}
.srp-rel i.done{background:#1f8a52;border-color:#1f8a52}
.srp-rel i.target{background:#22130a;border-color:#22130a}
.srp-rel em{font-style:normal;margin-left:6px;font:10.5px var(--mono);color:#8a6a52}
.srp-rel .d{font:11px var(--mono);color:#8a6a52;white-space:nowrap}
.srp-sec details{border-top:1px solid rgba(60,30,10,.1);padding-top:8px;margin-top:8px}
.srp-sec details:first-of-type{border-top:0;padding-top:0;margin-top:0}
.srp-sec summary{cursor:pointer;font:500 13px var(--sans);color:#3d2a1c}
.srp-md{font-size:13px;color:#3d2a1c;overflow-wrap:anywhere}
.srp-md p,.srp-md ul,.srp-md ol{margin:6px 0}
.srp-md ul,.srp-md ol{padding-left:18px}
.srp-md a{color:var(--a)}
.srp-md code{font:12px var(--mono)}
.srp-md{--foreground:#3d2a1c;--background:#fffdfa;--muted:rgba(120,70,30,.09);--muted-foreground:#8a6a52;--border:rgba(60,30,10,.16);--sidebar:rgba(120,70,30,.05);--primary:var(--a);--primary-foreground:#fff6ec}
.srp-hist{margin:6px 0 0;padding:0;list-style:none;font-size:12.5px;color:#5b4230;display:grid;gap:3px}
.srp-hist span{font:11px var(--mono);color:#8a6a52;margin-right:8px}
.srp-note{margin:0;color:#7a5a42;font-size:13px}

/* Controls. A thing to press looks raised and goes down when pressed; a thing to type in is a well; the one
   thing to do next is the only one in colour. */
.srp-acts button,.srp .srp-chip,.srp .srp-btn.quiet,.srp-links a{border:1px solid rgba(40,22,10,.22);background:linear-gradient(180deg,#fff,#f1ece5);color:#22130a;box-shadow:inset 0 1px 0 #fff,0 2px 0 rgba(40,22,10,.12),0 6px 12px -8px rgba(40,22,10,.4);transition:transform .08s ease,box-shadow .08s ease,filter .15s ease}
.srp-acts button:hover,.srp-chip:hover,.srp .srp-btn.quiet:hover,.srp-links a:hover{background:linear-gradient(180deg,#fff,#f6f2ec);border-color:rgba(40,22,10,.34);transform:none;filter:none}
.srp-acts button:active,.srp-chip:active,.srp .srp-btn.quiet:active,.srp-links a:active{transform:translateY(2px);box-shadow:inset 0 2px 4px rgba(40,22,10,.2)}
.srp-acts .doneb,.srp .srp-btn,.srp .srp-door{border:1px solid #120a05;color:#fff6ec;background:linear-gradient(180deg,#4a3526,#22130a 55%,#170c06);box-shadow:inset 0 1px 0 rgba(255,255,255,.28),0 2px 0 #0c0603,0 10px 18px -10px rgba(34,19,10,.8);transition:transform .08s ease,box-shadow .08s ease,filter .15s ease}
.srp-acts .doneb:hover,.srp .srp-btn:hover,.srp .srp-door:hover{background:linear-gradient(180deg,#5a4130,#2c190d 55%,#1c0f07);filter:none;transform:none}
.srp-acts .doneb:active,.srp .srp-btn:active,.srp .srp-door:active{transform:translateY(2px);box-shadow:inset 0 2px 5px rgba(0,0,0,.6)}
.srp .srp-btn.go,.srp .srp-cta{border:1px solid color-mix(in srgb,var(--a) 70%,#000);color:#fff;background:linear-gradient(180deg,color-mix(in srgb,var(--a) 78%,#fff) 0%,var(--a) 52%,color-mix(in srgb,var(--a) 88%,#000) 100%);box-shadow:inset 0 1px 0 rgba(255,255,255,.55),0 2px 0 color-mix(in srgb,var(--a) 60%,#000),0 12px 22px -12px color-mix(in srgb,var(--a) 90%,#000)}
.srp .srp-btn.go:hover,.srp-cta:hover{background:linear-gradient(180deg,color-mix(in srgb,var(--a) 72%,#fff) 0%,color-mix(in srgb,var(--a) 94%,#fff) 52%,color-mix(in srgb,var(--a) 92%,#000) 100%);transform:none}
.srp .srp-btn.go:active,.srp-cta:active{transform:translateY(2px);box-shadow:inset 0 2px 5px rgba(0,0,0,.3)}
.srp-cta{justify-self:start;display:inline-flex;align-items:center;gap:10px;padding:13px 26px;border-radius:999px;font:600 16px var(--sans);cursor:pointer;animation:srp-ready 2.4s ease-in-out 1s infinite}
.srp-cta:disabled{opacity:.6;cursor:default;animation:none}
.srp-line .tick{width:22px;height:22px;margin-top:1px;border-radius:50%;border:1.5px solid rgba(40,22,10,.4);background:#fff;box-shadow:inset 0 1px 3px rgba(40,22,10,.22)}
.srp-line .tick:hover{border-color:var(--a);box-shadow:inset 0 1px 3px rgba(40,22,10,.22),0 0 0 4px color-mix(in srgb,var(--a) 18%,transparent);transform:none}
.srp-line.done .tick{border-color:#17703f;background:radial-gradient(circle at 35% 28%,#7fe6a8,#1f9a58 70%);box-shadow:inset 0 -1px 2px rgba(0,0,0,.25),0 1px 2px rgba(31,138,82,.4);animation:srp-tick .32s cubic-bezier(.3,1.7,.5,1)}
@keyframes srp-tick{from{transform:scale(.6)}to{transform:scale(1)}}
@keyframes srp-ready{0%,100%{box-shadow:inset 0 1px 0 rgba(255,255,255,.55),0 2px 0 color-mix(in srgb,var(--a) 60%,#000),0 0 0 0 color-mix(in srgb,var(--a) 45%,transparent)}50%{box-shadow:inset 0 1px 0 rgba(255,255,255,.55),0 2px 0 color-mix(in srgb,var(--a) 60%,#000),0 0 0 9px color-mix(in srgb,var(--a) 0%,transparent)}}
.srp-trail li.more{cursor:pointer;color:var(--a);font-weight:500}
.srp-trail li.more::before{content:none}
@keyframes srp-pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.55;transform:scale(.82)}}
@keyframes srp-breathe{0%,100%{transform:scale(1);filter:brightness(1)}50%{transform:scale(1.09);filter:brightness(1.12)}}
@keyframes srp-drift{from{transform:translate(0,0) scale(1)}to{transform:translate(7%,-5%) scale(1.12)}}
@keyframes srp-up{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@keyframes srp-pop{from{opacity:0;transform:scale(.8) translateY(4px)}to{opacity:1;transform:none}}
@keyframes srp-rise{from{opacity:0;transform:translateY(26px)}to{opacity:1;transform:none}}
@keyframes srp-in{from{opacity:0;transform:translateX(16px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.srp *,.srp::before,.srp::after{animation:none!important}}

/* A narrow screen: the same column, tighter. */
.narrow .srp-bar{padding:10px 10px 2px 14px;flex-wrap:wrap}
.narrow .srp-name{display:none}
.narrow .srp-scroll{padding:6px 14px 96px}
.narrow .srp-say{grid-template-columns:minmax(0,1fr)}
.narrow .srp-orb{width:24px;height:24px;margin:0 0 6px}
.narrow .srp-work.desk,.narrow .srp-work.desk.listfirst{grid-template-columns:minmax(0,1fr)}
.narrow .win-notes .srp-body{padding:16px 14px 18px 32px;background:linear-gradient(90deg,transparent 19px,rgba(214,90,70,.38) 19px,rgba(214,90,70,.38) 20.5px,transparent 20.5px)}
.narrow .srp-letter label{padding:8px 14px}
.narrow .srp-letter .srp-body{padding:14px}
.narrow .srp-reading{grid-template-columns:minmax(0,1fr)}
.narrow .srp-cover{grid-row:auto;min-height:150px}
.narrow .srp-slides{grid-template-columns:minmax(0,1fr)}
.narrow .srp-slides .strip{flex-direction:row;border-right:0;padding:10px}
.narrow .srp-slides .strip button{flex:0 0 110px;margin-left:0}
.narrow .srp-slides .strip button small{position:static;color:#8a6a52;margin-right:4px}
.narrow .srp-slides .stage{padding:12px}
.narrow .srp-slides .slide{padding:14px 16px}
.narrow .srp-fields label{grid-template-columns:minmax(0,1fr)}
.narrow .srp-fields label>span{text-align:left}
.narrow .srp-timer{grid-template-columns:minmax(0,1fr);justify-items:center}
.narrow .srp-timer .face{grid-row:auto}
.narrow .srp-timer .steps{grid-column:1;justify-content:center}
.narrow .srp-path li{font-size:11.5px}
`;


const WORKSPACE_CSS = `
/* The workspace. A bar across the top (what the task is, Done, the ways to fold the sides), and under it the work
   and OpenClaw side by side, each a pane of its own; the brief is a third, narrower pane that folds away. The
   sides are dragged wider or narrower by the grips between them. */
.srp.ws{display:grid;grid-template-columns:auto auto minmax(0,1fr) auto auto;grid-template-rows:auto minmax(0,1fr)}
.ws>.srw-bar{grid-column:1/-1;grid-row:1}
.ws>.srw-brief{grid-column:1;grid-row:2}
.ws>.srw-grip.b{grid-column:2;grid-row:2}
.ws>.srw-mid{grid-column:3;grid-row:2}
.ws>.srw-grip.c{grid-column:4;grid-row:2}
.ws>.srw-chats{grid-column:5;grid-row:2}
.srw-bar{display:flex;align-items:center;gap:12px;min-width:0;padding:9px 12px 9px 14px;border-bottom:1px solid rgba(60,30,10,.12);background:rgba(255,255,255,.55)}
.srp .srw-bar .srw-ico{margin-bottom:0;height:36px;min-width:36px;padding:0 11px}
.srw-name{flex:0 1 auto;min-width:0;display:grid;grid-template-columns:minmax(0,1fr);gap:1px}
.srw-name h1{margin:0;font:400 26px/1.1 var(--serif);letter-spacing:-.005em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.srw-bar .srp-due{flex:none}
.srw-bar .srp-where{flex:0 20 auto;white-space:nowrap}
.srw-bar .sp{flex:1 1 0;min-width:0}
.srw-bar .srp-err{flex:0 1 auto;min-width:0;margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.srw-bar .rule{flex:none;width:1px;height:26px;background:rgba(60,30,10,.16)}
.srw-bar .srw-dot{margin:0 -1px 0 1px}
@media (max-width:1080px){.srw-bar .srp-where,.srw-bar .lbl{display:none}}
.srw-grip{position:relative;width:12px;cursor:col-resize;touch-action:none}
.srw-grip::before{content:"";position:absolute;left:50%;top:12px;bottom:14px;width:1px;background:rgba(60,30,10,.12)}
.srw-grip::after{content:"";position:absolute;left:50%;top:50%;width:4px;height:44px;margin:-22px 0 0 -2px;border-radius:999px;background:rgba(60,30,10,.3);opacity:0;transition:opacity .15s ease}
.srw-grip:hover::after,.srw-grip.on::after{opacity:1}
.srw-grip.c::before{display:none}
.srw-brief{width:290px;min-height:0;display:flex;flex-direction:column}
.srw-brief .srp-bar{flex:none;padding:16px 18px 0 20px}
.srw-brief .srp-eyebrow{flex-wrap:wrap;row-gap:5px;overflow:visible}
.srw-brief .srp-scroll{flex:1;padding:14px 10px 18px 18px}
.srp .srw-brief .srp-col{max-width:none;gap:16px}
.srw-brief .srp-say{grid-template-columns:minmax(0,1fr);padding-top:4px}
.srw-brief .srp-orb{display:none}
.srw-brief .srp-say h2{font-size:27px;line-height:1.08}
.srw-brief .srp-say .why{font-size:14.5px}
.srw-brief .srp-ribbon b{font-size:17px}
.srw-brief .srp-ribbon div{flex-basis:120px;padding:0 12px}
.srw-brief .srp-more .in{grid-template-columns:minmax(0,1fr)}
.srw-foot{flex:none;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;padding:10px 16px 14px;border-top:1px solid rgba(60,30,10,.1)}
.srw-mid{position:relative;min-width:0;min-height:0;display:flex;flex-direction:column;padding:8px 0 12px}
/* The tabs and what they show: one side, or two side by side, each with its own strip over its own surface, and
   between them a line that is dragged to share the room (double-click: half each). */
.srw-groups{position:relative;flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,1fr)}
.srw-group{position:relative;min-width:0;min-height:0;display:flex;flex-direction:column}
.srw-split::before{display:none}
/* A side of a split can be narrow: a file's bar wraps its buttons, as on a phone, rather than lose them. */
.srw-groups.split .srf-head{flex-wrap:wrap;row-gap:6px}
.ws.wide:not(.brief-on)>.srw-mid{padding-left:12px}
.ws.wide:not(.chats-on)>.srw-mid{padding-right:12px}
.srw-tabs{flex:none;display:flex;align-items:flex-end;gap:6px;min-width:0}
.srw-tablist{position:relative;flex:1 1 128px;min-width:56px;display:flex;align-items:flex-end;gap:2px;overflow-x:auto;overflow-y:hidden;scrollbar-width:none}
.srw-tablist::-webkit-scrollbar{display:none}
.srw-tabwrap{flex:none;max-width:min(168px,100%);position:relative;display:inline-flex;align-items:flex-end}
.srw-tabwrap:has(>[aria-selected=true]){max-width:min(240px,100%)}
.wide .srw-tabwrap{max-width:min(210px,100%)}
.wide .srw-tabwrap:has(>[aria-selected=true]){max-width:min(460px,100%)}
.srp .srw-tab{flex:0 1 auto;min-width:0;max-width:100%;display:inline-flex;align-items:center;gap:7px;padding:9px 13px 10px;border:0;border-radius:13px 13px 0 0;background:transparent;color:#6a4a32;font:500 13.5px var(--sans);cursor:pointer;white-space:nowrap}
.srw-tab small{flex:none;font:500 9px var(--mono);letter-spacing:.08em;text-transform:uppercase;padding:2px 6px;border-radius:999px;background:rgba(34,19,10,.1);color:#5b4230}
.srw-tab span{min-width:0;overflow:hidden;text-overflow:ellipsis}
.srp .srw-tab:hover{color:#22130a;background:rgba(255,255,255,.45)}
.srp .srw-tab[aria-selected=true]{background:#fff;color:#22130a;box-shadow:0 -1px 0 rgba(255,255,255,.9),0 -8px 18px -14px rgba(120,60,10,.5)}
.srw-tab[aria-selected=true] small{background:#22130a;color:#fff6ec}
.srw-tabwrap.closes .srw-tab{padding-right:36px}
.srp .srw-tabx{position:absolute;right:5px;top:50%;width:26px;height:26px;margin-top:-14px;display:grid;place-items:center;padding:0;border:0;border-radius:50%;background:rgba(34,19,10,.07);color:#5b4230;font:600 17px/1 var(--sans);cursor:pointer}
.srp .srw-tabx:hover,.srp .srw-tabx:focus-visible{background:rgba(34,19,10,.12);color:#22130a;outline:0}
/* Every tab closes. A web page's × always shows; the others' on the tab that is showing and under the pointer, in
   room kept for it so nothing moves. */
.srw-tab{user-select:none;-webkit-user-select:none}
.srw-tabwrap.soft .srw-tab{padding-right:31px}
.srp .srw-tabwrap.soft .srw-tabx{right:5px;width:22px;height:22px;margin-top:-12px;background:transparent;font-size:15px;opacity:0;transition:opacity .12s ease}
.srw-tabwrap.soft:hover .srw-tabx,.srw-tabwrap.soft.on .srw-tabx,.srw-tabwrap.soft:focus-within .srw-tabx{opacity:1}
.srp .srw-tabwrap.soft .srw-tabx:hover{background:rgba(34,19,10,.1)}
/* The side he is not in: its tab is still there, drawn quieter. */
.srp .srw-tabwrap.dim .srw-tab[aria-selected=true]{color:#6a4a32}
.srw-tabwrap.dim .srw-tab[aria-selected=true] small{background:rgba(34,19,10,.14);color:#5b4230}
/* A tab being dragged: it stays put, faint, and a line shows where it lands; on a surface, the part it would take
   is lit. */
.srw-tabwrap.lifted{opacity:.4}
.srw-mark{position:absolute;top:6px;bottom:3px;width:3px;margin-left:-2px;border-radius:2px;background:var(--a);pointer-events:none}
.srw-drop{position:absolute;inset:0;z-index:4;pointer-events:none;border-radius:14px;background:color-mix(in srgb,var(--a) 13%,transparent);box-shadow:inset 0 0 0 2px color-mix(in srgb,var(--a) 55%,transparent)}
.srw-drop.left{right:50%}
.srw-drop.right{left:50%}
.srw-ghost{position:absolute;z-index:60;max-width:240px;padding:6px 12px;border-radius:10px;pointer-events:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:#fff;border:1px solid rgba(40,22,10,.18);box-shadow:0 14px 28px -14px rgba(40,22,10,.6);font:500 12.5px var(--sans);color:#22130a}
.srp.tab-dragging,.srp.tab-dragging *{cursor:grabbing!important}
/* A tab's menu and the + menu: a small card of plain rows. */
.srw-menu{position:absolute;z-index:70;min-width:210px;max-width:340px;max-height:min(60vh,520px);overflow:auto;padding:5px;border-radius:12px;background:#fff;border:1px solid rgba(40,22,10,.16);box-shadow:0 22px 44px -20px rgba(40,22,10,.6),0 2px 6px -3px rgba(40,22,10,.2)}
.srp .srw-menu button{display:flex;align-items:center;gap:8px;width:100%;min-height:32px;padding:6px 10px;border:0;border-radius:8px;background:none;color:#22130a;font:13px var(--sans);text-align:left;cursor:pointer}
.srp .srw-menu button:hover:not(:disabled),.srp .srw-menu button:focus-visible{background:rgba(34,19,10,.07);outline:0}
.srp .srw-menu button:disabled{opacity:.4;cursor:default}
.srw-menu button span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.srw-menu small{flex:none;font:500 9px var(--mono);letter-spacing:.08em;text-transform:uppercase;padding:2px 6px;border-radius:999px;background:rgba(34,19,10,.1);color:#5b4230}
.srw-menu .hd{margin:7px 10px 3px;font:500 9.5px var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--a)}
.srw-menu hr{margin:4px 6px;border:0;border-top:1px solid rgba(60,30,10,.12)}
/* Every tab closed: what there was, to open again. */
.srw-none{display:grid;gap:12px;align-content:start;justify-items:start;max-width:56ch;padding-top:6px}
.srw-none p{margin:0;font-size:15px;color:#5b4230}
.srw-none ul{margin:0;padding:0;list-style:none;display:flex;flex-wrap:wrap;gap:8px}
.srw-none li button{display:inline-flex;align-items:center;gap:7px}
.srw-none small{font:500 9px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--a)}
/* How big the tab that is showing is drawn: his zoom for that one tab. */
.srw-zoom{flex:none;display:inline-flex;align-items:center;height:34px;margin-bottom:5px;border-radius:11px;border:1px solid rgba(40,22,10,.18);background:linear-gradient(180deg,#fff,#f1ece5);box-shadow:inset 0 1px 0 #fff,0 2px 0 rgba(40,22,10,.1);overflow:hidden}
.srp .srw-zoom button{height:100%;min-width:30px;padding:0 6px;border:0;background:none;color:#22130a;font:500 15px/1 var(--sans);cursor:pointer}
.srp .srw-zoom button:hover{background:rgba(34,19,10,.07)}
.srp .srw-zoom button:disabled{opacity:.35;cursor:default;background:none}
.srp .srw-zoom .pct{min-width:50px;font:500 11.5px var(--mono);border-left:1px solid rgba(40,22,10,.12);border-right:1px solid rgba(40,22,10,.12)}
.srp .srw-zoom.on .pct{color:var(--a);font-weight:600}
.srw-dot{flex:none;width:7px;height:7px;border-radius:50%;background:var(--a)}
.srw-dot.working{animation:srp-pulse 1.4s ease-in-out infinite}
/* What OpenClaw is doing about the surface that is showing, as far as the chats say. It opens that chat. */
.srp .srw-live{flex:none;display:flex;align-items:center;gap:8px;min-width:0;margin-top:8px;padding:6px 12px;border-radius:11px;border:1px solid color-mix(in srgb,var(--a) 26%,transparent);background:rgba(255,255,255,.72);color:#4a2a14;font:12.5px var(--sans);text-align:left;cursor:pointer}
.srw-live:hover{background:#fff;border-color:var(--a)}
.srw-live i{flex:none;width:8px;height:8px;border-radius:50%;background:var(--a)}
.srw-live.working i{animation:srp-pulse 1.4s ease-in-out infinite}
.srw-live b{flex:none;font-weight:600;color:#22130a}
.srw-live span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#6a4a32}
.srw-live em{flex:none;font-style:normal;font-weight:500;color:var(--a)}
.srp .srw-ico{flex:none;height:34px;min-width:34px;margin-bottom:5px;display:inline-flex;align-items:center;justify-content:center;gap:7px;padding:0 9px;border-radius:11px;border:1px solid rgba(40,22,10,.18);background:linear-gradient(180deg,#fff,#f1ece5);color:#22130a;font:500 13px var(--sans);cursor:pointer;box-shadow:inset 0 1px 0 #fff,0 2px 0 rgba(40,22,10,.1)}
.srw-ico:hover{border-color:rgba(40,22,10,.34)}
.srp .srw-ico[aria-pressed=true]{background:#22130a;border-color:#22130a;color:#fff6ec;box-shadow:none}
.srw-ico em{font:600 10.5px var(--mono);font-style:normal;padding:1px 6px;border-radius:999px;background:rgba(34,19,10,.1)}
.srw-ico[aria-pressed=true] em{background:#fff6ec;color:#22130a}
.srw-ico em.waiting{background:var(--a);color:#fff}
.srw-ico .pane{width:15px;height:13px;border-radius:3px;border:1.5px solid currentColor;box-sizing:border-box;background:linear-gradient(90deg,currentColor 0 34%,transparent 34%)}
.srw-add{flex:0 2 210px;min-width:80px;margin-bottom:5px;display:flex;align-items:center;gap:6px}
.srw-add input{width:100%;min-width:0;height:32px;padding:0 12px;border-radius:999px;border:1px solid rgba(40,22,10,.2);background:#fff;font:12.5px var(--mono);color:#22130a;outline:0}
.srw-add input:focus{border-color:var(--a)}
.srw-add input.bad{border-color:#d2451a}
.srw-surface{position:relative;flex:1;min-height:0;overflow:hidden;border-radius:14px;background:rgba(255,255,255,.5);border:1px solid rgba(255,255,255,.95);box-shadow:inset 0 1px 0 #fff,0 18px 44px -30px rgba(120,60,10,.55)}
.srw-work{position:absolute;inset:0;overflow:auto;overscroll-behavior:contain;padding:20px 22px 30px}
.srw-work .srp-col{gap:18px}
.srw-paste{display:grid;gap:8px;padding-top:14px;border-top:1px solid rgba(60,30,10,.12);max-width:56ch}
.srw-paste label{font:500 9.5px var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--a)}
.srw-paste form{display:flex;gap:8px}
.srw-paste input{flex:1;min-width:0;height:36px;padding:0 14px;border-radius:999px;border:1px solid rgba(40,22,10,.2);background:#fff;font:13px var(--mono);color:#22130a;outline:0}
.srw-paste input:focus{border-color:var(--a)}
.srw-paste p{margin:0;font-size:12.5px;color:#7a5a42}
/* OpenClaw's pane: what it waits on him for, then the chats, in one card framed like the surface. */
.srw-chats{min-height:0}
.wide>.srw-chats{display:flex;flex-direction:column;padding:10px 12px 12px 0}
.srw-claw{flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden;border-radius:14px;background:rgba(255,255,255,.84);border:1px solid rgba(255,255,255,.95);box-shadow:inset 0 1px 0 #fff,0 18px 44px -30px rgba(120,60,10,.55)}
.wide .srw-claw .srk{flex:1;height:auto}
.srw-needs{flex:none;max-height:45%;overflow:auto;overscroll-behavior:contain;padding:12px 16px;border-bottom:1px solid color-mix(in srgb,var(--a) 22%,transparent);background:color-mix(in srgb,var(--a) 6%,#fff)}
.srw-needs:empty{display:none}
.srw-needs .srx{margin:0;animation:none}
/* A phone: the task is the whole screen (sunrise-css .sr-pane.full). A bar on top (back, its name), one part at a
   time (Brief, Work or Chat), and the tabs between them at the foot, put away while the keyboard is up. The three
   parts share one cell and stay drawn, so each keeps its scroll and its state; only the chosen one is seen. */
.srp.ws.cols-1{display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr) auto auto}
.cols-1>.srw-top{grid-row:1;display:flex;align-items:center;gap:2px;min-width:0;padding:env(safe-area-inset-top) max(14px,env(safe-area-inset-right)) 0 max(2px,env(safe-area-inset-left));border-bottom:1px solid rgba(60,30,10,.1);background:rgba(255,255,255,.55);touch-action:none}
.srp .srw-back{flex:none;width:46px;height:48px;display:grid;place-items:center;padding:0 0 4px;border:0;background:none;color:#22130a;font:300 36px/1 var(--sans);cursor:pointer}
.srw-top b{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:600 16px var(--sans);color:#22130a}
.srw-top .srw-daily{margin-left:8px}
.srp.cols-1 .srw-daily button{min-height:44px;padding:0 15px;font-size:14px;white-space:nowrap}
.cols-1>.srw-brief,.cols-1>.srw-mid,.cols-1>.srw-chats{grid-row:2;grid-column:1;min-height:0;visibility:hidden}
.cols-1.on-brief>.srw-brief,.cols-1.on-work>.srw-mid,.cols-1.on-chat>.srw-chats{visibility:visible}
.cols-1>.srw-brief{position:relative;width:auto;border-right:0}
.cols-1 .srw-brief .srp-bar{padding:12px 16px 0}
.cols-1 .srw-brief .srp-scroll{padding:6px 16px 24px}
.cols-1 .srw-foot{justify-content:flex-start;align-items:center;padding:10px max(16px,env(safe-area-inset-right)) 12px max(16px,env(safe-area-inset-left))}
.srp.cols-1 .srw-foot button{min-height:44px;padding:0 22px;font-size:15px}
.srw-hint{flex:1 1 100%;margin:0;font-size:12.5px;color:#7a5a42}
.cols-1>.srw-mid{padding:6px 8px 8px}
.cols-1 .srw-tablist{overscroll-behavior-x:contain}
.srp.cols-1 .srw-tab{min-height:44px;padding:8px 12px}
.cols-1 .srw-tabwrap{max-width:min(150px,100%)}
.cols-1 .srw-tabwrap:has(>[aria-selected=true]){max-width:min(190px,100%)}
.cols-1 .srw-tabwrap.closes .srw-tab{padding-right:40px}
.srp.cols-1 .srw-tabx{right:0;width:40px;height:44px;margin-top:-22px;border-radius:12px;font-size:20px}
/* On a phone the other tabs' × is on the tab that is showing only (nothing is under a pointer). */
.srp.cols-1 .srw-tabwrap.soft .srw-tabx{right:0;width:40px;height:44px;margin-top:-22px;font-size:20px}
.cols-1 .srw-tabwrap.soft:not(.on) .srw-tabx{display:none}
.srp.cols-1 .srw-tabwrap.soft:not(.on) .srw-tab{padding-right:12px}
.srp.cols-1 .srw-menu button{min-height:44px;font-size:15px}
.srp.cols-1 .srw-ico{height:44px;min-width:44px;margin-bottom:2px;font-size:20px}
.cols-1 .srw-add{flex:1 1 60%;margin-bottom:2px}
.cols-1 .srw-add input{height:44px}
.cols-1 .srw-work{padding:14px 12px 24px}
.cols-1>.srw-chats{width:auto;background:rgba(255,255,255,.5)}
.cols-1 .srw-claw{display:contents}
.srp.cols-1>.srw-live{grid-row:3;margin:0 8px 6px;min-height:44px}
.cols-1>.srw-phone{grid-row:4;display:flex;padding:0 env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);border-top:1px solid rgba(60,30,10,.14);background:rgba(255,250,244,.96);touch-action:none}
.srp .srw-phone button{position:relative;flex:1 1 0;min-width:0;min-height:52px;display:inline-flex;align-items:center;justify-content:center;gap:7px;padding:0 6px;border:0;background:none;color:#6a4a32;font:500 15px var(--sans);cursor:pointer}
.srp .srw-phone button[aria-selected=true]{color:#22130a;font-weight:650}
.srw-phone button[aria-selected=true]::before{content:"";position:absolute;left:24%;right:24%;top:-1px;height:3px;border-radius:0 0 3px 3px;background:var(--a)}
.srw-phone em{min-width:18px;height:18px;padding:0 5px;border-radius:999px;background:var(--a);color:#fff;font:600 11px/18px var(--mono);font-style:normal}
.cols-1.kb>.srw-phone,.cols-1.kb>.srw-live{display:none}
/* What is typed in is 16px (iOS zooms in on anything smaller), and what is pressed is a finger wide. */
.cols-1 .srp-letter label input,.cols-1 .srp-fields input,.cols-1 .srp-slides .notes textarea,.cols-1 .srp-when input,.cols-1 .srw-add input,.cols-1 .srw-paste input{font-size:16px}
.cols-1 .srp-when input,.cols-1 .srw-paste input{height:44px}
.cols-1 .srp-line.blank:not(:focus-within):not(.here) textarea{height:26px!important}
.cols-1 .srp-line.check,.cols-1 .srp-line.done{padding-top:6px;padding-bottom:6px}
.cols-1 .srp-line .tick{position:relative}
.cols-1 .srp-line .tick::after{content:"";position:absolute;inset:-11px -8px -11px -11px}
.srp.cols-1 .srp-chip{position:relative;min-height:36px;padding:6px 14px;font-size:14px}
.srp.cols-1 .srp-chip::after{content:"";position:absolute;inset:-4px -2px}
.srp.cols-1 .srp-btn,.srp.cols-1 .srp-door,.srp.cols-1 .srp-jump,.cols-1 .srp-links a{min-height:44px;display:inline-flex;align-items:center}
.srp.cols-1 .srp-who button{padding:12px 6px;margin:-12px -6px;font-size:13px}
.cols-1 .srp-trail li.more{padding:10px 14px}
.cols-1 .srp-rel button{min-height:44px;align-items:center}
.cols-1 .srp-more>summary{min-height:44px}
.cols-1 .srp-sec summary{padding:11px 0}
.cols-1 .srp-jumprow a,.cols-1 .srp-under a:not(.srp-btn){padding:12px 0}
.cols-1 .srp-oc.guess::after{content:" · may be wrong"}
.cols-1 .srk-mini{margin:0 -8px;padding:8px 10px 10px}
.srk-mini .srk-box .srk-box{flex:1;min-width:0}
.srw-mid>.srk-mini{margin:8px 0 0;border-radius:12px;border:1px solid rgba(60,30,10,.1)}
.cols-1 .srw-mid>.srk-mini{margin:8px -8px 0}
`;

const DAYLIGHT_CSS = BRIEF_AND_WORK_CSS + WORKSPACE_CSS + TASK_WORK_CSS + BROWSER_SURFACE_CSS + FILE_SURFACE_CSS + CHATS_CSS + SESSIONS_PANEL_CSS + CODE_SESSIONS_CSS + JOB_THREAD_CSS + PROJECT_RAIL_CSS + POSTING_GUESS_CSS;
// The pane was drawn in daylight. Under the site's dark theme it is the same pane with every colour turned over
// (lib/dark-css.ts), and so are the brief and the chat inside it, whose styles the cards on the sky also use.
export const PANE_CSS = DAYLIGHT_CSS
  // What is a window, a slide or a terminal keeps its own colours: it is not the pane's paper. A file's window
  // (srf-win) is dark in both themes, and so is what sits on it: its head, buttons, tag, page list and cards.
  + darkCss(DAYLIGHT_CSS, { under: '.dark', root: '.srp', keep: /\.(win-deck|srp-slides|srb-top|srf-win|srf-show|srf-head|srf-tag|srf-btn|srf-count|srf-nav|srf-split|srf-card|srs-app|srk-out)(?![\w-])|(^|\s)pre\b/ })
  + darkCss(BRIEF_CSS + CHAT_CSS, { under: '.dark .srp', keep: /(^|\s)pre\b/ })
  // The ground is night with a trace of the pane's two glows, which would wash it out at daylight strength.
  + `.dark .srp{color-scheme:dark;background:radial-gradient(90% 70% at 14% 112%,color-mix(in srgb,var(--glow) 16%,transparent) 0%,transparent 60%),radial-gradient(70% 60% at 96% -8%,color-mix(in srgb,var(--sky) 12%,transparent) 0%,transparent 68%),linear-gradient(180deg,#151311 0%,#15120f 55%,#18130e 100%)}
.dark .srp::before,.dark .srp::after{opacity:.22}
`;

const post = (url: string, body: unknown) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
const dayFrom = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const isInternal = (href: string) => href.startsWith('/');
const outLink = (href: string) => (isInternal(href) ? {} : { target: '_blank', rel: 'noopener noreferrer' });
// Journal ids mean nothing to him: a sentence that quotes one reads without it.
const noIds = (text: string) => text
  .replace(/\s*\(?\b(?:id|task id)\s*[:=]?\s*['"]?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}['"]?\)?/gi, '')
  .replace(/\s*['"]?\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b['"]?/gi, '')
  .replace(/\(\s*\)/g, '').replace(/\s+([.,;:])/g, '$1').replace(/\s{2,}/g, ' ').trim();
const SRC_LABEL: Record<string, string> = { canvas: 'canvas', email: 'email', web: 'web', journal: 'journal', notes: 'notes', jobs: 'jobs' };

// ───────────── the document ─────────────

// A line of the work: what marks it (a heading, a tick box, a bullet, a number, a quote), and its words.
interface Line { indent: string; mark: string; text: string }
const MARK = /^(\s*)(#{1,3}\s+|[-*]\s+\[[ xX]\]\s+|[-*]\s+|\d+[.)]\s+|>\s+)?(.*)$/;
const parseLine = (raw: string): Line => {
  const m = MARK.exec(raw);
  return m ? { indent: m[1], mark: m[2] ?? '', text: m[3] } : { indent: '', mark: '', text: raw };
};
const lineKind = (mark: string): 'h1' | 'h2' | 'h3' | 'check' | 'done' | 'bullet' | 'num' | 'quote' | 'p' => {
  if (mark.startsWith('###')) return 'h3';
  if (mark.startsWith('##')) return 'h2';
  if (mark.startsWith('#')) return 'h1';
  if (/\[[xX]\]/.test(mark)) return 'done';
  if (/\[ \]/.test(mark)) return 'check';
  if (/^[-*]/.test(mark)) return 'bullet';
  if (/^\d/.test(mark)) return 'num';
  if (mark.startsWith('>')) return 'quote';
  return 'p';
};
const toText = (lines: Line[]) => lines.map((l) => l.indent + l.mark + l.text).join('\n');
// The mark a new line takes after this one: lists go on, everything else starts plain.
const nextMark = (mark: string): string => {
  const kind = lineKind(mark);
  if (kind === 'check' || kind === 'done') return '- [ ] ';
  if (kind === 'bullet') return mark;
  if (kind === 'num') return `${Number(/^\d+/.exec(mark)?.[0] ?? 0) + 1}. `;
  return '';
};
// A numbered list counts on from its first line, whatever was added or taken out of it.
function renumber(lines: Line[]): Line[] {
  let n = 0, indent: string | null = null;
  return lines.map((line) => {
    if (lineKind(line.mark) !== 'num') { n = 0; indent = null; return line; }
    n = indent === line.indent ? n + 1 : Number(/^\d+/.exec(line.mark)?.[0] ?? 1);
    indent = line.indent;
    return { ...line, mark: line.mark.replace(/^\d+/, String(n)) };
  });
}
const isAside = (text: string) => /^_\(.*\)_$/.test(text.trim());
// The marks inside a line (**bold**, ==highlight==, *italic*, `code`), drawn as what they mean while the line is
// not being typed in. Null when the line has none, so it stays a plain field.
const INLINE = /(\*\*[^*\n]+?\*\*|==[^=\n]+?==|`[^`\n]+?`|(?<![\w*])\*[^*\s][^*\n]*?\*(?![\w*]))/g;
function inlineMarks(text: string): React.ReactNode[] | null {
  const pieces = text.split(INLINE);
  if (pieces.length < 2) return null;
  return pieces.map((piece, i) => {
    if (i % 2 === 0) return piece;
    if (piece.startsWith('**')) return <b key={i}>{piece.slice(2, -2)}</b>;
    if (piece.startsWith('==')) return <mark key={i}>{piece.slice(2, -2)}</mark>;
    if (piece.startsWith('`')) return <code key={i}>{piece.slice(1, -1)}</code>;
    return <i key={i}>{piece.slice(1, -1)}</i>;
  });
}
const isRule = (line: Line) => line.mark === '' && /^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line.text);
/** The line to pick up from: the first box not ticked, else the first line left open, else the last one written. */
function jumpIndex(lines: Line[], land?: string): number {
  // Opened from one of the steps behind its form on the sky: that step's box, when it is one of these.
  const step = land ? lines.findIndex((l) => lineKind(l.mark) === 'check' && sameStep(l.text, land)) : -1;
  if (step >= 0) return step;
  const open = lines.findIndex((l) => lineKind(l.mark) === 'check');
  if (open >= 0) return open;
  const blank = lines.findIndex((l) => (l.mark !== '' && l.text.trim() === '') || /[:：]\s*$/.test(l.text));
  if (blank >= 0) return blank;
  for (let i = lines.length - 1; i >= 0; i -= 1) if (lines[i].text.trim() && !isAside(lines[i].text)) return i;
  return 0;
}

/** The work as a document: each line is its own field, drawn as what it is, and Enter and Backspace behave. */
function Doc({ value, onChange, focusJump, lit, land }: { value: string; onChange: (text: string) => void; focusJump: boolean; lit: boolean; land?: string }) {
  const lines = React.useMemo(() => value.split('\n').map(parseLine), [value]);
  const fields = React.useRef<(HTMLTextAreaElement | null)[]>([]);
  const caret = React.useRef<{ index: number; at: number } | null>(null);
  const [here, setHere] = React.useState<number | null>(() => (lit ? jumpIndex(value.split('\n').map(parseLine), land) : null));

  // Every field is as tall as its words, and stays so when the page it is on changes width (the pane grows in).
  const root = React.useRef<HTMLDivElement>(null);
  const fit = React.useCallback(() => {
    fields.current.forEach((el) => { if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; } });
  }, []);
  React.useEffect(() => {
    const host = root.current;
    if (!host || typeof ResizeObserver === 'undefined') return;
    let width = host.clientWidth;
    const watch = new ResizeObserver(() => { if (host.clientWidth !== width) { width = host.clientWidth; fit(); } });
    watch.observe(host);
    return () => watch.disconnect();
  }, [fit]);
  React.useLayoutEffect(() => {
    fit();
    if (caret.current) {
      const { index, at } = caret.current;
      caret.current = null;
      const el = fields.current[index];
      if (el) { el.focus(); el.setSelectionRange(at, at); }
    }
  });
  // Opening the task puts the caret at the place to pick up from, once the sheet has grown in.
  React.useEffect(() => {
    if (!focusJump || here === null) return;
    const timer = window.setTimeout(() => {
      const el = fields.current[here];
      if (!el) return;
      // The page opens on what OpenClaw says; the caret waits at the line to pick up from, lit, further down.
      el.focus({ preventScroll: true });
      el.setSelectionRange(el.value.length, el.value.length);
    }, 750);
    return () => window.clearTimeout(timer);
    // Only when the task opens: the lit line stays where it was found.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const commit = (next: Line[], at?: { index: number; at: number }) => {
    if (at) caret.current = at;
    onChange(toText(renumber(next)));
  };
  const edit = (index: number, text: string) => {
    setHere(null);
    if (!text.includes('\n')) { commit(lines.map((l, i) => (i === index ? { ...l, text } : l))); return; }
    // Pasted lines land as lines.
    const [first, ...rest] = text.split('\n');
    const pasted = rest.map(parseLine);
    commit([...lines.slice(0, index), { ...lines[index], text: first }, ...pasted, ...lines.slice(index + 1)], { index: index + pasted.length, at: pasted[pasted.length - 1].text.length });
  };
  const onKey = (index: number, e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget, line = lines[index];
    const at = el.selectionStart, plain = el.selectionStart === el.selectionEnd;
    const kind = lineKind(line.mark);
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      setHere(null);
      // Enter on an empty list line ends the list.
      if (line.text === '' && (kind === 'check' || kind === 'done' || kind === 'bullet' || kind === 'num' || kind === 'quote')) {
        commit(lines.map((l, i) => (i === index ? { ...l, mark: '' } : l)), { index, at: 0 });
        return;
      }
      const made: Line = { indent: line.indent, mark: nextMark(line.mark), text: line.text.slice(el.selectionEnd) };
      commit([...lines.slice(0, index), { ...line, text: line.text.slice(0, at) }, made, ...lines.slice(index + 1)], { index: index + 1, at: 0 });
    } else if (e.key === 'Backspace' && plain && at === 0) {
      if (line.mark !== '') {
        e.preventDefault();
        commit(lines.map((l, i) => (i === index ? { ...l, mark: '' } : l)), { index, at: 0 });
      } else if (index > 0) {
        e.preventDefault();
        const before = lines[index - 1];
        commit([...lines.slice(0, index - 1), { ...before, text: before.text + line.text }, ...lines.slice(index + 1)], { index: index - 1, at: before.text.length });
      }
    } else if (e.key === 'ArrowUp' && plain && at === 0 && index > 0) {
      e.preventDefault();
      fields.current[index - 1]?.focus();
    } else if (e.key === 'ArrowDown' && plain && at === el.value.length && index < lines.length - 1) {
      e.preventDefault();
      const next = fields.current[index + 1];
      next?.focus();
      next?.setSelectionRange(0, 0);
    }
  };
  const tick = (index: number) => {
    setHere(null);
    commit(lines.map((l, i) => (i === index ? { ...l, mark: l.mark.replace(/\[([ xX])\]/, (_, c: string) => (c === ' ' ? '[x]' : '[ ]')) } : l)));
  };

  return (
    <div className="srp-doc" ref={root}>
      {lines.map((line, index) => {
        const kind = lineKind(line.mark);
        const rich = kind === 'p' || kind === 'bullet' || kind === 'num' || kind === 'check' || kind === 'done' ? inlineMarks(line.text) : null;
        return (
          <div key={index} className={`srp-line ${kind}${index === here ? ' here' : ''}${isAside(line.text) ? ' dim' : ''}${kind === 'p' && line.text === '' && lines.length > 1 ? ' blank' : ''}${rich !== null ? ' rich' : ''}${isRule(line) ? ' rule' : ''}`}>
            {kind === 'check' || kind === 'done' ? (
              <button type="button" className="tick" aria-label={kind === 'done' ? 'Untick' : 'Tick'} aria-pressed={kind === 'done'} onClick={() => tick(index)}>✓</button>
            ) : (
              <span className="mk" aria-hidden="true">{kind === 'bullet' ? '•' : kind === 'num' ? line.mark.trim() : ''}</span>
            )}
            <textarea
              ref={(el) => { fields.current[index] = el; }}
              rows={1}
              value={line.text}
              spellCheck
              placeholder={index === here ? 'Pick it up here…' : lines.length === 1 ? 'Start writing…' : ''}
              aria-label={`Line ${index + 1}`}
              onChange={(e) => edit(index, e.target.value)}
              onKeyDown={(e) => onKey(index, e)}
            />
            {rich !== null && <div className="shown" aria-hidden="true">{rich}</div>}
          </div>
        );
      })}
    </div>
  );
}

/** The task's parts, drawn large and unboxed: facts in one strip, stages as a path, the rest by the shapes bank. */
function Facts({ parts }: { parts: Part[] }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const rest = React.useMemo(() => parts.filter((part) => part.kind !== 'pairs' && part.kind !== 'steps'), [parts]);
  React.useEffect(() => {
    const host = ref.current;
    if (!host) return;
    host.replaceChildren(...rest.map((part) => renderPart(part, 2)));
    return () => host.replaceChildren();
  }, [rest]);
  return (
    <>
      {parts.map((part, i) => part.kind === 'steps' ? (
        <ol key={i} className="srp-path">
          {part.items.map((item, j) => {
            const [label = '', date = ''] = item.split(' · ');
            return <li key={j} className={j < part.at ? 'did' : j === part.at ? 'now' : undefined}>{label}{date && <small>{date}</small>}</li>;
          })}
        </ol>
      ) : part.kind === 'pairs' ? (
        <div key={i} className="srp-ribbon">
          {part.items.map((pair, j) => <div key={j}><b>{pair.value}</b><span>{pair.key}</span></div>)}
        </div>
      ) : null)}
      {rest.length > 0 && <div ref={ref} className="srp-parts" />}
    </>
  );
}

// ───────────── the work, block by block ─────────────

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** A countdown for a rehearsal, a workout or a sprint. It runs here and is not kept. */
function TimerBlock({ block }: { block: Extract<WorkBlock, { kind: 'timer' }> }) {
  const [left, setLeft] = React.useState(block.seconds);
  const [running, setRunning] = React.useState(false);
  React.useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setLeft((s) => { if (s <= 1) { setRunning(false); return 0; } return s - 1; }), 1000);
    return () => window.clearInterval(timer);
  }, [running]);
  const steps = block.steps ?? [];
  const at = steps.length ? Math.min(steps.length - 1, Math.floor(((block.seconds - left) / block.seconds) * steps.length)) : -1;
  return (
    <div className="srp-timer">
      <div className="face"><b>{clock(left)}</b><span>{block.label}</span></div>
      <div className="ctl">
        <button type="button" className="srp-btn" onClick={() => { if (left === 0) setLeft(block.seconds); setRunning((r) => !r); }}>{running ? 'Pause' : left === block.seconds ? 'Start' : left === 0 ? 'Again' : 'Go on'}</button>
        {left !== block.seconds && <button type="button" className="srp-chip" onClick={() => { setRunning(false); setLeft(block.seconds); }}>Reset</button>}
      </div>
      {steps.length > 0 && <ol className="steps">{steps.map((step, i) => <li key={i} className={i === at && left !== block.seconds ? 'now' : i < at ? 'did' : undefined}>{step}</li>)}</ol>}
    </div>
  );
}

// How many boxes a checklist has, and how many are ticked.
const tallyOf = (body: string) => {
  const boxes = body.split('\n').filter((l) => /^\s*[-*]\s+\[[ xX]\]/.test(l));
  return { all: boxes.length, ticked: boxes.filter((l) => /\[[xX]\]/.test(l)).length };
};

/** A small icon from the shapes bank. */
function Ico({ name }: { name: IconName }) {
  const ref = React.useRef<HTMLSpanElement>(null);
  React.useEffect(() => {
    const host = ref.current;
    if (!host) return;
    host.replaceChildren(iconOf(name));
    return () => host.replaceChildren();
  }, [name]);
  return <span ref={ref} style={{ display: 'contents' }} aria-hidden="true" />;
}

/** An object's frame: its bar names it and shows how it stands. */
function Win({ app, icon, title, right, className, children }: {
  app: string; icon: IconName; title: string; right?: React.ReactNode; className?: string; children: React.ReactNode;
}) {
  return (
    <div className={`srp-block srp-win win-${app}${className ? ` ${className}` : ''}`}>
      <div className="srp-title"><Ico name={icon} /><b>{title}</b>{right && <span className="r">{right}</span>}</div>
      {children}
    </div>
  );
}

/**
 * One block of the work, drawn as the object it is. `lead` is the block to jump into: it is lit, takes the caret,
 * and its bar carries `status` (whether what he typed is saved).
 */
function BlockView({ block, title, href, lead, status, focusJump, onChange, land }: {
  block: WorkBlock; title: string; href: string | null; lead: boolean; status: React.ReactNode; focusJump: boolean; onChange: (block: WorkBlock) => void;
  /** The step to land on (a checklist's box), when the task was opened from it. */
  land?: string;
}) {
  const [copied, setCopied] = React.useState(false);
  const state = lead ? status : undefined;
  switch (block.kind) {
    case 'doc':
      return (
        <Win app="notes" icon="notes" title={block.label ?? title} right={state}>
          <div className="srp-body">
            <Doc value={block.body} onChange={(body) => onChange({ ...block, body })} focusJump={lead && focusJump} lit={lead} />
          </div>
        </Win>
      );
    case 'checklist': {
      const boxes = block.body.split('\n').filter((l) => /^\s*[-*]\s+\[[ xX]\]/.test(l)).map((l) => /\[[xX]\]/.test(l));
      const ticked = boxes.filter(Boolean).length;
      return (
        <Win app="list" icon="list" title={block.label ?? 'To tick'}
          right={boxes.length > 0 ? <>{boxes.length <= 12 && <span className="srp-pips" aria-hidden="true">{boxes.map((on, i) => <i key={i} className={on ? 'on' : undefined} />)}</span>}{ticked} of {boxes.length}</> : state}>
          <div className="srp-body">
            <Doc value={block.body} onChange={(body) => onChange({ ...block, body })} focusJump={lead && focusJump} lit={lead} land={lead ? land : undefined} />
          </div>
        </Win>
      );
    }
    case 'letter': {
      const mailto = `mailto:${encodeURIComponent(block.to)}?subject=${encodeURIComponent(block.subject)}&body=${encodeURIComponent(block.body)}`;
      return (
        <Win app="mail" icon="mail" title="New message" right="Draft · not sent" className="srp-letter">
          <label><span>To</span><input value={block.to} onChange={(e) => onChange({ ...block, to: e.target.value })} aria-label="To" /></label>
          <label><span>Subject</span><input value={block.subject} onChange={(e) => onChange({ ...block, subject: e.target.value })} aria-label="Subject" /></label>
          <div className="srp-body">
            <Doc value={block.body} onChange={(body) => onChange({ ...block, body })} focusJump={lead && focusJump} lit={lead} />
          </div>
          <div className="srp-under">
            {block.to.includes('@') && <a className="srp-btn go" href={mailto} style={{ color: '#fff' }}>Open it in your mail ↗</a>}
            <button type="button" className="srp-btn quiet" onClick={() => { void navigator.clipboard?.writeText(block.body).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1800); }).catch(() => {}); }}>{copied ? 'Copied ✓' : 'Copy the words'}</button>
            {href && <a href={href} target="_blank" rel="noopener noreferrer">Open the thread ↗</a>}
            <span className="sp">OpenClaw drafts. Sending is yours.</span>
          </div>
        </Win>
      );
    }
    case 'problem':
      return (
        <Win app="problem" icon="problem" title={block.label ?? 'Problem'} right={state} className="srp-problem">
          <div className="srp-body">
            <p className="prompt">{block.prompt}</p>
            {block.given && <pre>{block.given}</pre>}
            <span className="srp-lab">Your work</span>
            <Doc value={block.work} onChange={(work) => onChange({ ...block, work })} focusJump={lead && focusJump} lit={lead} />
          </div>
        </Win>
      );
    case 'fields': {
      const filled = block.items.filter((f) => f.value.trim() !== '').length;
      return (
        <Win app="form" icon="doc" title={block.label ?? 'The form'} right={`${filled} of ${block.items.length} filled`} className="srp-fields">
          <div className="srp-body">
            {block.items.map((field, i) => (
              <label key={i} className={field.needs && field.value.trim() === '' ? 'needs' : undefined}>
                <span>{field.label}</span>
                <input
                  value={field.value}
                  placeholder={field.needs ? field.hint ?? 'Only you know this' : ''}
                  onChange={(e) => onChange({ ...block, items: block.items.map((f, j) => (j === i ? { ...f, value: e.target.value } : f)) })}
                />
                {field.needs && field.value.trim() === '' && <i>Only you can fill this in</i>}
              </label>
            ))}
          </div>
          {href && <div className="srp-under"><a href={href} target="_blank" rel="noopener noreferrer">Open the real form ↗</a><span className="sp">Nothing is submitted from here.</span></div>}
        </Win>
      );
    }
    case 'choices':
      return (
        <div className="srp-block srp-choices">
          <p className="prompt">{block.prompt}</p>
          <div className="opts" role="radiogroup" aria-label={block.prompt}>
            {block.options.map((option, i) => (
              <button key={i} type="button" role="radio" className={block.picked === i ? 'on' : undefined} aria-checked={block.picked === i}
                onClick={() => onChange({ ...block, ...(block.picked === i ? { picked: undefined } : { picked: i }) })}>
                <b>{option.title}</b>
                {option.detail && <span>{option.detail}</span>}
                {option.points && <ul>{option.points.map((point, j) => <li key={j}>{point}</li>)}</ul>}
              </button>
            ))}
          </div>
        </div>
      );
    case 'slides': {
      const slide = block.items[block.at] ?? block.items[0];
      const set = (patch: Partial<typeof slide>) => onChange({ ...block, items: block.items.map((s, j) => (j === block.at ? { ...s, ...patch } : s)) });
      return (
        <Win app="deck" icon="slides" title={title} right={`Slide ${block.at + 1} of ${block.items.length}`}>
          <div className="srp-slides">
            <div className="strip" role="tablist" aria-label="Slides">
              {block.items.map((s, i) => (
                <button key={i} type="button" role="tab" aria-selected={i === block.at} className={i === block.at ? 'on' : undefined} onClick={() => onChange({ ...block, at: i })}>
                  <small>{i + 1}</small><span>{s.title}</span>
                </button>
              ))}
            </div>
            <div className="stage">
              <div className="slide">
                <input className="ttl" value={slide.title} onChange={(e) => set({ title: e.target.value })} aria-label="Slide title" />
                <Doc key={block.at} value={slide.body ?? ''} onChange={(body) => set({ body })} focusJump={lead && focusJump} lit={false} />
              </div>
              <label className="notes"><span>What you will say</span>
                <textarea rows={2} value={slide.notes ?? ''} placeholder="Speaker notes" onChange={(e) => set({ notes: e.target.value })} />
              </label>
            </div>
          </div>
        </Win>
      );
    }
    case 'timer':
      return <Win app="timer" icon="timer" title={block.label}><div className="srp-body"><TimerBlock block={block} /></div></Win>;
    case 'reading':
      return (
        <div className="srp-block srp-reading">
          <div className="srp-cover"><b>{block.title}</b>{block.by && <span>{block.by}</span>}</div>
          {block.excerpt && <blockquote>{block.excerpt}</blockquote>}
          {block.href && <a className="srp-btn" href={block.href} target="_blank" rel="noopener noreferrer">Open it ↗</a>}
        </div>
      );
    case 'part':
      return <div className="srp-block srp-pic"><Facts parts={[block.part]} /></div>;
    case 'file':
      return null;   // a file has a tab of its own (FileTab)
  }
}

/** What the pane and the work card share about the work on file: its version, and whether he has unsaved typing. */
/**
 * What the pane and what saves the work share: the version on file, whether he has unsaved typing, and the blocks
 * as he last left them. The work card and a file's tab are drawn one at a time, each saving the same blocks; the
 * one that is drawn next starts from what the last one held, not from the copy the pane first read.
 */
interface WorkSync { rev: number; busy: boolean; held?: { key: string; blocks: WorkBlock[] } }
type SaveState = 'idle' | 'saving' | 'saved' | 'failed';
/** One value per version of the work the pane was given: what is drawn from it is drawn again when it changes. */
const workKey = (work: ResolvedWork) => `${work.baseHash}|${work.edited}|${work.rev}`;

/** The work's blocks as he changes them, saving themselves a moment after he stops. */
function useWorkSaver(taskId: string, work: ResolvedWork, sync: React.RefObject<WorkSync>, onWork: (work: ResolvedWork | null) => void) {
  const key = workKey(work);
  const held = sync.current.held?.key === key ? sync.current.held.blocks : null;
  const [blocks, setBlocks] = React.useState(held ?? work.blocks);
  const [state, setState] = React.useState<SaveState>('idle');
  const saved = React.useRef(held ?? work.blocks);
  const timer = React.useRef<number | null>(null);
  const latest = React.useRef(blocks);
  latest.current = blocks;
  // The version on file his blocks started from, and the blocks he has changed since: OpenClaw may write the
  // work from a chat while he is in it, and a save then lays only his changed blocks over what it wrote.
  const rev = React.useRef(held ? Math.max(work.rev, sync.current.rev) : work.rev);
  const dirty = React.useRef(new Set<string>());

  // One save is out at a time, and the next one sent is always the newest text. Two out together
  // could arrive in either order: an older text could land last, on the page ("Saved") and in the
  // journal.
  const sending = React.useRef(false);
  const waiting = React.useRef<WorkBlock[] | null>(null);
  const save = React.useCallback(async (next: WorkBlock[]) => {
    if (sending.current) { waiting.current = next; return; }
    if (next === saved.current) { sync.current.busy = false; return; }
    sending.current = true;
    setState('saving');
    const changed = [...dirty.current];
    dirty.current = new Set();
    let ok = false;
    let merged: ResolvedWork | null = null;
    try {
      const json = await post('/api/tasks/hook-work', { taskId, action: 'save', blocks: next, baseHash: work.baseHash, seen: rev.current, changed });
      ok = !!json?.success;
      const now = json?.data as ResolvedWork | null | undefined;
      // A merged answer is shown below, and brings its own version with it. Until then his next save still
      // counts from the version he was typing in, so it is laid over OpenClaw's blocks the same way.
      if (ok && now && json.merged === true) merged = now;
      else if (ok && now) rev.current = sync.current.rev = now.rev;
    } catch { /* reported below */ }
    sending.current = false;
    if (ok) saved.current = next;
    else for (const id of changed) dirty.current.add(id);
    const queued = waiting.current;
    waiting.current = null;
    if (queued && queued !== saved.current) { void save(queued); return; }
    sync.current.busy = false;
    setState(ok ? 'saved' : 'failed');
    // OpenClaw wrote the work while he was typing: what is on file now is its blocks with his changed ones over them.
    if (merged) { saved.current = latest.current; onWork(merged); }
  }, [taskId, work.baseHash, sync, onWork]);
  const change = (block: WorkBlock) => {
    const next = latest.current.map((b) => (b.id === block.id ? block : b));
    dirty.current.add(block.id);
    sync.current.busy = true;
    sync.current.held = { key, blocks: next };
    setBlocks(next);
    setState('idle');
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void save(next), 800);
  };
  // Leaving the task saves what is still unsaved.
  React.useEffect(() => {
    const shared = sync.current;
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
      shared.busy = false;
      if (latest.current !== saved.current) void post('/api/tasks/hook-work', { taskId, action: 'save', blocks: latest.current, baseHash: work.baseHash, seen: rev.current, changed: [...dirty.current] }).catch(() => {});
    };
  }, [taskId, work.baseHash, sync]);

  const takeTheirs = async () => {
    if (timer.current) window.clearTimeout(timer.current);
    waiting.current = null;
    const json = await post('/api/tasks/hook-work', { taskId, action: 'reset' }).catch(() => null);
    if (json?.success) {
      saved.current = latest.current;   // his version was dropped on purpose: nothing to save on the way out
      onWork((json.data as ResolvedWork | null) ?? null);
    } else {
      // His text is still the one on file, so what he typed since the last save still has to get there.
      setState('failed');
      void save(latest.current);
    }
  };
  return { blocks, state, change, takeTheirs };
}

/** The started work: the step to take now, then its blocks, which save themselves as he works in them. */
function WorkCard({ taskId, work, next, focusJump, narrow, quiet, again, sync, onWork, land }: {
  taskId: string; work: ResolvedWork; next: string; focusJump: boolean; narrow: boolean; quiet: boolean; again: boolean; sync: React.RefObject<WorkSync>; onWork: (work: ResolvedWork | null) => void;
  /** The step it was opened on (a step behind its form on the sky): the checklist that has it is the one lit. */
  land?: string;
}) {
  const { blocks: all, state, change, takeTheirs } = useWorkSaver(taskId, work, sync, onWork);
  // A file of the task has a tab of its own (FileTab): here are the blocks he works in.
  const blocks = React.useMemo(() => all.filter((block) => block.kind !== 'file'), [all]);
  const edited = work.edited || all !== work.blocks;
  const status = (
    <>
      <i className={`led${state === 'saving' ? ' busy' : state === 'failed' ? ' bad' : ''}`} aria-hidden="true" />
      <span role="status">{state === 'saving' ? 'Saving…' : state === 'failed' ? 'Not saved. Keep typing to retry' : state === 'idle' && all === work.blocks && work.by === 'openclaw' ? 'Written by OpenClaw in chat' : state === 'saved' || edited ? 'Saved' : 'Started by OpenClaw'}</span>
    </>
  );
  // The block to jump into is the one holding the step he opened it on, else the first one he acts in; what comes
  // before it is context.
  const landing = land ? blocks.findIndex((b) => b.kind === 'checklist' && workChecklist([b]).some((item) => !item.done && sameStep(item.text, land))) : -1;
  const lead = landing >= 0 ? landing : blocks.findIndex(isActive);
  // Two things on the desk: a short list sits beside the page, letter or form it goes with, on the side it came.
  const listAt = blocks.length === 2 ? blocks.findIndex((b) => b.kind === 'checklist' && tallyOf(b.body).all <= 7) : -1;
  const other = listAt >= 0 ? blocks[1 - listAt] : undefined;
  const desk = !narrow && other !== undefined && (other.kind === 'doc' || other.kind === 'letter' || other.kind === 'fields' || other.kind === 'problem');
  const host = React.useRef<HTMLElement>(null);
  // The one thing to do next: pressing it takes him to the lit line, with the caret in it.
  const jump = () => {
    const field = host.current?.querySelector<HTMLElement>('.srp-line.here textarea, .srp-fields label.needs input') ?? host.current?.querySelector<HTMLElement>('textarea, input');
    if (!field) return;
    field.scrollIntoView({ behavior: 'smooth', block: 'center' });
    field.focus({ preventScroll: true });
  };

  return (
    <section ref={host} className={`srp-work${again ? ' again' : ''}${desk ? ` desk${listAt === 0 ? ' listfirst' : ''}` : ''}`} aria-label="The work, started">
      {!quiet && (
        <div className="srp-jumprow">
          <button type="button" className="srp-jump" onClick={jump}><i className="play" aria-hidden="true">▶</i><span>{next || work.title}</span></button>
          {work.href && <a href={work.href} target="_blank" rel="noopener noreferrer">Finish it there ↗</a>}
        </div>
      )}
      {blocks.map((block, index) => (
        <BlockView key={block.id} block={block} title={work.title} href={work.href} lead={index === Math.max(0, lead)} status={status} focusJump={focusJump} onChange={change} land={landing === index ? land : undefined} />
      ))}
      {(work.newer || work.edited) && (
        <div className="srp-foot">
          {work.newer && <span>OpenClaw has started this again since you worked on it.</span>}
          {work.edited && <button type="button" className="srp-chip" onClick={() => void takeTheirs()}>{work.newer ? 'Take OpenClaw’s new version' : 'Back to OpenClaw’s start'}</button>}
        </div>
      )}
    </section>
  );
}

/** A file of the task, in its own tab: the file as it is, and (a deck) what he will say on each page, saved with the work. */
function FileTab({ taskId, work, blockId, sync, onWork, page, onPage, onAsk, onAskText, head, zoom }: {
  taskId: string; work: ResolvedWork; blockId: string; sync: React.RefObject<WorkSync>; onWork: (work: ResolvedWork | null) => void;
  page: number; onPage: (page: number) => void; onAsk: () => void; onAskText: (text: string) => void; head: React.ReactNode; zoom: number;
}) {
  const { blocks, state, change } = useWorkSaver(taskId, work, sync, onWork);
  const block = blocks.find((each): each is FileBlock => each.kind === 'file' && each.id === blockId);
  if (!block) return null;
  const note = (index: number, text: string) => {
    const notes = [...(block.notes ?? [])];
    while (notes.length <= index) notes.push('');
    notes[index] = text;
    change({ ...block, notes });
  };
  return <FileSurface taskId={taskId} block={block} page={page} onPage={onPage} onNote={note} saving={state} onAsk={onAsk} onAskText={onAskText} head={head} zoom={zoom} />;
}

/**
 * One step of a job's thread, in its own tab of the job's workspace: its head (when it is; an open step's own Done
 * and Let go), then its work. An open step's work is his to change and saves to the step itself; a finished step's
 * is kept as it was, to read.
 */
function StepSheet({ step, narrow, focusJump, busy, onDone, onLetGo, land, moved }: {
  step: ThreadStep; narrow: boolean; focusJump: boolean; busy: boolean; onDone: () => void; onLetGo: () => void; land?: string;
  /** This step is the one the job's last move made: the line that says so. */
  moved?: MoveLine | null;
}) {
  const id = step.taskId, open = step.open;
  const [work, setWork] = React.useState<ResolvedWork | null | undefined>(undefined);
  const sync = React.useRef<WorkSync>({ rev: 0, busy: false });
  React.useEffect(() => {
    let cancelled = false;
    // Opening an open step's tab marks the step started, as opening it on the sky does; a finished one is only read.
    const read = open ? post('/api/tasks/hook-work', { taskId: id, action: 'open' }) : fetch(`/api/tasks/hook-work?id=${encodeURIComponent(id)}`).then((r) => r.json());
    read.then((json) => { if (!cancelled) setWork(json?.success ? (json.data as ResolvedWork | null) : null); }).catch(() => { if (!cancelled) setWork(null); });
    return () => { cancelled = true; };
  }, [id, open]);
  React.useEffect(() => { if (work) sync.current.rev = work.rev; }, [work]);
  // OpenClaw writes an open step's work from a chat sent from this tab: it is checked every few seconds, as the
  // pane checks its own, and never over his unsaved typing.
  const loaded = work !== undefined;
  React.useEffect(() => {
    if (!open || !loaded) return;
    let cancelled = false;
    const timer = window.setInterval(() => void (async () => {
      if (document.visibilityState !== 'visible' || sync.current.busy) return;
      try {
        const peek = (await (await fetch(`/api/tasks/workspace?id=${encodeURIComponent(id)}&peek=1`)).json())?.data as { rev?: unknown } | undefined;
        if (cancelled || typeof peek?.rev !== 'number' || peek.rev === sync.current.rev || sync.current.busy) return;
        const json = await (await fetch(`/api/tasks/hook-work?id=${encodeURIComponent(id)}`)).json();
        if (!cancelled && json?.success && !sync.current.busy) setWork(json.data as ResolvedWork | null);
      } catch { /* the next check tries again */ }
    })(), 4000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [id, open, loaded]);
  // A later version (OpenClaw wrote it) is shown in place: it does not rise in again or take the caret.
  const firstRev = React.useRef<number | null>(null);
  if (work && firstRev.current === null) firstRev.current = work.rev;
  const again = !!work && firstRev.current !== work.rev;
  const blocks = (work?.blocks ?? []).filter((block) => block.kind !== 'file').length;
  const startOwn = async () => {
    const made: WorkBlock[] = [{ kind: 'doc', id: 'notes', label: 'Your notes', body: '' }];
    const json = await post('/api/tasks/hook-work', { taskId: id, action: 'save', blocks: made }).catch(() => null);
    if (json?.success) setWork((json.data as ResolvedWork | null) ?? null);
  };
  return (
    <div className="srp-col">
      <StepHead step={step} busy={busy} onDone={onDone} onLetGo={onLetGo} moved={moved} />
      {work && blocks > 0 ? (open
        ? <WorkCard key={workKey(work)} taskId={id} work={work} next="" focusJump={focusJump && !again} narrow={narrow} quiet={false} again={again} sync={sync} onWork={setWork} land={land} />
        : (
          <fieldset className="srw-frozen" disabled aria-label="This step’s work, as it was when it was done">
            <WorkCard key={workKey(work)} taskId={id} work={work} next="" focusJump={false} narrow={narrow} quiet again={false} sync={sync} onWork={() => {}} />
          </fieldset>
        )) : (
        <section className="srp-work srp-empty" aria-label="This step’s work">
          <p>{work === undefined ? 'Opening…' : open ? 'Nothing is written in this step yet. Ask OpenClaw from this tab and what it prepares lands here, or start it yourself.' : 'Nothing was written in this step.'}</p>
          {open && work !== undefined && <div className="acts"><button type="button" className="srp-btn quiet" onClick={() => void startOwn()}>Start it yourself here</button></div>}
        </section>
      )}
    </div>
  );
}

// ───────────── the side ─────────────

function Oc({ item }: { item: { oc?: true; src: string } }) {
  if (!item.oc) return null;
  const read = SRC_LABEL[item.src];
  return <span className={`srp-oc${read ? '' : ' guess'}`} title={read ? `OpenClaw read this in ${read}` : 'OpenClaw’s inference, not something it read. May be wrong.'}>{read ? `OpenClaw · ${read}` : 'OpenClaw guess'}</span>;
}

/** A fix OpenClaw suggests beside a warning: press, confirm, done. */
function Fix({ action, brief, onDone }: { action: BriefAction; brief: TaskBrief; onDone: (id: string) => void }) {
  const [phase, setPhase] = React.useState<'idle' | 'confirm' | 'running' | 'done'>(action.done ? 'done' : 'idle');
  const [error, setError] = React.useState<string | null>(null);
  if (phase === 'done') return <div className="srp-act"><span className="ok">Done: {action.label}</span></div>;
  const run = async () => {
    setPhase('running');
    setError(null);
    try {
      await runBriefAction(action, brief);
      setPhase('done');
      onDone(action.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That didn’t work.');
      setPhase('confirm');
    }
  };
  return (
    <div className="srp-act">
      {phase === 'idle' ? (
        <button type="button" className="srp-chip" onClick={() => setPhase('confirm')}>{action.label}</button>
      ) : (
        <>
          <span>{confirmText(action, brief)}</span>
          <button type="button" className="srp-chip" disabled={phase === 'running'} onClick={() => void run()}>{phase === 'running' ? 'Working…' : 'Confirm'}</button>
          <button type="button" className="srp-chip" disabled={phase === 'running'} onClick={() => { setPhase('idle'); setError(null); }}>Cancel</button>
          {action.kind === 'save-notes' && <pre>{action.markdown}</pre>}
          {error && <span className="err" role="alert">{error}</span>}
        </>
      )}
    </div>
  );
}

function ago(iso: string | null): string {
  if (!iso) return '';
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  if (mins < 48 * 60) return `${Math.round(mins / 60)}h ago`;
  return `${Math.round(mins / 1440)}d ago`;
}

/** What OpenClaw wants him to know before he starts, said plainly, with a one-press fix where there is one. */
function Asides({ brief, warnings, onActionDone }: { brief: TaskBrief; warnings: boolean; onActionDone: (id: string) => void }) {
  // A warning, or anything with a fix to press, is said before the work; the rest waits with what the Journal knows.
  const flags = brief.flags.filter((f) => (f.level === 'warn' || f.action !== undefined) === warnings);
  if (flags.length === 0) return null;
  return (
    <div className="srp-asides">
      {flags.map((f, i) => (
        <div key={i} className={`srp-flag ${f.level}`}>
          {noIds(f.text)}<Oc item={f} />
          {f.action && <Fix action={f.action} brief={brief} onDone={onActionDone} />}
        </div>
      ))}
    </div>
  );
}

/** Everything else the Journal knows, folded away under the work. Nothing is drawn for what it does not know. */
function More({ brief, what, onGoto, onActionDone }: { brief: TaskBrief; what: string; onGoto: (id: string) => void; onActionDone: (id: string) => void }) {
  const go = (r: BriefRelated) => { if (r.state !== 'target' && r.state !== 'done') onGoto(r.taskId); };
  const notes = brief.flags.filter((f) => f.level !== 'warn' && f.action === undefined).length;
  const has = [
    notes > 0 && `${notes} thing${notes === 1 ? '' : 's'} to know`,
    brief.steps.length > 0 && `${brief.steps.length} step${brief.steps.length === 1 ? '' : 's'}`,
    brief.related.length > 0 && `${brief.related.length} connected`,
    brief.facts.length > 0 && `${brief.facts.length} fact${brief.facts.length === 1 ? '' : 's'}`,
    brief.sections.length > 0 && 'notes',
    brief.history.length > 0 && 'history',
  ].filter((entry): entry is string => typeof entry === 'string');
  if (has.length === 0 && what === '') return null;
  return (
    <details className="srp-more" open={brief.runway ? true : undefined}>
      <summary>What the Journal knows<em>{has.join(' · ')}</em></summary>
      <div className="in">
        {what !== '' && <section className="srp-sec"><h4>What it is</h4><p>{what}</p></section>}
        {notes > 0 && <section className="srp-sec"><h4>Good to know</h4><Asides brief={brief} warnings={false} onActionDone={onActionDone} /></section>}
        {brief.related.length > 0 && (
          <section className="srp-sec">
            <h4>{brief.runway ? 'Runway to the exam' : 'Connected'}</h4>
            <ul className="srp-rel">
              {brief.related.map((r) => (
                <li key={r.taskId}>
                  <button type="button" onClick={() => go(r)} disabled={r.state === 'target' || r.state === 'done'}>
                    <i className={r.state} aria-hidden="true" />
                    <span>{r.short}<em>{r.rel}</em></span>
                    <span className="d">{r.day}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {brief.steps.length > 0 && (
          <section className="srp-sec">
            <h4>Steps</h4>
            <ul className="srp-steps">
              {brief.steps.map((st, i) => (
                <li key={i} className={st.done ? 'done' : undefined}>
                  <span>{st.href ? <a href={st.href} {...outLink(st.href)}>{st.text}</a> : st.text}<Oc item={st} /></span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {brief.facts.length > 0 && (
          <section className="srp-sec">
            <h4>Facts</h4>
            <dl className="srp-facts">
              {brief.facts.map((f, i) => <React.Fragment key={i}><dt>{f.k}</dt><dd>{f.v}<Oc item={f} /></dd></React.Fragment>)}
            </dl>
          </section>
        )}
        {(brief.sections.length > 0 || brief.history.length > 0) && (
          <section className="srp-sec">
            {brief.sections.map((sec) => (
              <details key={sec.title}>
                <summary>{sec.title}<Oc item={sec} /></summary>
                <div className="srp-md">
                  <Markdown components={{ a: ({ href, ...props }) => <a href={href} {...props} {...(href ? outLink(href) : {})} /> }}>{sec.markdown}</Markdown>
                </div>
              </details>
            ))}
            {brief.history.length > 0 && (
              <details>
                <summary>History</summary>
                <ul className="srp-hist">{brief.history.map((h, i) => <li key={i}><span>{h.when}</span>{h.text}</li>)}</ul>
              </details>
            )}
          </section>
        )}
      </div>
    </details>
  );
}

// The page's colour comes from what the task is: its sun, its accent and the sky over it.
type Hue = { a: string; glow: string; sky: string };
const HUES: Record<string, Hue> = {
  warm: { a: '#c2551b', glow: '#ffc98a', sky: '#cfe4ff' },
  mail: { a: '#2563c9', glow: '#b4d3ff', sky: '#ffe6c8' },
  stage: { a: '#8b3fd1', glow: '#e4c6ff', sky: '#ffdbe9' },
  read: { a: '#0f8573', glow: '#aeeeda', sky: '#dff1ff' },
  build: { a: '#3f4fd6', glow: '#c2caff', sky: '#d6f8ff' },
  out: { a: '#d23a68', glow: '#ffc4d3', sky: '#ffeccb' },
  done: { a: '#1f8a52', glow: '#bff0d0', sky: '#e6f4ff' },
  time: { a: '#b07a00', glow: '#ffe394', sky: '#ffe6d8' },
};
const ICON_HUE: Record<string, keyof typeof HUES> = {
  mail: 'mail', call: 'mail', slides: 'stage', video: 'stage', chart: 'stage', read: 'read', link: 'read', code: 'build', app: 'build', jobs: 'build',
  event: 'out', workout: 'out', flame: 'out', sun: 'out', check: 'done', list: 'done', problem: 'time', timer: 'time', clock: 'time',
};
// The kind of page: what the work is decides how wide it is and what it looks like.
const SCENES: Record<WorkBlock['kind'], string> = {
  doc: 'page', checklist: 'list', letter: 'letter', problem: 'problem', fields: 'form', choices: 'pick', slides: 'deck', timer: 'timer', reading: 'read', part: 'page', file: 'page',
};

// ───────────── the pane ─────────────

// The word on a work tab: what sort of thing the work is.
const WORK_TAGS: Record<WorkBlock['kind'], string> = {
  doc: 'doc', checklist: 'list', letter: 'mail', problem: 'work', fields: 'form', choices: 'pick', slides: 'slides', timer: 'timer', reading: 'read', part: 'work', file: 'file',
};
// How wide the opened pane is for a sky this wide (engine.ts workRect), and how many of the three parts fit: a
// phone shows one at a time; a wide screen shows the work and OpenClaw, and the brief too when all three fit.
const paneWidthFor = (sky: number) => (sky < 700 ? sky - 16 : sky - 24);
const colsFor = (sky: number): 1 | 2 | 3 => (sky < 700 ? 1 : paneWidthFor(sky) >= 1500 ? 3 : 2);

// How big one tab is drawn: the steps the buttons and the keys take, and the limits.
const ZOOM_STEPS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3] as const;
const ZOOM_MIN = ZOOM_STEPS[0], ZOOM_MAX = ZOOM_STEPS[ZOOM_STEPS.length - 1]!;
const zoomWithin = (value: number) => Math.round(Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, value)) * 100) / 100;
/** The next step up (1) or down (-1) from a zoom. */
const zoomStep = (from: number, direction: 1 | -1) => (direction > 0
  ? ZOOM_STEPS.find((step) => step > from + 0.004) ?? ZOOM_MAX
  : [...ZOOM_STEPS].reverse().find((step) => step < from - 0.004) ?? ZOOM_MIN);
function readZooms(key: string): Record<string, number> {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(key) ?? '{}');
    const out: Record<string, number> = {};
    if (stored && typeof stored === 'object') for (const [id, value] of Object.entries(stored)) if (typeof value === 'number' && Number.isFinite(value)) out[id] = zoomWithin(value);
    return out;
  } catch { return {}; }
}

// Which sides are open and how wide he dragged them, kept in this browser for every task. A record's (an
// experiment's) sides are kept apart (rBrief, rChats): its brief is where its own page puts what it knows, so it
// opens unless he folded it there.
interface LayoutPrefs { brief?: boolean | undefined; chats?: boolean | undefined; rBrief?: boolean | undefined; rChats?: boolean | undefined; briefW?: number | undefined; chatW?: number | undefined }
const LAYOUT_KEY = 'sr-ws-layout';
const BRIEF_W = { start: 290, min: 240, max: 440 } as const;
// The chats are wide enough for a coding session's diffs and command output; a width he dragged before still holds.
const CHAT_W = { min: 360, max: 1100 } as const;
const within = (value: number, lo: number, hi: number) => Math.round(Math.max(lo, Math.min(hi, value)));
function readLayout(): LayoutPrefs {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(LAYOUT_KEY) ?? '{}');
    if (typeof stored !== 'object' || stored === null) return {};
    const { brief, chats, rBrief, rChats, briefW, chatW } = stored as Record<string, unknown>;
    return {
      ...(typeof brief === 'boolean' ? { brief } : {}), ...(typeof chats === 'boolean' ? { chats } : {}),
      ...(typeof rBrief === 'boolean' ? { rBrief } : {}), ...(typeof rChats === 'boolean' ? { rChats } : {}),
      ...(typeof briefW === 'number' && Number.isFinite(briefW) ? { briefW: within(briefW, BRIEF_W.min, BRIEF_W.max) } : {}),
      ...(typeof chatW === 'number' && Number.isFinite(chatW) ? { chatW: within(chatW, CHAT_W.min, CHAT_W.max) } : {}),
    };
  } catch { return {}; }
}
function keepLayout(patch: LayoutPrefs) {
  try { window.localStorage.setItem(LAYOUT_KEY, JSON.stringify({ ...readLayout(), ...patch })); } catch { /* it still holds for this visit */ }
}
// The work keeps this much room between the sides; with both sides open they give way to their narrowest first.
const WORK_ROOM = 520, WORK_ROOM_BOTH = 420;
/** Both sides fit beside the work at their narrowest (the brief 240, OpenClaw 320, the work 420 and the grips). */
const bothFit = (sky: number) => paneWidthFor(sky) >= BRIEF_W.min + 320 + WORK_ROOM_BOTH + 24;
/**
 * The sides a workspace opens with: OpenClaw beside the work when there is room for a chat, the brief on a very wide
 * screen (a record's brief whenever there is room); what he last chose wins. Both open when both fit; when they do
 * not, a task's brief folds and a record's OpenClaw does.
 */
function opensFor(sky: number, prefs: LayoutPrefs, record = false): { brief: boolean; chats: boolean } {
  const pane = paneWidthFor(sky);
  if (sky < 700) return { brief: false, chats: false };
  if (record) {
    const brief = prefs.rBrief ?? true;
    const chats = prefs.rChats ?? (colsFor(sky) === 3 && (prefs.chats ?? pane >= 1000));
    return { brief, chats: chats && (!brief || bothFit(sky)) };
  }
  const chats = prefs.chats ?? pane >= 1000;
  const brief = (prefs.brief ?? pane >= 2000) && (bothFit(sky) || !chats);
  return { brief, chats };
}
/**
 * A tab of the page's own, beside the work's: an experiment's write-up, a job's Overview and its steps. `late`
 * tabs come after the work's own tab; `ok` badges it done; `about` is what a chat sent from it is about.
 */
interface PaneSheet { id: string; label: string; tag?: string; node: React.ReactNode; ok?: boolean; late?: boolean; title?: string; about?: ChatSurfaceRef }
// A tab of the page's own among the workspace's tabs, and what each tab is.
const sheetTabKey = (id: string) => `sheet:${id}`;
interface TabEntry { key: string; sheet?: PaneSheet; surface?: Surface }
// A phone shows one part of the workspace at a time; these are the tabs at its foot.
const PHONE_TABS = [['brief', 'Brief'], ['work', 'Work'], ['chat', 'Chat']] as const;

export function TaskPane({ taskId, data, onClose, onGoto, onChanged, onLetGo, onUndo, startTab, startThread, startStep, onTab, briefHead, record = false, sheets, asker, pager, daily, step, back, named }: {
  /** A task's id, or a job's thread ("job-<listingId>", lib/interviews/thread.ts): its steps are tabs of it. */
  taskId: string;
  data: SunriseData;
  onClose: () => void;
  onGoto: (taskId: string) => void;
  onChanged: () => void;
  /** `stay`: a step of a job was let go from its tab; the job's workspace stays open. */
  onLetGo: (target: { id: string; listType: string; short: string; title: string; stay?: boolean }) => void;
  onUndo: (text: string, run: () => Promise<unknown>) => void;
  /** The part a link asked for (?tab=): a phone opens on that tab, a wide screen opens its column. */
  startTab?: 'brief' | 'work' | 'chat';
  /** The chat to open on (the bubble under the task on the sky was pressed). */
  startThread?: string;
  /** The step to land on in the work (one of the steps behind its form on the sky was pressed). */
  startStep?: string;
  /** The phone's tab as it changes, for the address; a wide screen, with no tabs, says 'work'. */
  onTab?: (tab: 'brief' | 'work' | 'chat') => void;
  /** Drawn at the head of the brief: what the page itself knows about the thing (an experiment's picture, notes and flag). */
  briefHead?: React.ReactNode;
  /** The workspace is on a record, not a task (an experiment): it is never done, let go or given a date, and its brief stays open. */
  record?: boolean;
  /** Tabs of the page's own, before the work's: what an experiment's write-up says and how it ran. The workspace opens on the first. */
  sheets?: PaneSheet[];
  /** Filled with a way to put a question to OpenClaw in a new chat of this workspace, for buttons inside `sheets`. */
  asker?: React.MutableRefObject<((text: string) => void) | null>;
  /** Filled with a way to show a web page as a tab of this workspace, for buttons inside `sheets`. */
  pager?: React.MutableRefObject<((url: string) => void) | null>;
  /** The workspace is on a daily task: it is done for today and comes back tomorrow, and is never let go, dated or handed over. */
  daily?: { done: boolean };
  /** A job's workspace opened from one of its steps: that step's tab shows first. */
  step?: string;
  /** A way back to the workspace this one was reached from ("‹ Planned"), at the top-left of the pane. Its looks are the page's. */
  back?: { label: string; onBack: () => void };
  /** What a workspace with no form on the sky is called until its brief has been read (the Planned workspace), so its title bar is never empty. */
  named?: string;
}) {
  // A job's thread: the job owns the workspace, its steps are tabs of it, and it is never done or let go itself.
  const jobMode = taskId.startsWith('job-');
  const job = useJobThread(jobMode ? taskId : null, data);
  const thread = job.thread ?? null;
  const [brief, setBrief] = React.useState<TaskBrief | null | undefined>(undefined);   // undefined while loading
  const [work, setWork] = React.useState<ResolvedWork | null | undefined>(undefined);
  const [allDid, setAllDid] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [approved, setApproved] = React.useState(false);   // Approve went through; the sky's next read agrees
  const eyebrow = React.useRef<HTMLSpanElement>(null);
  const root = React.useRef<HTMLDivElement>(null);

  // How much room there is: the work and OpenClaw side by side with the brief too (3), the work beside the sides,
  // which share what room there is (2), or one column on a phone (1). It follows the sky's width, not the pane's
  // own, which is still growing out of the task's form when this first draws.
  const [sky, setSky] = React.useState(() => (typeof window === 'undefined' ? 1800 : window.innerWidth));
  const cols = colsFor(sky);
  const [prefs, setPrefs] = React.useState<LayoutPrefs>(() => (typeof window === 'undefined' ? {} : readLayout()));
  // A record's brief is where its own page puts what it knows, so it opens whenever there is room beside the work.
  const opensOn = (width: number) => opensFor(width, prefs, record);
  const [briefOpen, setBriefOpen] = React.useState(() => opensOn(sky).brief);
  const [chatsOpen, setChatsOpen] = React.useState(() => opensOn(sky).chats);
  React.useLayoutEffect(() => {
    const el = root.current?.closest<HTMLElement>('.sr-sky');
    if (!el) return;
    const first = el.clientWidth;
    const opens = opensOn(first);
    setSky(first);
    setBriefOpen(opens.brief);
    setChatsOpen(opens.chats);
    if (colsFor(first) >= 2 && startTab === 'chat') { setChatsOpen(true); if (!bothFit(first)) setBriefOpen(false); }
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => setSky(el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  // On a phone the pane is the whole screen and shows one part at a time, chosen by the tabs at its foot. It opens
  // on the work.
  const phone = cols === 1;
  const [tab, setTab] = React.useState<'brief' | 'work' | 'chat'>(startTab ?? 'work');
  const tabSink = React.useRef(onTab);
  tabSink.current = onTab;
  React.useEffect(() => { tabSink.current?.(phone ? tab : 'work'); }, [phone, tab]);
  // The pane is exactly the part of the screen the keyboard leaves, so what is typed in sits right above it; the
  // tabs step aside while the keyboard is up. Pinch-zoomed, the pane keeps the whole window.
  const [keyboard, setKeyboard] = React.useState(false);
  React.useEffect(() => {
    if (!phone) return;
    const pane = root.current?.closest<HTMLElement>('.sr-pane');
    const vv = window.visualViewport;
    if (!pane || !vv) return;   // without it the pane is 100dvh tall (sunrise-css)
    let frame = 0;
    const apply = () => {
      frame = 0;
      const pinched = vv.scale > 1.05;
      pane.style.setProperty('--vvh', `${Math.round(pinched ? window.innerHeight : vv.height)}px`);
      pane.style.setProperty('--vvt', `${Math.round(pinched ? 0 : Math.max(0, vv.offsetTop))}px`);
      setKeyboard(!pinched && window.innerHeight - vv.height > 150);
    };
    const later = () => { if (!frame) frame = window.requestAnimationFrame(apply); };
    apply();
    vv.addEventListener('resize', later);
    vv.addEventListener('scroll', later);
    return () => {
      window.cancelAnimationFrame(frame);
      vv.removeEventListener('resize', later);
      vv.removeEventListener('scroll', later);
      pane.style.removeProperty('--vvh');
      pane.style.removeProperty('--vvt');
      setKeyboard(false);
    };
  }, [phone]);
  // Each side opens and folds on its own: both, either or neither. Where both do not fit beside the work, opening
  // one folds the other. On a phone each is a tab. What he opens or folds is how the next workspace opens too (a
  // record's, how the next record's does).
  const roomForBoth = bothFit(sky);
  const keep = (patch: LayoutPrefs) => { setPrefs((was) => ({ ...was, ...patch })); keepLayout(patch); };
  const showBrief = (on: boolean) => { if (phone) { setTab(on ? 'brief' : 'work'); return; } setBriefOpen(on); keep(record ? { rBrief: on } : { brief: on }); if (on && !roomForBoth) setChatsOpen(false); };
  const showChats = (on: boolean) => { if (phone) { setTab(on ? 'chat' : 'work'); return; } setChatsOpen(on); keep(record ? { rChats: on } : { chats: on }); if (on && !roomForBoth) setBriefOpen(false); };
  const briefShown = briefOpen || phone;
  const chatsShown = chatsOpen || phone;
  React.useEffect(() => { if (cols >= 2 && !roomForBoth && briefOpen && chatsOpen) setBriefOpen(false); }, [cols, roomForBoth, briefOpen, chatsOpen]);
  // "Work only" is pressed while both sides are folded. Pressed, it folds both for now; pressed again it gives back
  // the sides as they last were. It is not how the next task opens.
  const workOnly = !phone && !briefOpen && !chatsOpen;
  const sidesBefore = React.useRef({ brief: false, chats: true });
  React.useEffect(() => { if (briefOpen || chatsOpen) sidesBefore.current = { brief: briefOpen, chats: chatsOpen }; }, [briefOpen, chatsOpen]);
  const toggleWorkOnly = () => {
    if (workOnly) {
      const was = sidesBefore.current;
      setBriefOpen(was.brief && (roomForBoth || !was.chats));
      setChatsOpen(was.chats || !was.brief);
      return;
    }
    setBriefOpen(false);
    setChatsOpen(false);
  };
  // Ctrl or ⌘ and B folds or opens the brief, with Alt too OpenClaw (as in Cursor). A page live in OpenClaw's
  // browser takes its own keys, and a field that writes bold keeps Ctrl B.
  const sideKeys = React.useRef({ showBrief, showChats, briefOpen, chatsOpen, phone });
  sideKeys.current = { showBrief, showChats, briefOpen, chatsOpen, phone };
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || (event.code !== 'KeyB' && event.key.toLowerCase() !== 'b')) return;
      const now = sideKeys.current;
      if (now.phone || !root.current?.isConnected) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('.srb-screen')) return;
      if (!event.altKey && target instanceof HTMLElement && target.isContentEditable) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.altKey) now.showChats(!now.chatsOpen);
      else now.showBrief(!now.briefOpen);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  // How wide the sides are: where he dragged them, else the brief narrow and OpenClaw about a third. The work
  // always keeps room of its own; with both sides open the sides give way first.
  const pane = paneWidthFor(sky);
  const workRoom = briefOpen && chatsOpen ? WORK_ROOM_BOTH : WORK_ROOM;
  const briefW = Math.min(prefs.briefW ?? BRIEF_W.start, Math.max(BRIEF_W.min, pane - workRoom - (chatsOpen ? (briefOpen ? 320 : CHAT_W.min) : 0)));
  const chatW = Math.min(prefs.chatW ?? within(pane * 0.35, 420, 720), Math.max(320, pane - workRoom - (briefOpen ? briefW + 24 : 0)));
  const drag = (side: 'brief' | 'chats') => (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const grip = event.currentTarget;
    const from = event.clientX;
    const start = side === 'brief' ? briefW : chatW;
    let now = start;
    const move = (e: PointerEvent) => {
      now = side === 'brief' ? within(start + e.clientX - from, BRIEF_W.min, BRIEF_W.max) : within(start - (e.clientX - from), CHAT_W.min, CHAT_W.max);
      setPrefs((was) => (side === 'brief' ? { ...was, briefW: now } : { ...was, chatW: now }));
    };
    const end = () => {
      grip.classList.remove('on');
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', end);
      grip.removeEventListener('pointercancel', end);
      if (now !== start) keepLayout(side === 'brief' ? { briefW: now } : { chatW: now });
    };
    grip.classList.add('on');
    try { grip.setPointerCapture(event.pointerId); } catch { /* the drag still follows while the pointer is over the grip */ }
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
  };
  const [needsFolded, setNeedsFolded] = React.useState(false);

  const loadBrief = React.useCallback(() => {
    fetch(`/api/tasks/brief?id=${encodeURIComponent(taskId)}`)
      .then((r) => r.json())
      .then((json) => setBrief(json.success ? json.data as TaskBrief : null))
      .catch(() => setBrief((b) => b ?? null));
  }, [taskId]);
  // Opening a task has OpenClaw fill its brief when it is due one (a task outside the background list has none
  // until it is opened); the brief is read once at once and again when that is queued.
  React.useEffect(() => {
    loadBrief();
    if (jobMode || taskId.startsWith('card:')) return;
    void post('/api/tasks/brief-agent', { action: 'open', taskId }).then(loadBrief).catch(() => null);
  }, [loadBrief, jobMode, taskId]);
  // Opening a task marks it started, and brings back its work as it stands: his text, or OpenClaw's. A job is never
  // started (its steps are): its own work is only read.
  React.useEffect(() => {
    let cancelled = false;
    (jobMode ? fetch(`/api/tasks/hook-work?id=${encodeURIComponent(taskId)}`).then((r) => r.json()) : post('/api/tasks/hook-work', { taskId, action: 'open' }))
      .then((json) => { if (!cancelled) setWork(json?.success ? (json.data as ResolvedWork | null) : null); })
      .catch(() => { if (!cancelled) setWork(null); });
    return () => { cancelled = true; };
  }, [taskId, jobMode]);

  // OpenClaw's own work on the task: its state, the switch, and what it waits on him for. A job's says what the
  // job waits on.
  const taskWork = useTaskWork(taskId, !taskId.startsWith('card:'));
  const waitsOnYou = taskWork.pending.length;
  const waiting: ThreadWait | null = jobMode ? taskWork.view?.record?.waiting ?? thread?.waiting ?? null : null;

  // While OpenClaw is still on it, check back; when it lands, the work it started arrives with it.
  const filling = brief?.agent?.status === 'queued' || brief?.agent?.status === 'running';
  const hookBody = brief?.hook?.work ? JSON.stringify(brief.hook.work.blocks) : null;
  React.useEffect(() => {
    if (!filling) return;
    const timer = window.setInterval(loadBrief, 8000);
    return () => window.clearInterval(timer);
  }, [filling, loadBrief]);
  const seenBody = React.useRef<string | null | undefined>(undefined);
  React.useEffect(() => {
    if (brief === undefined) return;
    const first = seenBody.current === undefined;
    const changed = seenBody.current !== hookBody;
    seenBody.current = hookBody;
    if (first || !changed || hookBody === null) return;   // the open call above brought the work as it stood
    fetch(`/api/tasks/hook-work?id=${encodeURIComponent(taskId)}`)
      .then((r) => r.json())
      .then((json) => { if (json?.success) setWork(json.data as ResolvedWork | null); })
      .catch(() => {});
  }, [brief, hookBody, taskId]);

  // OpenClaw writes the workspace from a chat (its Work tab, its added pages): the page checks every few seconds
  // and shows what changed. His own unsaved typing is never replaced: while a save is due the check waits, and
  // the save itself lays his changed blocks over what OpenClaw wrote.
  const workSync = React.useRef<WorkSync>({ rev: 0, busy: false });
  React.useEffect(() => { if (work) workSync.current.rev = work.rev; }, [work]);
  // The work as it was when he opened the task. A later version (OpenClaw wrote it, or he took a version back)
  // is shown in place: it does not rise in again, and it does not take the caret from where he is typing.
  const workOpened = React.useRef<{ taskId: string; rev: number } | null>(null);
  if (work && workOpened.current?.taskId !== taskId) workOpened.current = { taskId, rev: work.rev };
  const workAgain = !!work && workOpened.current?.taskId === taskId && workOpened.current.rev !== work.rev;
  const tabsTouched = React.useRef(0);
  const pastedNow = React.useRef<string[]>([]);
  const workLoaded = work !== undefined;
  React.useEffect(() => {
    if (!workLoaded) return;
    let cancelled = false;
    const check = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const peek = (await (await fetch(`/api/tasks/workspace?id=${encodeURIComponent(taskId)}&peek=1`)).json())?.data as { rev?: unknown; tabs?: unknown } | undefined;
        if (cancelled || !peek) return;
        if (typeof peek.tabs === 'string' && Date.now() - tabsTouched.current > 5000) {
          const stored = readPastedPages(peek.tabs.split('\n'));
          if (stored.join('\n') !== pastedNow.current.join('\n')) setPasted(stored);
        }
        if (typeof peek.rev !== 'number' || peek.rev === workSync.current.rev || workSync.current.busy) return;
        const json = await (await fetch(`/api/tasks/hook-work?id=${encodeURIComponent(taskId)}`)).json();
        if (cancelled || !json?.success || workSync.current.busy) return;
        setWork(json.data as ResolvedWork | null);
      } catch { /* the next check tries again */ }
    };
    const timer = window.setInterval(() => void check(), 4000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [taskId, workLoaded]);

  const form = data.forms[taskId];
  const item = [...data.horizon.items, ...data.horizon.holds, ...data.horizon.further, ...data.horizon.stale, ...data.horizon.waiting ?? []].find((i) => i.id === taskId);
  // On the far side (no deadline): why it sits where it does, and whether OpenClaw added it and waits for his approval.
  const farTask = data.far?.tasks.find((t) => t.id === taskId);
  const theirs = farTask?.theirs === true && !approved;
  const listType = brief?.listType ?? form?.listType ?? item?.listType ?? farTask?.listType ?? 'have-to-do';
  const title = brief?.title ?? item?.title ?? form?.name ?? farTask?.title ?? named ?? '';
  const short = (brief?.short ?? item?.short ?? form?.name ?? farTask?.short ?? 'the task').replace(/[.…]+$/, '');
  const undated = brief ? brief.when.zone === 'undated' : !item;
  const when = brief?.when;
  // A daily has no date: its chip says what it is, and whether today's is done.
  const due = daily ? (daily.done ? 'Daily · done today' : 'Daily') : undated ? '' : when ? [when.day, when.waiting ? 'waiting' : when.left].filter(Boolean).join(' · ') : item ? [item.day, item.left].filter(Boolean).join(' · ') : '';
  const zone = when?.zone ?? item?.zone;
  const next = form?.next || brief?.next?.label || '';
  const parts = React.useMemo(() => form?.parts ?? [], [form]);
  const icon: IconName | undefined = jobMode ? 'jobs' : form?.icon;
  React.useEffect(() => {
    const host = eyebrow.current;
    if (!host || !icon) return;
    const svg = iconOf(icon);
    host.prepend(svg);
    return () => svg.remove();
  }, [icon, briefShown, phone]);

  // ---- The surfaces: the work, and one page per real link. Which is showing, and which pages he has opened.
  const [pasted, setPasted] = React.useState<string[]>([]);
  pastedNow.current = pasted;
  // The pages he pasted here before are tabs again.
  React.useEffect(() => {
    let cancelled = false;
    fetch(`/api/tasks/workspace-tabs?id=${encodeURIComponent(taskId)}`)
      .then((r) => r.json())
      .then((json) => {
        const kept = readPastedPages(json?.data?.pasted);
        if (!cancelled && kept.length > 0) setPasted((was) => readPastedPages([...kept, ...was]));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [taskId]);
  const n = brief?.next;
  // Tabs he closed, kept in this browser so they stay closed the next time: a link the task itself brings by its
  // page (pageKey), any other tab (the work, a file, a step, a tab of the page's own) by its key. A page he pasted
  // is forgotten when closed instead (it stays in the + menu's Closed list, in the tabs' layout).
  const closedKey = closedTabsKey(taskId);
  const [closed, setClosed] = React.useState<string[]>(() => {
    let kept: string[] = [];
    try { kept = readClosedTabs(JSON.parse(window.localStorage.getItem(closedKey) ?? '[]')); } catch { /* none closed */ }
    // Opened on a step of a job, or on a step of the work: that tab is open, though he had closed it.
    const asked = jobMode && step ? sheetTabKey(stepSheetId(step)) : startStep ? 'work' : null;
    return asked ? kept.filter((key) => key !== asked) : kept;
  });
  const keepClosed = React.useCallback((change: (was: string[]) => string[]) => {
    setClosed((was) => {
      const next = change(was);
      if (next === was) return was;
      try {
        if (next.length > 0) window.localStorage.setItem(closedKey, JSON.stringify(next.slice(-60)));
        else window.localStorage.removeItem(closedKey);
      } catch { /* it still closes for now */ }
      return next;
    });
  }, [closedKey]);
  // The work's real files have a tab each; the blocks he works in are the Work tab.
  const rest = React.useMemo(() => (work?.blocks ?? []).filter((block) => block.kind !== 'file'), [work]);
  // Every surface the task has, the links he closed too (the + menu offers them again); `surfaces` leaves those out.
  const allSurfaces = React.useMemo<Surface[]>(() => deriveSurfaces({
    links: brief?.links ?? [],
    next: n ? { label: n.label, ...(n.href ? { href: n.href } : {}) } : null,
    work: work ? { title: work.title, href: work.href, blocks: rest.length } : null,
    pasted,
    files: (work?.blocks ?? []).flatMap((block) => (block.kind === 'file' ? [{ id: block.id, path: block.path, ...(block.label ? { label: block.label } : {}) }] : [])),
  }), [brief?.links, n, work, rest, pasted]);
  const surfaces = React.useMemo<Surface[]>(() => allSurfaces.filter((surface) => surface.kind !== 'web' || surface.pasted === true || !closed.includes(pageKey(surface.url))), [allSurfaces, closed]);
  const hasWork = rest.length > 0;
  // The page of each file he is on.
  const [filePage, setFilePage] = React.useState<Record<string, number>>({});
  // How big each tab is drawn: his zoom for that tab alone, kept in this browser with the task.
  const zoomKey = `sr-tab-zoom:${taskId}`;
  const [zooms, setZooms] = React.useState<Record<string, number>>(() => (typeof window === 'undefined' ? {} : readZooms(zoomKey)));
  const changeZoom = React.useCallback((id: string, to: (from: number) => number) => {
    setZooms((was) => {
      const next = { ...was };
      const value = zoomWithin(to(was[id] ?? 1));
      if (Math.abs(value - 1) < 0.005) delete next[id];
      else next[id] = value;
      try {
        if (Object.keys(next).length > 0) window.localStorage.setItem(zoomKey, JSON.stringify(next));
        else window.localStorage.removeItem(zoomKey);
      } catch { /* it still holds for this visit */ }
      return next;
    });
  }, [zoomKey]);
  // How he arranged the tabs (lib/workspace-tabs-layout.ts): their order, the tabs on the right of a split and the
  // tab each side shows. A side shows where the task would open by itself until he presses a tab there. A job
  // opened from one of its steps shows that step.
  const tabsKey = tabsLayoutKey(taskId);
  const [tabsLayout, setTabsLayout] = React.useState<TabsLayout>(() => {
    let kept = readTabsLayout(null);
    try { kept = readTabsLayout(JSON.parse(window.localStorage.getItem(tabsKey) ?? 'null')); } catch { /* as the task opens by itself */ }
    return jobMode && step ? showTab(kept, sheetTabKey(stepSheetId(step))) : kept;
  });
  const storeTabs = React.useCallback((layout: TabsLayout) => {
    try { window.localStorage.setItem(tabsKey, JSON.stringify(tabsLayoutToStore(layout))); } catch { /* it still holds for this visit */ }
  }, [tabsKey]);
  const changeTabs = React.useCallback((change: (was: TabsLayout) => TabsLayout) => {
    setTabsLayout((was) => {
      const next = change(was);
      if (next !== was) storeTabs(next);
      return next;
    });
  }, [storeTabs]);
  // How wide each side's surface is: a narrow one lays its work out in one column.
  const [surfaceWidths, setSurfaceWidths] = React.useState<Record<TabGroup, number>>({ left: 0, right: 0 });
  const surfaceRefs = React.useMemo(() => {
    const watchers: Partial<Record<TabGroup, ResizeObserver>> = {};
    const attach = (side: TabGroup) => (el: HTMLDivElement | null) => {
      watchers[side]?.disconnect();
      delete watchers[side];
      const width = el?.clientWidth ?? 0;
      setSurfaceWidths((was) => (was[side] === width ? was : { ...was, [side]: width }));
      if (!el || typeof ResizeObserver === 'undefined') return;
      const watch = new ResizeObserver(() => setSurfaceWidths((was) => (was[side] === el.clientWidth ? was : { ...was, [side]: el.clientWidth })));
      watch.observe(el);
      watchers[side] = watch;
    };
    return { left: attach('left'), right: attach('right') };
  }, []);
  const drawnWidths = Object.values(surfaceWidths).filter((width) => width > 0);
  const surfaceWidth = drawnWidths.length > 0 ? Math.min(...drawnWidths) : 0;
  // Another step of the same job opened while its workspace is open (a related step in the brief): its tab shows.
  const openedStep = React.useRef(step);
  React.useEffect(() => {
    if (!jobMode || !step || openedStep.current === step) return;
    openedStep.current = step;
    choose(sheetTabKey(stepSheetId(step)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- choose is stable
  }, [jobMode, step]);
  // A job's tabs of its own: the Overview first, then (after its Work tab) one per step, each badged "task", green when done.
  const [stepBusy, setStepBusy] = React.useState<string | null>(null);
  // The job's last move, made by OpenClaw or an employer's email: a line on the Overview and on the step it made,
  // with its Undo (the step before opens again and this one goes).
  const [undoingMove, setUndoingMove] = React.useState(false);
  const move = shownMove(thread);
  const moved: MoveLine | null = move && jobMode ? { move, busy: undoingMove, onUndo: () => void undoMove() } : null;
  const jobSheets: PaneSheet[] | undefined = !jobMode ? undefined : [
    { id: 'overview', label: 'Overview', tag: 'job', node: <ThreadOverview thread={job.thread} waiting={waiting} onAsk={() => askAbout()} onStep={(id) => choose(sheetTabKey(stepSheetId(id)))} moved={moved} /> },
    ...(thread?.steps ?? []).map((one): PaneSheet => {
      const label = stepLabel(one, thread?.rounds ?? []);
      return {
        id: stepSheetId(one.taskId), label, tag: 'task', ok: !one.open, late: true, title: one.text,
        about: { kind: 'work', label, step: one.taskId },
        node: <StepSheet key={`${one.taskId}|${one.open}`} step={one} narrow={surfaceWidth < 820} focusJump={cols > 1} busy={stepBusy === one.taskId} land={one.taskId === step ? startStep : undefined}
          moved={moved && move?.nextTaskId === one.taskId ? moved : null}
          onDone={() => void stepDone(one, label)} onLetGo={() => onLetGo({ id: one.taskId, listType: one.listType ?? 'have-to-do', short: label, title: one.text, stay: true })} />,
      };
    }),
  ];
  const allSheets: PaneSheet[] | undefined = jobSheets ?? sheets;
  const settled = brief !== undefined && work !== undefined;
  // Every tab there is, in the order they come by themselves: the page's own first tabs, the work's (its files and
  // the Work tab, which waits beside the page's own tabs until there is work in it), the page's later tabs (a job's
  // steps), then the web pages. A tab of the page's own is keyed "sheet:<id>", a surface by its own id.
  const tabEntries: TabEntry[] = [
    ...(allSheets ?? []).filter((one) => !one.late).map((one) => ({ key: sheetTabKey(one.id), sheet: one })),
    ...allSurfaces.filter((surface) => surface.kind !== 'web' && !(allSheets?.length && surface.kind === 'work' && !hasWork)).map((surface) => ({ key: surface.id, surface })),
    ...(allSheets ?? []).filter((one) => one.late).map((one) => ({ key: sheetTabKey(one.id), sheet: one })),
    ...allSurfaces.filter((surface) => surface.kind === 'web').map((surface) => ({ key: surface.id, surface })),
  ];
  const entryOf = new Map(tabEntries.map((entry) => [entry.key, entry]));
  const isClosed = (entry: TabEntry) => (entry.surface?.kind === 'web' ? !entry.surface.pasted && closed.includes(pageKey(entry.surface.url)) : closed.includes(entry.key));
  // In his order, open or closed (a closed tab keeps its place), and the open ones.
  const allOrder = placeTabs(tabEntries.map((entry) => entry.key), tabsLayout.order);
  const openTabs = allOrder.filter((key) => { const entry = entryOf.get(key); return !!entry && !isClosed(entry); });
  // Where the task opens by itself: a job on the step it was opened from (else its Overview), a page with tabs of its
  // own on the first, else its first file, the work, or its first page.
  const opening = jobMode ? sheetTabKey(step ? stepSheetId(step) : 'overview') : allSheets?.[0] ? sheetTabKey(allSheets[0].id) : settled ? defaultSurfaceId(surfaces, hasWork) : 'work';
  const fallback = (keys: string[], side: TabGroup) => (side === 'left' && keys.includes(opening) ? opening : jobMode && side === 'left' && keys.includes(sheetTabKey('overview')) ? sheetTabKey('overview') : keys[0] ?? null);
  // Two sides are drawn when each is at least GROUP_MIN wide; with less room their tabs share one strip until there is.
  const [groupsWidth, setGroupsWidth] = React.useState(0);
  const groupsBox = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const el = groupsBox.current;
    if (!el) return;
    setGroupsWidth(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => setGroupsWidth(el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const roomForSplit = !phone && groupsWidth >= GROUP_MIN * 2 + 12;
  const view: TabsView = viewTabs(tabsLayout, openTabs, roomForSplit, fallback);
  // The side he is in: what a chat sent now is about, and what OpenClaw's activity line speaks of.
  const front = (view.split ? view.groups.find((one) => one.group === view.active) : undefined) ?? view.groups[0]!;
  const sheetOf = (key: string | null) => (key ? entryOf.get(key)?.sheet ?? null : null);
  const surfaceOf = (key: string | null) => (key ? surfaces.find((surface) => surface.id === key) : undefined);
  const sheet = sheetOf(front.shown);
  const selected = sheet ? undefined : surfaceOf(front.shown);
  // Two web pages side by side: OpenClaw's browser paints one page at a time, so the side he is not in waits.
  const bothWeb = view.split && view.groups.every((one) => one.shown?.startsWith('web:') === true);
  const tabsNow = React.useRef({ open: openTabs, all: allOrder, view, entryOf });
  tabsNow.current = { open: openTabs, all: allOrder, view, entryOf };
  // Ctrl or ⌘ with the wheel (a pinch on a trackpad) over a tab, or with + - 0 while the pointer is over it or the
  // caret is in it, zooms that tab and not the whole page; with two sides, the tab of the side it is over.
  const zoomTargets = React.useRef<Partial<Record<TabGroup, string>>>({});
  zoomTargets.current = Object.fromEntries(view.groups.flatMap((one) => (one.shown && !sheetOf(one.shown) && surfaceOf(one.shown) ? [[one.group, one.shown]] : [])));
  const overSurface = React.useRef<TabGroup | null>(null);
  React.useEffect(() => {
    const el = groupsBox.current;
    if (!el) return;
    const sideOf = (node: unknown) => (node instanceof Element ? node.closest<HTMLElement>('.srw-surface[data-group]')?.dataset.group as TabGroup | undefined : undefined);
    const onWheel = (event: WheelEvent) => {
      const at = sideOf(event.target);
      const id = at ? zoomTargets.current[at] : undefined;
      if (!(event.ctrlKey || event.metaKey) || !id) return;
      event.preventDefault();
      event.stopPropagation();
      const by = Math.exp(Math.max(-0.1, Math.min(0.1, -event.deltaY * 0.01)));
      changeZoom(id, (from) => from * by);
    };
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const at = overSurface.current ?? sideOf(document.activeElement);
      const id = at ? zoomTargets.current[at] : undefined;
      if (!at || !id) return;
      // A chart you can move around in (experiments/chart-engine.ts) takes these keys itself while it is pointed at or focused.
      if (el.querySelector('.xc-plot:hover, .xc-plot:focus')) return;
      const direction = event.key === '=' || event.key === '+' ? 1 : event.key === '-' || event.key === '_' ? -1 : event.key === '0' ? 0 : null;
      if (direction === null) return;
      event.preventDefault();
      event.stopPropagation();
      changeZoom(id, (from) => (direction === 0 ? 1 : zoomStep(from, direction)));
    };
    const over = (event: PointerEvent) => { overSurface.current = sideOf(event.target) ?? null; };
    const leave = () => { overSurface.current = null; };
    el.addEventListener('wheel', onWheel, { passive: false, capture: true });
    el.addEventListener('pointerover', over);
    el.addEventListener('pointerleave', leave);
    window.addEventListener('keydown', onKey, true);
    return () => {
      el.removeEventListener('wheel', onWheel, { capture: true });
      el.removeEventListener('pointerover', over);
      el.removeEventListener('pointerleave', leave);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [changeZoom]);
  // A page is opened in OpenClaw's browser only once he chooses it; where the task opens by itself does not count.
  const [armed, setArmed] = React.useState<Record<string, true>>({});
  const [opened, setOpened] = React.useState<Record<string, OpenedTab>>({});
  const [pages, setPages] = React.useState<Record<string, { url: string; title: string }>>({});
  /**
   * Shows a tab: one he pressed, or one something points at (a chat's link, a step, a file OpenClaw just added). A
   * tab he had closed opens again. It shows on the side that holds it; one that was not open joins the side he is in.
   */
  const choose = React.useCallback((id: string) => {
    const now = tabsNow.current;
    const web = now.entryOf.get(id)?.surface;
    const closedAs = web?.kind === 'web' && !web.pasted ? pageKey(web.url) : id;
    keepClosed((was) => (was.includes(closedAs) ? was.filter((k) => k !== closedAs) : was));
    changeTabs((was) => revealTab(was, id, now.open.includes(id), now.view.wanted));
    if (id.startsWith('web:')) setArmed((was) => (was[id] ? was : { ...was, [id]: true }));
  }, [keepClosed, changeTabs]);
  /** Shows a page as a tab, adding one when the task has no tab for it. Null when it is not a web address. */
  const showPage = React.useCallback((href: string): string | null => {
    const url = safeWebUrl(href);
    if (url === null) return null;
    const key = pageKey(url);
    const live = Object.entries(pages).find(([, page]) => pageKey(page.url) === key)?.[0];
    // A link of the task's that he had closed is a tab again (choose opens it).
    const id = allSurfaces.find((surface) => surface.kind === 'web' && pageKey(surface.url) === key)?.id ?? live ?? surfaceId(url);
    if (!allSurfaces.some((surface) => surface.id === id)) {
      setPasted((was) => [...was, url]);
      tabsTouched.current = Date.now();
      void post('/api/tasks/workspace-tabs', { taskId, action: 'add', url }).catch(() => {});
    }
    changeTabs((was) => (was.gone.some((page) => pageKey(page.url) === key) ? { ...was, gone: was.gone.filter((page) => pageKey(page.url) !== key) } : was));
    choose(id);
    return id;
  }, [allSurfaces, pages, choose, taskId, changeTabs]);
  // ---- The chats. What he is on goes with every message.
  const about = React.useMemo<ChatSurfaceRef | null>(() => {
    // A tab of the page's own says what it is about, if anything (a step of a job: that step's work).
    if (sheet) return sheet.about ?? null;
    if (!selected) return null;
    if (selected.kind === 'work') return hasWork ? { kind: 'work', label: selected.label } : null;
    if (selected.kind === 'file') return { kind: 'file', label: selected.label, block: selected.block, ...(fileKind(selected.path) === 'pdf' ? { page: filePage[selected.id] ?? 1 } : {}) };
    const page = pages[selected.id];
    return { kind: 'web', label: page?.title || selected.label, url: page?.url || selected.url };
  }, [selected, sheet, pages, hasWork, filePage]);
  // A question from a button in the page's own tabs (the job's next step): the chats open, the composer takes it.
  const askAbout = () => {
    showChats(true);
    window.setTimeout(() => root.current?.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message OpenClaw about this task"]')?.focus(), 60);
  };
  const chats = useTaskChats(taskId, phone ? tab === 'chat' : chatsOpen);
  // A button in one of the page's own tabs asks OpenClaw something: a new chat opens with the question written, for him to send.
  React.useEffect(() => {
    if (!asker) return;
    asker.current = (text) => { showChats(true); chats.startNew(); chats.setDraft(text); };
    return () => { asker.current = null; };
  });
  // A button in one of the page's own tabs opens a web page here, as a tab of the workspace.
  React.useEffect(() => {
    if (!pager) return;
    pager.current = (url) => { if (showPage(url) !== null && phone) setTab('work'); };
    return () => { pager.current = null; };
  });
  // The task's Codex and Claude Code sessions, in the same list (an action card's workspace has none).
  const code = useCodeSessions(taskId, phone ? tab === 'chat' : chatsOpen, !taskId.startsWith('card:'));
  // Opened from the bubble under the task: that chat (or coding session) is the one showing.
  // Only when the chat asked for changes: chats.open is a new function on every draw.
  const openers = React.useRef({ chat: chats.open, session: code.open, closeSession: code.close });
  openers.current = { chat: chats.open, session: code.open, closeSession: code.close };
  // A page OpenClaw made asks for something (journal.ask): the OpenClaw chat opens with the words in its message box,
  // after anything he had typed there, for him to read and send. Nothing is sent.
  const askFromPage = (text: string) => {
    openers.current.closeSession();
    showChats(true);
    chats.setDraft(chats.draft.trim() ? `${chats.draft.trimEnd()}\n\n${text}` : text);
    window.setTimeout(() => root.current?.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message OpenClaw about this task"]')?.focus(), 60);
  };
  // A button of the workspace that sends OpenClaw its request itself: a new chat, already asked, which opens.
  const sendToOpenClaw = async (text: string): Promise<string | null> => {
    const json = await post('/api/tasks/brief-chat', { action: 'send', taskId, fresh: true, text }).catch(() => null);
    if (!json?.success) return json?.error || 'That did not go through. Try again.';
    openers.current.closeSession();
    showChats(true);
    openers.current.chat(json.data.id);
    return null;
  };
  // Once OpenClaw settled which posting it is, the task (its title, its job) may have changed with it.
  const guessed = React.useRef(false);
  React.useEffect(() => {
    if (brief === undefined) return;
    const now = !!brief?.postingGuess;
    if (guessed.current && !now) { onChanged(); if (jobMode) void job.reload(); }
    guessed.current = now;
    // Only when the brief changed: the callbacks are new on every draw.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brief]);
  React.useEffect(() => {
    if (!startThread) return;
    const linkId = codeLinkOf(startThread);
    if (linkId) openers.current.session(linkId);
    else {
      // An open coding session would stay in front of the OpenClaw chat: it is closed first.
      openers.current.closeSession();
      openers.current.chat(startThread);
    }
  }, [startThread]);
  // What OpenClaw is doing about each surface, as far as the chats say: a chat whose last request was sent from
  // it has a turn out, or an answer he has not looked at. Nothing more is known, and nothing more is said.
  const activity = React.useMemo(() => {
    const found: Record<string, SurfaceActivity> = {};
    for (const surface of surfaces) {
      const refs: ChatSurfaceRef[] = surface.kind === 'work' ? [{ kind: 'work', label: '' }]
        : surface.kind === 'file' ? [{ kind: 'file', label: '', block: surface.block }]
        : [surface.url, pages[surface.id]?.url].filter((url): url is string => !!url).map((url) => ({ kind: 'web', label: '', url }));
      const doing = surfaceActivity(chats.threads, refs);
      if (doing) found[surface.id] = doing;
    }
    return found;
  }, [surfaces, pages, chats.threads]);

  // When the workspace closes, the application worker gets OpenClaw's browser back straight away, and the tabs
  // this workspace made there are closed. A tab that was already open before is left as it was, and so is a page
  // OpenClaw is still working on for him.
  const leave = React.useRef<() => void>(() => {});
  leave.current = () => {
    const tabs = Object.entries(opened);
    if (tabs.length === 0) return;
    const close = tabs.filter(([id, tab]) => tab.created && activity[id]?.state !== 'working').map(([, tab]) => tab.targetId);
    void fetch('/api/openclaw/browser', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
      body: JSON.stringify({ action: 'end', ...(close.length > 0 ? { close } : {}) }),
    }).catch(() => {});
  };
  React.useEffect(() => {
    const onHide = () => leave.current();
    window.addEventListener('pagehide', onHide);
    return () => { window.removeEventListener('pagehide', onHide); leave.current(); };
  }, []);
  /**
   * Takes a page off the tabs, and closes its tab in OpenClaw's browser when this workspace made it. A page he pasted
   * is forgotten (the + menu still lists it under Closed); one of the task's own links stays closed until he
   * presses that link in the brief again, or opens it from the + menu.
   */
  const closeTab = (surface: WebSurface) => {
    if (surface.pasted) {
      setPasted((was) => withoutPastedPage(was, surface.url));
      tabsTouched.current = Date.now();
      void post('/api/tasks/workspace-tabs', { taskId, action: 'remove', url: surface.url }).catch(() => {});
      const label = pages[surface.id]?.title || surface.label;
      changeTabs((was) => ({ ...was, gone: withGone(was.gone, { url: surface.url, label }) }));
    } else {
      const key = pageKey(surface.url);
      keepClosed((was) => (was.includes(key) ? was : [...was, key]));
    }
    const tab = opened[surface.id];
    if (tab?.created) void post('/api/openclaw/browser', { action: 'close', targetIds: [tab.targetId] }).catch(() => {});
    const without = <T,>(was: Record<string, T>) => Object.fromEntries(Object.entries(was).filter(([id]) => id !== surface.id));
    setOpened(without);
    setArmed(without);
    setPages(without);
  };
  /**
   * Closes tabs (one, the others on its side, those to its right). A side that showed one of them shows its nearest
   * open neighbour; a side left with none folds into the other.
   */
  const closeTabs = (keys: string[]) => {
    const now = tabsNow.current;
    const shutting = keys.filter((key) => now.open.includes(key));
    if (shutting.length === 0) return;
    const remaining = now.open.filter((key) => !shutting.includes(key));
    changeTabs((was) => {
      let next = was;
      for (const one of now.view.groups) {
        if (one.shown === null || !shutting.includes(one.shown)) continue;
        const to = nextAfterClose(one.keys, one.shown, shutting);
        if (to !== null) next = now.view.split ? { ...next, shown: { ...next.shown, [one.group]: to } } : showTab(next, to);
      }
      return settleTabs(next, remaining);
    });
    const plain: string[] = [];
    for (const key of shutting) {
      const surface = now.entryOf.get(key)?.surface;
      if (surface?.kind === 'web') closeTab(surface);
      else plain.push(key);
    }
    if (plain.length > 0) keepClosed((was) => [...was.filter((key) => !plain.includes(key)), ...plain]);
  };
  // A tab to the other side, or to a side of its own when there is one side ("Open to the side").
  const toOtherSide = (key: string) => {
    const now = tabsNow.current;
    changeTabs((was) => (now.view.split
      ? settleTabs(moveTab(was, now.all, now.open, key, otherGroup(groupOf(was, key)), null), now.open)
      : settleTabs(splitTab(was, now.all, now.open, key, 'right', now.view.groups[0]?.shown ?? null), now.open)));
  };
  // A dragged tab let go: in front of another tab (on its strip), at the end of the other side, or at an edge of the
  // one surface, where it opens beside the rest.
  const dropTab = (key: string, target: DropTarget) => {
    const now = tabsNow.current;
    changeTabs((was) => {
      if (target.kind === 'edge') return settleTabs(splitTab(was, now.all, now.open, key, target.group, now.view.groups[0]?.shown ?? null), now.open);
      const to = target.kind === 'into' || now.view.split ? target.group : groupOf(was, key);
      return settleTabs(moveTab(was, now.all, now.open, key, to, target.kind === 'strip' ? target.before : null), now.open);
    });
    if (key.startsWith('web:')) setArmed((was) => (was[key] ? was : { ...was, [key]: true }));
  };
  const tabDrag = useTabDrag({ root, edges: roomForSplit && !view.split && openTabs.length > 1, groupOf: (key) => groupOf(tabsLayout, key), onDrop: dropTab });
  // The line between the two sides, dragged; double-clicked, they share the room equally.
  const dragSplit = (event: React.PointerEvent<HTMLDivElement>) => {
    const box = groupsBox.current?.getBoundingClientRect();
    if (event.button !== 0 || !box) return;
    event.preventDefault();
    const grip = event.currentTarget;
    let ratio = tabsLayout.ratio;
    const move = (e: PointerEvent) => {
      ratio = ratioWithin((e.clientX - box.left) / box.width, box.width - 12);
      setTabsLayout((was) => withRatio(was, ratio));
    };
    const end = () => {
      grip.classList.remove('on');
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', end);
      grip.removeEventListener('pointercancel', end);
      changeTabs((was) => withRatio(was, ratio));
    };
    grip.classList.add('on');
    try { grip.setPointerCapture(event.pointerId); } catch { /* the drag still follows while the pointer is over the line */ }
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
  };
  // A link in the brief shows its page here; with a modifier key it opens the ordinary way.
  const linkClick = (href: string) => (event: React.MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0 || isInternal(href)) return;
    if (showPage(href) === null) return;
    event.preventDefault();
    if (phone) setTab('work');
  };

  const showSurface = React.useCallback((ref: ChatSurfaceRef) => {
    if (ref.kind === 'work' && ref.step) choose(sheetTabKey(stepSheetId(ref.step)));
    else if (ref.kind === 'work') choose('work');
    else if (ref.kind === 'file') {
      if (!ref.block) return;
      const id = fileSurfaceId(ref.block);
      choose(id);
      if (ref.page) setFilePage((was) => ({ ...was, [id]: ref.page as number }));
    } else if (ref.url) showPage(ref.url);
    if (phone) setTab('work');
  }, [choose, showPage, phone]);
  // The field for a web address, on the strip of the side whose + was pressed; the page opens on that side.
  const [adding, setAdding] = React.useState<TabGroup | null>(null);
  const [addText, setAddText] = React.useState('');
  const [addBad, setAddBad] = React.useState(false);
  const inSide = (side: TabGroup | null) => { if (side && tabsNow.current.view.split) changeTabs((was) => (was.active === side ? was : { ...was, active: side })); };
  const addPage = (event: React.FormEvent) => {
    event.preventDefault();
    if (safeWebUrl(addText) === null) { setAddBad(true); return; }
    inSide(adding);
    showPage(addText);
    setAdding(null);
    setAddText('');
    setAddBad(false);
  };
  // A tab's menu (right-click, the menu key) or the + menu, and where it opens.
  const [menu, setMenu] = React.useState<{ kind: 'tab'; key: string; at: { x: number; y: number } } | { kind: 'add'; side: TabGroup; at: { x: number; y: number } } | null>(null);
  const tabMenu = (key: string): MenuEntry[] => {
    const strip = view.groups.find((one) => one.keys.includes(key)) ?? view.groups[0]!;
    const at = strip.keys.indexOf(key);
    return [
      { label: 'Close', hint: 'Delete, or a middle-click on the tab', onPick: () => closeTabs([key]) },
      { label: 'Close others', disabled: strip.keys.length < 2, onPick: () => closeTabs(strip.keys.filter((k) => k !== key)) },
      { label: 'Close to the right', disabled: at === strip.keys.length - 1, onPick: () => closeTabs(strip.keys.slice(at + 1)) },
      ...(roomForSplit ? [
        { rule: true as const },
        view.split
          ? { label: 'Move to the other side', onPick: () => toOtherSide(key) }
          : { label: 'Open to the side', disabled: openTabs.length < 2, hint: 'Shows it beside the others, on a side of its own (or drag it to the edge)', onPick: () => toOtherSide(key) },
      ] : []),
    ];
  };
  const addMenu = (side: TabGroup): MenuEntry[] => [
    { label: 'Open a web page…', onPick: () => setAdding(side) },
    { heading: 'Closed' },
    ...closedList.map((one) => ({ label: one.label, tag: one.tag, onPick: () => { inSide(side); one.reopen(); } })),
  ];

  // The one Done: the brief's foot, the verdict's button and a yes to OpenClaw's "Looks done" all come here.
  const done = async (): Promise<boolean> => {
    if (jobMode) return false;   // a job is never done here: its stage ends it, in Jobs
    setBusy(true);
    setError(null);
    const body = { taskId, listType, date: getCurrentDateISO() };
    // A daily that is already done today is taken back, and its workspace stays open.
    if (daily?.done) {
      const json = await post('/api/tasks/today/complete', { ...body, completed: false }).catch(() => null);
      setBusy(false);
      if (!json?.success) { setError(json?.error || 'That did not save. Try again.'); return false; }
      onChanged();
      return true;
    }
    const json = await post('/api/tasks/today/complete', { ...body, completed: true }).catch(() => null);
    setBusy(false);
    if (!json?.success) { setError(json?.error || 'That did not save. Try again.'); return false; }
    onClose();
    onUndo(daily ? `Done for today: ${short}.` : `Done: ${short}.`, () => post('/api/tasks/today/complete', { ...body, completed: false }));
    onChanged();
    return true;
  };
  // A step's own Done, in its tab of the job's workspace: the step is done, the workspace stays open on the job.
  const stepDone = async (one: ThreadStep, label: string) => {
    setStepBusy(one.taskId);
    setError(null);
    const body = { taskId: one.taskId, listType: one.listType ?? 'have-to-do', date: getCurrentDateISO() };
    const json = await post('/api/tasks/today/complete', { ...body, completed: true }).catch(() => null);
    setStepBusy(null);
    if (!json?.success) { setError(json?.error || 'That did not save. Try again.'); return; }
    onUndo(`Done: ${label}.`, () => post('/api/tasks/today/complete', { ...body, completed: false }));
    onChanged();
    void job.reload();
  };
  // His yes to "it happened" marked a step done at the time it ended (the Journal did it), and made the next step
  // when OpenClaw named one: the undo takes back what the yes did, through its own route. A refusal is said here.
  const stepUndo = (undo: StepUndo) => {
    const one = thread?.steps.find((each) => each.taskId === undo.doneTaskId);
    const said = one && thread ? undo.said.replace(/^Done: the step\./, `Done: ${stepLabel(one, thread.rounds)}.`) : undo.said;
    onUndo(said, async () => {
      const json = await post(undo.url, undo.body).catch(() => null);
      if (!json?.success) setError(json?.error || 'Undo did not go through. Try again.');
      else if (keptWords(json)) setError(`Undone${keptWords(json)}`);
      void job.reload();
    });
    onChanged();
    void job.reload();
  };
  // The Undo on the job's last move (OpenClaw's or an email's): 404 when there is none, 409 once its next step is done.
  const undoMove = async () => {
    const listingId = taskId.slice('job-'.length);
    setUndoingMove(true);
    setError(null);
    const json = await post('/api/jobs/thread/advance/undo', { listingId }).catch(() => null);
    setUndoingMove(false);
    if (!json?.success) setError(json?.error || 'Undo did not go through. Try again.');
    else {
      if (keptWords(json)) setError(`Undone${keptWords(json)}`);
      onChanged();
    }
    void job.reload();
  };
  // A related task in the brief that is a step of this job shows as its tab here.
  const gotoTask = (id: string) => {
    if (jobMode && thread?.steps.some((one) => one.taskId === id)) { choose(sheetTabKey(stepSheetId(id))); if (phone) setTab('work'); return; }
    onGoto(id);
  };
  // A task OpenClaw added on its own: approved, it is his like any other and stops being drawn as OpenClaw's.
  const approve = async () => {
    setBusy(true);
    setError(null);
    const json = await post('/api/tasks/far/approve', { taskId }).catch(() => null);
    setBusy(false);
    if (!json?.success) { setError(json?.error || 'That did not save. Try again.'); return; }
    setApproved(true);
    onChanged();
  };
  const setWhen = async (dueDate: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return;
    setError(null);
    const json = await post('/api/tasks/update', { taskId, listType, dueDate }).catch(() => null);
    if (!json?.success) { setError(json?.error || 'That did not save. Try again.'); return; }
    onChanged();
    loadBrief();
  };
  const refresh = async () => {
    await post('/api/tasks/brief-agent', { action: 'refresh', taskId }).catch(() => null);
    loadBrief();
  };
  const startOwn = async () => {
    // Starting it himself: the task's own steps to tick, when the Journal has them, and a page to write on.
    const steps = brief?.steps ?? [];
    const blocks: WorkBlock[] = [
      ...(steps.length > 0 ? [{ kind: 'checklist' as const, id: 'steps', label: 'Steps', body: steps.map((s) => `- [${s.done ? 'x' : ' '}] ${s.text}`).join('\n') }] : []),
      { kind: 'doc', id: 'notes', label: 'Your notes', body: '' },
    ];
    const json = await post('/api/tasks/hook-work', { taskId, action: 'save', blocks }).catch(() => null);
    if (json?.success) {
      setWork((json.data as ResolvedWork | null) ?? { title: short, href: null, blocks, edited: true, baseHash: null, newer: null, startedAt: null, rev: 1, by: 'you' });
      choose('work');
    }
  };
  const actionDone = (actionId: string) => {
    void post('/api/tasks/brief-agent', { action: 'action-done', taskId, actionId, fill: brief?.agent?.finishedAt ?? null }).then(() => { onChanged(); loadBrief(); });
  };
  // On a wide sheet the caret goes straight to the place to pick up from; on a phone that would raise the keyboard.
  const focusJump = cols > 1;

  const lead = rest.find(isActive) ?? rest[0];
  // The form's rows are its small picture of a list; opened, the list itself is there to tick.
  const listed = rest.some((block) => block.kind === 'checklist');
  const shown = React.useMemo(() => parts.filter((part) => !(listed && part.kind === 'rows')), [parts, listed]);
  // The project this task is a stop of (lib/task-project.ts). Its timeline stands in for the stages OpenClaw pictured.
  const project = !record && !jobMode ? brief?.project ?? null : null;
  const shownParts = React.useMemo(() => (project ? shown.filter((part) => part.kind !== 'steps') : shown), [shown, project]);
  const tally = rest.length === 1 && lead?.kind === 'checklist' ? tallyOf(lead.body) : null;
  // Above a file: the task's next step where it leads somewhere, and its checklist's tally, which opens the list.
  const checks = rest.find((block) => block.kind === 'checklist');
  const checked = checks?.kind === 'checklist' ? tallyOf(checks.body) : null;
  // A task whose list has one box left, or none, is a verdict, not a workspace: the statement, and one button.
  const verdict = !jobMode && tally !== null && tally.all - tally.ticked <= 1;
  const scene = verdict ? 'verdict' : lead ? SCENES[lead.kind] : 'empty';
  // A job's workspace is in the blue of the mockup he approved.
  const hue = jobMode ? HUES.mail : HUES[ICON_HUE[icon ?? ''] ?? 'warm'];
  const a = brief?.agent;
  const says = form?.ready ? form.say : null;
  const headline = jobMode ? thread?.role || title : says?.[0] || form?.name || title;
  // A job's bar: "Jobs · <company>", and the stage it is at, waiting since when and when OpenClaw looks again.
  const kind = jobMode ? `Jobs${thread ? ` · ${thread.company}` : ''}` : form?.kind;
  const stage = jobMode && thread ? stageChip(thread.stageLabel, waiting) : null;
  const stageNode = stage && (
    <span className={`srp-due${stage.waits ? ' srw-wait' : ''}`}>{stage.waits && <i className="srw-ring" aria-hidden="true" />}{stage.text}</span>
  );
  const jobActs = jobMode && thread && <a className="srw-out" href={thread.casebookHref} title="The job in the Interviews casebook: its stage is set there">Open in Jobs ↗</a>;
  const why = says ? says[1] : form?.what ?? '';
  const links = (brief?.links ?? []).filter((l) => l.href !== n?.href);
  const webCount = surfaces.filter((surface) => surface.kind === 'web').length;
  // On a tab of the page's own that is about something (a step of a job), what OpenClaw is doing about that.
  const doing = sheet?.about ? surfaceActivity(chats.threads, [sheet.about]) ?? undefined : selected ? activity[selected.id] : undefined;
  const chatKeys = React.useMemo(() => chats.threads.map((t) => t.sessionKey), [chats.threads]);
  // What OpenClaw is doing about the surface that is showing, as far as the chats say. It opens that chat.
  const live = doing && (
    <button type="button" className={`srw-live ${doing.state}`} onClick={() => { showChats(true); chats.open(doing.threadId); }}
      title={doing.state === 'working' ? 'A chat about this has a turn out to OpenClaw. Open that chat.' : 'OpenClaw answered in a chat about this. Open that chat.'}>
      <i aria-hidden="true" />
      <b role="status">{doing.state === 'working' ? 'OpenClaw is working on this' : 'OpenClaw answered'}</b>
      {doing.ask && <span>· {doing.ask}</span>}
      <em>Open the chat</em>
    </button>
  );
  // What a tab says: a tab of the page's own (its tag, green when done) or one of the work's surfaces, and whether a
  // chat about it has a turn out or an answer waiting.
  const stripTabOf = (entry: TabEntry): StripTab => {
    if (entry.sheet) {
      const one = entry.sheet;
      return { key: entry.key, label: one.label, tag: one.tag, ok: one.ok, title: one.title, state: one.about ? surfaceActivity(chats.threads, [one.about])?.state : undefined };
    }
    const surface = entry.surface!;
    return {
      key: entry.key,
      label: surface.kind === 'web' ? pages[surface.id]?.title || surface.label : surface.kind === 'file' || hasWork ? surface.label : 'Work',
      tag: surface.kind === 'web' ? 'web' : surface.kind === 'file' ? surface.tag : lead ? WORK_TAGS[lead.kind] : 'work',
      title: surface.kind === 'web' ? surface.url : surface.kind === 'file' ? `~/.openclaw/workspace/${surface.path}` : surface.label,
      state: activity[surface.id]?.state,
      web: surface.kind === 'web',
    };
  };
  // The tabs he closed, the last first, to open again from the + menu (or from an empty workspace).
  const closedList: { key: string; label: string; tag: string; reopen: () => void }[] = [
    ...[...closed].reverse().flatMap((key) => {
      const link = allSurfaces.find((surface): surface is WebSurface => surface.kind === 'web' && !surface.pasted && pageKey(surface.url) === key);
      if (link) return [{ key: link.id, label: link.label, tag: 'web', reopen: () => { showPage(link.url); } }];
      const entry = entryOf.get(key);
      if (!entry || entry.surface?.kind === 'web') return [];
      const shown = stripTabOf(entry);
      return [{ key, label: shown.label, tag: shown.tag ?? 'tab', reopen: () => choose(key) }];
    }),
    ...tabsLayout.gone.filter((page) => !pasted.some((url) => pageKey(url) === pageKey(page.url)))
      .map((page) => ({ key: `gone:${page.url}`, label: page.label, tag: 'web', reopen: () => { showPage(page.url); } })),
  ];
  const splitRatio = ratioWithin(tabsLayout.ratio, groupsWidth - 12);
  // The tab being dragged follows the pointer.
  const rootBox = tabDrag.drag ? root.current?.getBoundingClientRect() : undefined;
  // The + button: a field for a web address, or, with tabs he closed, a menu of those and the field.
  const pressAdd = (side: TabGroup, button: HTMLElement) => {
    if (closedList.length === 0) { setAdding(side); return; }
    if (menu?.kind === 'add' && menu.side === side) { setMenu(null); return; }
    const box = button.getBoundingClientRect();
    setMenu({ kind: 'add', side, at: { x: box.right - 220, y: box.bottom + 4 } });
  };

  // The Chat tab says when a chat waits on him (OpenClaw answered and he has not looked) or has a turn out.
  const chatBusy = chats.working > 0 || !!chats.thread?.pending || code.working > 0;
  const chatWaits = chats.waiting + code.waiting;
  // A daily's one button: done for today, or taken back.
  const dailyActs = !daily ? null : daily.done
    ? <button type="button" onClick={() => void done()} disabled={busy} title="Take today's check back off">{busy ? 'Saving…' : 'Done today ✓ · Undo'}</button>
    : <button type="button" className="doneb" onClick={() => void done()} disabled={busy}>{busy ? 'Saving…' : 'Done for today'}</button>;

  return (
    <div ref={root} className={`srp ws cols-${cols} scene-${scene}${rest.length === 2 ? ' desk' : ''}${phone ? ` on-${tab}${keyboard ? ' kb' : ''}` : ` wide${briefOpen ? ' brief-on' : ''}${chatsOpen ? ' chats-on' : ''}`}`} style={{ '--a': hue.a, '--glow': hue.glow, '--sky': hue.sky } as React.CSSProperties}>
      {phone && (
        <header className="srw-top">
          {back
            ? <button type="button" className="srw-back srw-up" onClick={back.onBack} aria-label={`Back to ${back.label}`}><span aria-hidden="true">‹</span>{back.label}</button>
            : <button type="button" className="srw-back" onClick={onClose} aria-label="Close the task, back to Sunrise">‹</button>}
          <b>{title || short}</b>
          {back && <button type="button" className="srw-back srw-shut" onClick={onClose} aria-label="Close">✕</button>}
          {/* A daily is checked off from wherever he is: its one button rides in the bar, on every tab. */}
          {daily && (
            <span className="srp-acts srw-daily">
              {daily.done
                ? <button type="button" onClick={() => void done()} disabled={busy} title="Take today's check back off">{busy ? 'Saving…' : 'Done ✓ · Undo'}</button>
                : <button type="button" className="doneb" onClick={() => void done()} disabled={busy}>{busy ? 'Saving…' : 'Done for today'}</button>}
            </span>
          )}
        </header>
      )}
      {!phone && (
        <header className="srw-bar">
          {back && <button type="button" className="srw-ico srw-up" onClick={back.onBack} aria-label={`Back to ${back.label}`} title={`Back to ${back.label}`}><span aria-hidden="true">‹</span>{back.label}</button>}
          <button type="button" className="srw-ico" aria-pressed={briefOpen} onClick={() => showBrief(!briefOpen)} title="The brief: what the Journal and OpenClaw know about this task (Ctrl or ⌘ B)">
            <i className="pane" aria-hidden="true" /><span className="lbl">Brief</span>
          </button>
          <div className="srw-name">
            <span className="srp-eyebrow" ref={eyebrow}><span>{kind}</span></span>
            <h1 title={headline}>{headline}</h1>
          </div>
          {due && <span className={`srp-due${when?.waiting ? ' srw-wait' : zone === 'hold' ? ' over' : zone === 'ignition' ? ' soon' : ''}`}>{when?.waiting && <i className="srw-ring" aria-hidden="true" />}{due}</span>}
          {stageNode}
          {when?.where && <span className="srp-where">{when.where}</span>}
          {stage?.where && <span className="srp-where">{stage.where}</span>}
          <span className="sp" />
          {error && <p className="srp-err" role="alert">{error}</p>}
          {jobMode && <span className="srp-acts">{jobActs}</span>}
          {daily && <span className="srp-acts">{dailyActs}</span>}
          {!record && !jobMode && !daily && (
            <span className="srp-acts">
              {theirs && <span className="srp-theirs" title="OpenClaw added this task on its own. Approve it to keep it as yours, or let it go.">OpenClaw added this</span>}
              {theirs && <button type="button" className="approveb" onClick={() => void approve()} disabled={busy}>Approve</button>}
              <button type="button" onClick={() => onLetGo({ id: taskId, listType, short, title })} disabled={busy}
                title="No longer worth doing. Takes it off your lists without counting it as done.">Let go</button>
              <button type="button" className="doneb" onClick={() => void done()} disabled={busy}>{busy ? 'Saving…' : 'Done'}</button>
            </span>
          )}
          <i className="rule" aria-hidden="true" />
          <button type="button" className="srw-ico" aria-pressed={workOnly} onClick={toggleWorkOnly} title={workOnly ? 'Bring the sides back as they were' : 'Fold the brief and OpenClaw away: the work alone'}>
            <span className="lbl">Work only</span><span aria-hidden="true">⤢</span>
          </button>
          <button type="button" className="srw-ico" aria-pressed={chatsOpen} onClick={() => showChats(!chatsOpen)} title="OpenClaw: what it waits on you for, and your chats about this task (Ctrl or ⌘ Alt B)">
            {waitsOnYou + chatWaits > 0 ? <i className="srw-dot" aria-hidden="true" /> : chatBusy ? <i className="srw-dot working" aria-hidden="true" /> : null}
            OpenClaw
            {waitsOnYou + chatWaits > 0 && <em className="waiting" role="img" aria-label={`${waitsOnYou + chatWaits} waiting on you`}>{waitsOnYou + chatWaits}</em>}
          </button>
          <button type="button" className="srw-ico" onClick={onClose} aria-label="Close">✕</button>
        </header>
      )}
      {briefShown && (
        <aside className="srw-brief" aria-label="The brief" style={phone ? undefined : { width: briefW }}>
          {phone && (
            <header className="srp-bar">
              <span className="srp-eyebrow" ref={eyebrow}>
                <span>{kind}</span>
                {due && <span className={`srp-due${when?.waiting ? ' srw-wait' : zone === 'hold' ? ' over' : zone === 'ignition' ? ' soon' : ''}`}>{when?.waiting && <i className="srw-ring" aria-hidden="true" />}{due}</span>}
                {stageNode}
                {when?.where && <span className="srp-where">{when.where}</span>}
                {stage?.where && <span className="srp-where">{stage.where}</span>}
              </span>
            </header>
          )}
          <div className="srp-scroll">
            <div className="srp-col">
              <section className="srp-say">
                <div>
                  {/* A record's brief opens with what its own page knows (briefHead); OpenClaw has said nothing about it. */}
                  <span className="srp-who" role="status" hidden={record}>
                    OpenClaw
                    {a?.status === 'running' && <em>is reading Canvas, email and your journal for this…</em>}
                    {a?.status === 'queued' && <em>will look at this shortly</em>}
                    {a?.status === 'done' && <em>looked {ago(a.finishedAt)}</em>}
                    {a?.status === 'failed' && <em>couldn’t look at this{a.error ? `: ${a.error}` : ''}</em>}
                    {a && !filling && <button type="button" onClick={() => void refresh()}>{a.status === 'failed' ? 'Retry' : 'Look again'}</button>}
                  </span>
                  {phone && !daily && !taskId.startsWith('card:') && <TaskWorkStrip taskId={taskId} work={taskWork} onMarkDone={done} onStepDone={stepUndo} />}
                  {phone && <h2>{headline}</h2>}
                  {says && form && form.name !== headline && <p className="srp-note">{form.name}</p>}
                  {why && !record && <p className="why">{why}</p>}
                  {form && form.did.length > 0 && (
                    <ul className="srp-trail" aria-label="OpenClaw already">
                      {(allDid ? form.did : form.did.slice(0, 2)).map((d, i) => <li key={d} style={{ animationDelay: `${0.3 + i * 0.12}s` }}>{d}</li>)}
                      {!allDid && form.did.length > 2 && <li className="more" role="button" tabIndex={0} onClick={() => setAllDid(true)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setAllDid(true); }}>and {form.did.length - 2} more</li>}
                    </ul>
                  )}
                  {(n?.href || n?.taskId || links.length > 0) && (
                    <div className="srp-doors">
                      {n?.href ? <a className="srp-door" href={n.href} {...outLink(n.href)} onClick={linkClick(n.href)}>{n.label}<span>{isInternal(n.href) ? '→' : '↗'}</span></a>
                        : n?.taskId ? <button type="button" className="srp-door" onClick={() => onGoto(n.taskId as string)}>{n.label}<span>→</span></button> : null}
                      <span className="srp-links">
                        {links.map((l) => (
                          <a key={l.href} href={l.href} title={l.label} {...outLink(l.href)} onClick={linkClick(l.href)}><small>{l.kind === 'app' ? 'journal' : l.kind}</small><span>{l.label}</span></a>
                        ))}
                      </span>
                    </div>
                  )}
                  {undated && !record && !jobMode && !daily && (
                    <div className="srp-when">
                      No date yet. When?
                      <button type="button" className="srp-chip" onClick={() => void setWhen(dayFrom(0))}>Today</button>
                      <button type="button" className="srp-chip" onClick={() => void setWhen(dayFrom(1))}>Tomorrow</button>
                      <button type="button" className="srp-chip" onClick={() => void setWhen(dayFrom(7))}>Next week</button>
                      <input type="date" aria-label="A date for this task" min={dayFrom(0)} onChange={(e) => void setWhen(e.target.value)} />
                    </div>
                  )}
                  {farTask && farTask.why.trim() !== '' && !record && <p className="srp-placed">Placed here: {farTask.why}</p>}
                  {/* A capture OpenClaw's capture pass kept out of Current says why, in the words it gave. */}
                  {brief?.keptOut && !record && <p className="srp-placed">Kept out of Current: {brief.keptOut}</p>}
                </div>
              </section>
              {briefHead}
              {/* A task of a project shows the project's timeline, the same in each of its tasks, where its own stages were pictured. */}
              {project && <ProjectRail project={project} onOpen={gotoTask} inBrief />}
              {shownParts.length > 0 && <Facts parts={shownParts} />}
              {brief && <Asides brief={brief} warnings onActionDone={actionDone} />}
              {brief ? <More brief={brief} what={says ? form?.what ?? '' : ''} onGoto={gotoTask} onActionDone={actionDone} />
                : <p className="srp-note">{brief === undefined ? 'Gathering what the Journal knows…' : 'Could not load what the Journal knows about this task.'}</p>}
            </div>
          </div>
          {phone && jobMode && thread && <footer className="srw-foot srp-acts">{jobActs}</footer>}
          {/* A daily's button is in the bar on top; a save that failed still says so here. */}
          {phone && daily && error && (
            <footer className="srw-foot">
              <p className="srp-err" role="alert" style={{ margin: 0 }}>{error}</p>
            </footer>
          )}
          {phone && !record && !jobMode && !daily && (
            <footer className="srw-foot srp-acts">
              {error && <p className="srp-err" role="alert" style={{ margin: '0 auto 0 0' }}>{error}</p>}
              {theirs && <span className="srp-theirs">OpenClaw added this</span>}
              {theirs && <button type="button" className="approveb" onClick={() => void approve()} disabled={busy}>Approve</button>}
              <button type="button" onClick={() => onLetGo({ id: taskId, listType, short, title })} disabled={busy}
                title="No longer worth doing. Takes it off your lists without counting it as done.">Let go</button>
              <button type="button" className="doneb" onClick={() => void done()} disabled={busy}>{busy ? 'Saving…' : 'Done'}</button>
              <p className="srw-hint">Let go: no longer worth doing. It leaves your lists without counting as done.</p>
            </footer>
          )}
        </aside>
      )}
      {!phone && briefOpen && (
        <div className="srw-grip b" role="separator" aria-orientation="vertical" aria-label="Drag to make the brief wider or narrower. Double-click for its usual width."
          onPointerDown={drag('brief')} onDoubleClick={() => keep({ briefW: undefined })} />
      )}
      <div className="srw-mid">
        {thread && <ThreadRail thread={thread} waiting={waiting} />}
        {!thread && project && <ProjectRail project={project} onOpen={gotoTask} />}
        {brief?.postingGuess && <PostingGuessLine guess={brief.postingGuess} send={sendToOpenClaw} reload={loadBrief} />}
        <div ref={groupsBox} className={`srw-groups${view.split ? ' split' : ''}`} style={view.split ? { gridTemplateColumns: `minmax(0,${splitRatio}fr) 12px minmax(0,${1 - splitRatio}fr)` } : undefined}>
        {view.groups.map((side, i) => {
          // What this side shows: a tab of the page's own, one of the work's surfaces, or nothing (every tab closed).
          const sheet = sheetOf(side.shown);
          const selected = sheet ? undefined : surfaceOf(side.shown);
          const zoom = selected ? zooms[selected.id] ?? 1 : 1;
          const doing = selected ? activity[selected.id] : undefined;
          const surfaceWidth = surfaceWidths[side.group];
          const dim = view.split && view.active !== side.group;
          const target = tabDrag.drag?.target;
          const strip = side.keys.flatMap((key) => { const entry = entryOf.get(key); return entry ? [stripTabOf(entry)] : []; });
          const body = side.shown === null ? (
            <div className="srw-work">
              <div className="srw-none">
                <p>Every tab here is closed.{closedList.length > 0 ? ' Open one again:' : ''}</p>
                {closedList.length > 0 && <ul>{closedList.map((one) => <li key={one.key}><button type="button" className="srp-btn quiet" onClick={one.reopen}><small>{one.tag}</small>{one.label}</button></li>)}</ul>}
                <button type="button" className="srp-btn quiet" onClick={() => setAdding(side.group)}>Open a web page…</button>
              </div>
            </div>
          ) : (
          sheet ? (
            <div className="srw-work">{sheet.node}{phone && tab === 'work' && error && <p className="srp-err" role="alert">{error}</p>}</div>
          ) : selected?.kind === 'web' ? (
            <BrowserSurface
              key={selected.id}
              surface={selected}
              armed={armed[selected.id] === true}
              covered={phone && tab !== 'work'}
              opened={opened[selected.id] ?? null}
              narrow={cols === 1}
              zoom={zoom}
              watching={doing?.state === 'working'}
              paused={bothWeb && dim}
              onWake={() => changeTabs((was) => ({ ...was, active: side.group }))}
              onArm={() => choose(selected.id)}
              onOpened={(tab) => setOpened((was) => {
                const rest = Object.fromEntries(Object.entries(was).filter(([id]) => id !== selected.id));
                return tab ? { ...rest, [selected.id]: tab } : rest;
              })}
              onPage={(page) => setPages((was) => (was[selected.id]?.url === page.url && was[selected.id]?.title === page.title ? was : { ...was, [selected.id]: page }))}
            />
          ) : selected?.kind === 'file' && work ? (
            <FileTab
              key={`${selected.id}|${workKey(work)}`}
              taskId={taskId}
              work={work}
              blockId={selected.block}
              sync={workSync}
              onWork={setWork}
              page={filePage[selected.id] ?? 1}
              onPage={(page) => setFilePage((was) => ({ ...was, [selected.id]: page }))}
              onAsk={() => showChats(true)}
              onAskText={askFromPage}
              zoom={zoom}
              head={(
                <>
                  {n?.href && <a className="srp-jump" href={n.href} {...outLink(n.href)} onClick={linkClick(n.href)}><i className="play" aria-hidden="true">▶</i><span>{n.label}</span></a>}
                  {work.href && work.href !== n?.href && <a href={work.href} target="_blank" rel="noopener noreferrer">Finish it there ↗</a>}
                  {checks && checked && checked.all > 0 && (
                    <>
                      <span className="sp" />
                      <button type="button" className={`srf-tally${checked.ticked < checked.all ? ' open' : ''}`} onClick={() => choose('work')} title="Open the list">
                        {checked.ticked === checked.all && <span aria-hidden="true">✓</span>}
                        {checks.kind === 'checklist' && checks.label ? checks.label : 'To tick'} · {checked.ticked} of {checked.all}
                      </button>
                    </>
                  )}
                </>
              )}
            />
          ) : (
            <div className="srw-work">
              <div className="srp-col" style={zoom !== 1 ? { zoom } : undefined}>
                {work ? (
                  <WorkCard key={workKey(work)} taskId={taskId} work={work} next={next} focusJump={focusJump && !verdict && !workAgain} narrow={surfaceWidth < 820} quiet={verdict} again={workAgain} sync={workSync} onWork={setWork} land={startStep} />
                ) : (
                  <section className="srp-work srp-empty" aria-label="The work">
                    {work === undefined ? <p>Opening…</p> : filling ? (
                      <span className="srp-working"><i aria-hidden="true" />OpenClaw is reading what it can reach and starting the first piece. It will appear here.</span>
                    ) : (
                      <p>Nothing is started here yet. OpenClaw works through your tasks one at a time, soonest first. You can send it to this one now, or start it yourself{brief && brief.steps.length > 0 ? ` from its ${brief.steps.length} step${brief.steps.length === 1 ? '' : 's'}` : ''}.</p>
                    )}
                    {work === null && (
                      <div className="acts">
                        {!filling && <button type="button" className="srp-btn" onClick={() => void refresh()}>Have OpenClaw start it now</button>}
                        <button type="button" className="srp-btn quiet" onClick={() => void startOwn()}>Start it yourself here</button>
                      </div>
                    )}
                    {work === null && webCount === 0 && (
                      <div className="srw-paste">
                        <label htmlFor="srw-paste">Or open a page</label>
                        <form onSubmit={addPage}>
                          <input id="srw-paste" value={addText} placeholder="Paste a web address" aria-invalid={addBad}
                            onChange={(e) => { setAddText(e.target.value); setAddBad(false); }} onKeyDown={(e) => e.stopPropagation()} />
                          <button type="submit" className="srp-btn quiet" disabled={!addText.trim()}>Open in OpenClaw’s browser</button>
                        </form>
                        <p>{addBad ? 'That is not a web address.' : 'This task has no links yet. A page you paste opens in OpenClaw’s own browser, as a tab here.'}</p>
                      </div>
                    )}
                  </section>
                )}
                {verdict && (
                  <div className="srp-verdict">
                    <button type="button" className="srp-cta" onClick={() => void done()} disabled={busy}>{busy ? 'Saving…' : 'Mark it done'}</button>
                    <span>It leaves your list and counts as cleared. You can undo it right after.</span>
                  </div>
                )}
                {phone && tab === 'work' && error && <p className="srp-err" role="alert">{error}</p>}
              </div>
            </div>
          ));
          return (
            <React.Fragment key={side.group}>
              {i === 1 && (
                <div className="srw-grip srw-split" role="separator" aria-orientation="vertical" aria-label="Drag to share the room between the two sides. Double-click for half each."
                  onPointerDown={dragSplit} onDoubleClick={() => changeTabs((was) => withRatio(was, 0.5))} />
              )}
              <section className={`srw-group ${side.group}${dim ? ' dim' : ''}`} aria-label={view.split ? (side.group === 'left' ? 'The left side' : 'The right side') : undefined}
                onPointerDownCapture={() => { if (dim) changeTabs((was) => ({ ...was, active: side.group })); }}
                onKeyDownCapture={() => { if (dim) changeTabs((was) => ({ ...was, active: side.group })); }}>
                <TabStrip group={side.group} tabs={strip} shown={side.shown} dim={dim} phone={phone} drag={tabDrag.drag}
                  label={view.split ? `What is open on the ${side.group} side` : 'What is open for this task'}
                  onSelect={choose} onClose={(key) => closeTabs([key])} onMenu={(key, at) => setMenu({ kind: 'tab', key, at })}
                  onDragStart={phone ? undefined : tabDrag.start}>
                  {!phone && selected && (
                    <span className={`srw-zoom${zoom !== 1 ? ' on' : ''}`} role="group" aria-label="Zoom of this tab">
                      <button type="button" onClick={() => changeZoom(selected.id, (from) => zoomStep(from, -1))} disabled={zoom <= ZOOM_MIN} aria-label="Zoom this tab out" title="Zoom this tab out (Ctrl or ⌘ and −, over the tab)">−</button>
                      <button type="button" className="pct" onClick={() => changeZoom(selected.id, () => 1)} disabled={zoom === 1} aria-label={`This tab is at ${Math.round(zoom * 100)}%. Back to 100%.`} title="Back to 100% (Ctrl or ⌘ and 0, over the tab)">{Math.round(zoom * 100)}%</button>
                      <button type="button" onClick={() => changeZoom(selected.id, (from) => zoomStep(from, 1))} disabled={zoom >= ZOOM_MAX} aria-label="Zoom this tab in" title="Zoom this tab in (Ctrl or ⌘ and +, or pinch, over the tab)">+</button>
                    </span>
                  )}
                  {adding === side.group ? (
                    <form className="srw-add" onSubmit={addPage}>
                      <input autoFocus value={addText} className={addBad ? 'bad' : undefined} placeholder="Paste a web address" aria-label="A web address to open in OpenClaw’s browser" aria-invalid={addBad}
                        onChange={(e) => { setAddText(e.target.value); setAddBad(false); }}
                        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') { setAdding(null); setAddBad(false); } }}
                        onBlur={() => { if (!addText.trim()) setAdding(null); }} />
                    </form>
                  ) : (
                    <button type="button" className="srw-ico" data-menu-owner="" onClick={(event) => pressAdd(side.group, event.currentTarget)}
                      aria-label={closedList.length > 0 ? 'Open a web page, or a tab you closed' : 'Open another page in OpenClaw’s browser'} aria-haspopup={closedList.length > 0 ? 'menu' : undefined}
                      aria-expanded={menu?.kind === 'add' && menu.side === side.group ? true : undefined}
                      title={closedList.length > 0 ? 'Open a page in OpenClaw’s browser, or a tab you closed' : 'Open a page in OpenClaw’s browser'}>+</button>
                  )}
                </TabStrip>
                <div ref={surfaceRefs[side.group]} className="srw-surface" role="tabpanel" aria-label={sheet?.label ?? selected?.label} data-dropzone="" data-group={side.group}>
                  {body}
                  {target && ((target.kind === 'into' && target.group === side.group) || target.kind === 'edge') && <i className={`srw-drop${target.kind === 'edge' ? ` ${target.group}` : ''}`} aria-hidden="true" />}
                </div>
              </section>
            </React.Fragment>
          );
        })}
        </div>
        {!phone && live}
        {!phone && !chatsOpen && <MiniChat chats={chats} code={code} about={about} onOpen={() => showChats(true)} />}
      </div>
      {!phone && chatsOpen && (
        <div className="srw-grip c" role="separator" aria-orientation="vertical" aria-label="Drag to make OpenClaw’s side wider or narrower. Double-click for its usual width."
          onPointerDown={drag('chats')} onDoubleClick={() => keep({ chatW: undefined })} />
      )}
      {chatsShown && (
        <aside className="srw-chats" style={phone ? undefined : { width: chatW }} aria-label="OpenClaw: what it waits on you for, and your chats">
          <div className="srw-claw">
            {/* A record is not a task: it can't be handed to OpenClaw's task work. */}
            {!phone && !record && !daily && !taskId.startsWith('card:') && (
              <div className="srw-needs">
                <TaskWorkStrip taskId={taskId} work={taskWork} onMarkDone={done} onStepDone={stepUndo} folded={needsFolded}
                  extra={waitsOnYou > 0 && (
                    <button type="button" className="srp-chip" aria-expanded={!needsFolded} onClick={() => setNeedsFolded(!needsFolded)}>
                      {needsFolded ? `Show ${waitsOnYou}` : 'Fold'}
                    </button>
                  )} />
              </div>
            )}
            <ChatsPanel chats={chats} code={code} about={about} autoFocus={cols > 1} phone={phone} onShowSurface={showSurface} onClose={phone ? undefined : () => showChats(false)}
              below={jobMode
                // A job's sessions are its steps': each step is a task the session index knows.
                ? (thread?.steps ?? []).map((one) => <TaskSessions key={one.taskId} taskId={one.taskId} chatKeys={chatKeys} ready={chats.loaded && code.loaded} codeSessions={code.sessions} onContinue={code.enabled ? (app, sessionId, host) => code.adopt(app, sessionId, host) : undefined} />)
                : <TaskSessions taskId={taskId} chatKeys={chatKeys} ready={chats.loaded && code.loaded} codeSessions={code.sessions} onContinue={code.enabled ? (app, sessionId, host) => code.adopt(app, sessionId, host) : undefined} />} />
          </div>
        </aside>
      )}
      {phone && tab !== 'chat' && live}
      {menu?.kind === 'tab' && entryOf.has(menu.key) && <TabMenu key={`tab:${menu.key}`} root={root} at={menu.at} label="This tab" entries={tabMenu(menu.key)} onClose={() => setMenu(null)} />}
      {menu?.kind === 'add' && <TabMenu key={`add:${menu.side}`} root={root} at={menu.at} label="Open a page or a closed tab" entries={addMenu(menu.side)} onClose={() => setMenu(null)} />}
      {tabDrag.drag && rootBox && <div className="srw-ghost" style={{ left: tabDrag.drag.x - rootBox.left + 14, top: tabDrag.drag.y - rootBox.top + 16 }} aria-hidden="true">{tabDrag.drag.label}</div>}
      {phone && (
        <nav className="srw-phone" role="tablist" aria-label="This task">
          {PHONE_TABS.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
              {label}
              {id === 'brief' && waitsOnYou > 0 && <em role="img" aria-label={`OpenClaw waits on you for ${waitsOnYou}`}>{waitsOnYou}</em>}
              {id === 'chat' && (chatWaits > 0
                ? <em role="img" aria-label={`${chatWaits} waiting on you`}>{chatWaits}</em>
                : chatBusy ? <i className="srw-dot working" role="img" aria-label="OpenClaw is working" /> : null)}
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}
