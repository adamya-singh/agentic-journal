'use client';

// Sunrise: the home page's hero. Horizon Dawn's sky, where every task is a small form that says what it is, its
// name and its next step, the ones that matter most show a picture of the work, and pressing one opens the work
// right there. The engine (engine.ts) draws and lays everything out with three Handwired programs; this component
// loads the data, fills the engine's slots (the capture box, the trays, the workspace) and talks to the journal.
import React from 'react';
import { createPortal } from 'react-dom';
import { Instrument_Serif } from 'next/font/google';
import { QuickCaptureInput } from '@/components/quick-capture/QuickCaptureInput';
import { LetGoReasonModal } from '@/components/LetGoReasonModal';
import { MergeTasksModal, type MergeSide } from '@/components/MergeTasksModal';
import { DONE_CSS, DoneTray } from '@/components/horizon/DoneTray';
import { BRIEF_CSS } from '@/components/horizon/TaskBriefCard';
import { CHAT_CSS } from '@/components/horizon/BriefChat';
import type { DawnSpace } from '@/components/horizon/dawn-space';
import { SPACE_CSS } from '@/components/horizon/space-css';
import { getCurrentDateISO } from '@/lib/current-date';
import { useRefresh } from '@/lib/RefreshContext';
import type { HorizonDaily } from '@/lib/horizon';
import type { SunriseData } from '@/lib/sunrise/data';
import { engineTaskId, parseTaskSearch, taskSearch, urlTaskId, type TaskTab } from '@/lib/task-link';
import type { DoneProposalRecord } from '@/app/api/tasks/done-proposals/store';
import type { DoneReceipt } from '@/app/api/tasks/done-at/apply';
import type { LateCheckRecord } from '@/app/api/tasks/late-check/store';
import { cardAsks, lateAnyThinking, lateCards, lateCheckFor, lateCheckedIds, proposedFirst } from '@/lib/sunrise/late-check-view';
import type { LateAct, SunriseEngine, TrayKind } from './engine';
import { LATE_CHECK_CSS, LateCheck, startLateCheck } from './LateCheck';
import { SUNRISE_CSS } from './sunrise-css';
import { GLANCE_CSS } from './glance-css';
import { PANE_CSS, TaskPane } from './TaskPane';
import { DailyWorkspace } from './DailyWorkspace';
import { EXPERIMENTS_CSS } from '@/components/experiments/experiments-css';
import { PRACTICE_CSS } from '@/components/practice/PracticeSheets';
import { OPENCLAW_TRAY_CSS, OpenClawTray, useWorkerOverview, workerChip } from './OpenClawTray';
import { keptWords, stepAsks, stepUndoOf, undoOfMove, withStepAsks, type StepUndo } from '@/lib/sunrise/step-advance-view';
import type { FormAsk, FormMoved } from '@/lib/sunrise/form-spec';

const serif = Instrument_Serif({ weight: '400', style: ['normal', 'italic'], subsets: ['latin'], variable: '--font-instrument-serif' });

// The journal's brief, chat and done components were drawn for Dawn's night sky; they read these.
const HERO_CSS = `
/* While a task's workspace is open, the page's floating Cedar button is not drawn over its chat composer. */
html[data-sr-workspace] [aria-label="Open Cedar chat (collapsed)"]{display:none!important}
/* The small menu a task's ⋯ opens: its chats, to mark one unread. */
.sr-menu{position:fixed;z-index:80;width:260px;max-width:calc(100vw - 16px);display:grid;gap:2px;padding:8px;border-radius:14px;background:linear-gradient(180deg,#fffdf9,#fbf3e7);border:1px solid rgba(255,255,255,.9);box-shadow:0 22px 44px -18px rgba(20,10,0,.8),0 0 0 1px rgba(40,22,10,.12);color:#22130a;font:13.5px/1.35 var(--hz-sans)}
.sr-late{position:fixed;z-index:80;width:max-content;max-width:min(460px,calc(100vw - 16px));box-sizing:border-box;padding:12px 14px;border-radius:16px;background:#17120f;color:#f3efe7;border:1px solid rgba(255,90,54,.55);box-shadow:0 24px 48px -18px rgba(20,6,0,.9),0 0 26px 2px rgba(255,70,40,.22)}
.sr-menu-h{padding:4px 8px 6px;font:500 9.5px var(--hz-mono);letter-spacing:.14em;text-transform:uppercase;color:#8a6a52}
.sr-menu button{display:flex;align-items:center;gap:8px;min-height:34px;padding:6px 8px;border:0;border-radius:9px;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
.sr-menu button:hover:not(:disabled),.sr-menu button:focus-visible{background:rgba(34,19,10,.08);outline:0}
.sr-menu button:disabled{cursor:default;color:#8a6a52}
.sr-menu button i{flex:none;width:7px;height:7px;border-radius:50%;border:1.5px solid rgba(34,19,10,.3);box-sizing:border-box}
.sr-menu button i.on{border:0;background:#e2572b}
.sr-menu button span{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sr-menu button em{flex:none;font:500 9.5px var(--hz-mono);font-style:normal;color:#e2572b}
.sr-menu button.open{margin-top:4px;border-top:1px solid rgba(34,19,10,.1);border-radius:0 0 9px 9px;font-weight:500;color:#7a4a1c}
.sr-menu p{margin:2px 8px;font-size:12.5px;color:#a3361a}
@media (max-width:699px){.sr-menu button{min-height:44px;font-size:15px}}
/* On a phone the workspace is the whole screen (sunrise-css .sr-pane.full): the page under it is held still. */
@media (max-width:699px){html[data-sr-workspace],html[data-sr-workspace] body{overflow:hidden;overscroll-behavior:none}}
.sr-hero{--hz-ink:#f3efe7;--hz-dim:#a9b4c4;--hz-em:#ffd2a8;--hz-serif:var(--font-instrument-serif),'Instrument Serif',serif;--hz-sans:var(--font-geist-sans),Geist,sans-serif;--hz-mono:var(--font-geist-mono),'Geist Mono',monospace}
.sr-tray .sr-t{margin:0;font:400 22px/1.1 var(--serif)}
.sr-tray .sr-s{margin:4px 0 10px;color:#7a6656}
.sr-tray .sr-u{display:flex;align-items:center;gap:5px;padding:6px 0;border-top:1px solid #efe5d9;flex-wrap:wrap}
.sr-tray .sr-u>span{flex:1 1 150px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sr-tray .sr-u .sr-b,.sr-tray .sr-u input{padding:3px 8px;font-size:11.5px}
.sr-tray .sr-u input[type=date]{border:1px solid rgba(60,30,10,.2);border-radius:999px;background:#fff;color:#24140a;height:26px;font-family:var(--sans)}
.sr-tray .sr-list{margin:8px 0 0;padding:0;list-style:none;display:grid;gap:4px}
.sr-tray .sr-list li.did{text-decoration:line-through;color:#9a8676}
.sr-tray label.daily{display:flex;gap:8px;align-items:center;padding:5px 0;cursor:pointer}
.sr-tray .sr-dailyrow{display:flex;align-items:center;gap:10px}
.sr-tray .sr-dailyrow label{flex:1;min-width:0}
.sr-tray .sr-dailyrow .sr-b{flex:none;padding:3px 10px;font-size:11.5px}
.sr-tray label.daily.did span{color:#9a8676}
.sr-tray .sr-err{margin:8px 0 0;color:#a3361a}
.sr-tray[data-kind=holds],.sr-tray[data-kind=theirs]{max-height:min(660px,var(--room,560px));overflow:auto;overscroll-behavior:contain;touch-action:pan-y}
.sr-tray[data-kind=theirs]{width:min(440px,calc(100% - 20px))}
.sr-tray[data-kind=theirs] .sr-cards{max-height:none}
.sr-tray[data-kind=theirs] .sr-card small{color:#14806f}
/* OpenClaw asks to repurpose a slice: its proposed name, what would belong there, and why. */
.sr-tray[data-kind=slice]{width:min(420px,calc(100% - 20px))}
.sr-tray .sr-ask{margin:0 0 6px;font-size:13.5px;line-height:1.4}
.sr-tray .sr-ask b{font-weight:600}
.sr-tray .sr-about{margin:0 0 8px;color:#7a6656;font-size:12.5px}
.sr-tray .sr-why{margin:0 0 12px;padding:8px 10px;border-left:2px solid #14806f;background:rgba(20,128,111,.07);border-radius:0 10px 10px 0;font-size:12.5px;line-height:1.4}
.sr-tray .sr-row{display:flex;gap:8px}
.sr-tray .sr-yes{background:#22130a;border-color:#22130a;color:#fff6ec}
.sr-tray .sr-sub{margin:14px 0 2px;font:600 11px/1.2 var(--sans);letter-spacing:.06em;text-transform:uppercase;color:#9a8676}
.sr-tray .sr-old{display:flex;align-items:center;gap:8px;padding:5px 0;border-top:1px solid rgba(255,255,255,.12)}
.sr-tray .sr-old .sr-oldt{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:left;border:0;background:none;color:inherit;cursor:pointer;padding:0;font:inherit}
.sr-tray .sr-old .sr-oldt:hover{color:#ffd2a8}
.sr-tray .sr-old small{color:#c9b8a6;white-space:nowrap}
.sr-tray .sr-old .sr-b{background:transparent;color:#ffd2a8;border-color:rgba(255,210,168,.5);padding:2px 9px;font-size:11.5px}
.sr-tray .sr-hold{display:grid;gap:6px;padding:8px 0;border-top:1px solid #efe5d9}
.sr-tray .sr-hold:first-of-type{border-top:0}
.sr-tray .sr-hold .sr-open{justify-self:start}
.sr-tray[data-kind=holds]{width:min(480px,calc(100% - 20px));background:#17120f;color:#f3efe7}
.sr-tray[data-kind=holds] .sr-s{color:#c9b8a6}
.sr-tray[data-kind=holds] .sr-hold{border-color:rgba(255,255,255,.12)}
.sr-tray[data-kind=holds] .sr-open{background:transparent;color:#ffd2a8;border-color:rgba(255,210,168,.5);padding:3px 11px;font-size:12px}
.hz-hold{display:inline-flex;align-items:center;gap:10px;border:1px solid #ff5a1f;background:#120a06;color:#ff8a5c;border-radius:999px;padding:4px 6px 4px 13px;font:600 12.5px var(--hz-sans)}
.hz-hold button{font:500 11px var(--hz-mono);color:#f3e3cf;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.15);border-radius:999px;padding:2px 9px;cursor:pointer}
.hz-hold button:hover,.hz-hold button:focus-visible{border-color:#ffd2a8;outline:none}
.hz-hold button:disabled{opacity:.5;cursor:default}
.hz-hold .hz-letgo{background:transparent;border-color:rgba(255,255,255,.12);color:#c9b8a6}
.sr-tray .sr-card{display:grid;gap:1px;width:100%;text-align:left;padding:7px 2px;border:0;border-top:1px solid #efe5d9;background:none;cursor:pointer;color:inherit}
.sr-tray .sr-card:hover b{color:#b0521c}
.sr-tray .sr-card small{font:10px var(--mono);letter-spacing:.06em;text-transform:uppercase;color:#9a5a24}
.sr-tray .sr-card span{color:#7a6656;font-size:12px}
.sr-tray .sr-cards{max-height:320px;overflow:auto}
.sr-tray[data-kind=track] .sr-cards{max-height:min(360px,calc(var(--room,460px) - 100px))}
.sr-tray .sr-want{display:flex;gap:8px;align-items:baseline}
.sr-tray .sr-want b{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sr-tray .sr-s code{font:11.5px var(--mono);color:#9a5a24}
.sr-hero:has(.sr-sky.farside) .sr-enter3d{display:none}
/* Stepping inside: Dawn's 3D world takes the sky over, and Sunrise's own layers step back until you leave. */
.sr-sky.hz-live{cursor:crosshair}
.sr-sky .sr-flat{transition:opacity .28s ease}
.sr-sky.hz-on3d .sr-flat{pointer-events:none}
.sr-sky.hz-on3d :is(.sr-labels,.sr-threads,.sr-arcs,.sr-sunbtn,.sr-ground,.sr-streak,.sr-day){opacity:0;visibility:hidden;transition:opacity .28s ease,visibility 0s .28s}
.sr-sky:not(.hz-settled) .hz3d-btns{pointer-events:none}
.sr-sky .hz3d-enter,.sr-enter3d{bottom:84px}
.sr-enter3d{position:absolute;right:24px;z-index:7;display:flex;align-items:center;gap:9px;font:500 13px var(--sans);color:#f3efe7;background:rgba(10,14,24,.55);border:1px solid rgba(255,255,255,.18);border-radius:999px;padding:8px 16px;cursor:pointer;transition:transform .2s ease,border-color .2s ease}
.sr-enter3d i{width:8px;height:8px;border-radius:50%;background:#ffd2a8;box-shadow:0 0 0 4px rgba(255,210,168,.2)}
.sr-enter3d:hover,.sr-enter3d:focus-visible{transform:translateY(-2px);border-color:#ffd2a8;outline:none}
.sr-enter3d:disabled{opacity:.6;cursor:default}
.sr-hero:has(.sr-sky.working) .sr-enter3d{display:none}
/* Once the 3D world has loaded, its own button takes this one's place: it follows the same rule. */
.sr-sky:is(.farside,.working):not(.hz-live) .hz3d-enter{display:none}
/* Full page: the hero fills the window and the rest of the page waits under it. Locked or full, the page does not scroll. */
.sr-hero.sr-fullpage{position:fixed;inset:0;z-index:60}
.sr-hero.sr-fullpage .sr-sky{height:100%}
html.sr-held{overflow:hidden}
.sr-undo{position:absolute;left:50%;bottom:104px;z-index:31;transform:translateX(-50%);display:inline-flex;align-items:center;gap:10px;font:12.5px var(--sans);color:#f3e3cf;background:rgba(10,14,24,.85);border:1px solid rgba(255,255,255,.18);border-radius:999px;padding:5px 6px 5px 13px;white-space:nowrap}
.sr-undo button{font:500 11px var(--mono);color:#ffd2a8;background:transparent;border:1px solid rgba(255,210,168,.4);border-radius:999px;padding:2px 9px;cursor:pointer}
/* ---- A phone. The 3D world is laid out for a wide screen and steered with a mouse and a wheel: a phone, which
   pans and pinches the sky itself, does without it. */
.sr-hero:has(.sr-sky.narrow) .sr-enter3d,.sr-sky.narrow .hz3d-enter{display:none}
/* Full page, the sky is under the status bar and over the home indicator: the words and the controls step clear. */
.sr-hero.sr-fullpage .sr-sky.narrow .sr-say{top:calc(14px + env(safe-area-inset-top,0px))}
.sr-hero.sr-fullpage .sr-sky.narrow .sr-ctl{top:calc(6px + env(safe-area-inset-top,0px))}
/* A tray is a sheet at the foot of the window (sunrise-css): its rows and buttons are a finger wide, and nothing in
   it is under 16px, so focusing a field does not zoom the page. The chat button steps aside while it is up. */
@media (max-width:699px){html[data-sr-sheet] [aria-label="Open Cedar chat (collapsed)"]{display:none!important}}
.sr-sky.narrow .sr-tray .sr-u{gap:8px;padding:10px 0}
.sr-sky.narrow .sr-tray .sr-u>span{flex-basis:100%}
.sr-sky.narrow .sr-tray .sr-u .sr-b{position:relative;min-height:36px;padding:6px 13px;font-size:13px}
.sr-sky.narrow .sr-tray .sr-u .sr-b::after{content:'';position:absolute;inset:-4px -2px}
.sr-sky.narrow .sr-tray .sr-u input[type=date]{height:38px;padding:0 10px;font-size:16px}
.sr-sky.narrow .sr-tray .sr-card{min-height:44px;padding:9px 2px}
.sr-sky.narrow .sr-tray label.daily{min-height:44px}
.sr-sky.narrow .sr-tray .sr-dailyrow .sr-b{min-height:40px;padding:6px 14px;font-size:13px}
.sr-sky.narrow .sr-tray label.daily input{width:20px;height:20px}
.sr-sky.narrow .sr-tray .sr-hold .sr-open{min-height:36px}
.sr-sky.narrow .sr-tray .hz-ask input{min-width:0;flex-basis:100%;height:40px;font-size:16px}
.sr-sky.narrow .sr-tray .sr-row .sr-b{min-height:40px;flex:1}
`;

const post = (url: string, body: unknown) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());

export function SunriseHero() {
  const { taskRefreshCounter, refreshTasks } = useRefresh();
  const skyRef = React.useRef<HTMLDivElement>(null);
  const engineRef = React.useRef<SunriseEngine | null>(null);
  const [engine, setEngine] = React.useState<SunriseEngine | null>(null);
  const [data, setData] = React.useState<SunriseData | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState<string | null>(null);
  const [tray, setTray] = React.useState<TrayKind | null>(null);
  const [trayError, setTrayError] = React.useState<string | null>(null);
  const [trayTrack, setTrayTrack] = React.useState<string | null>(null);
  // The small menu a task's ⋯ opens: its chats, to mark one unread.
  const [taskMenu, setTaskMenu] = React.useState<{ taskId: string; x: number; y: number; error?: string } | null>(null);
  // Done was pressed on an overdue task's form in the sky: "Finished when?" opens beside it. Check: OpenClaw's
  // check on it opens there instead.
  const [lateMenu, setLateMenu] = React.useState<{ taskId: string; x: number; y: number; mode: 'done' | 'check' } | null>(null);
  // OpenClaw's checks on overdue tasks (does it still matter?) and its "looks done" cards, and the checks he just asked for that are on their way.
  const [checks, setChecks] = React.useState<LateCheckRecord[]>([]);
  const [checkAsk, setCheckAsk] = React.useState<Record<string, { starting: boolean; error: string | null }>>({});
  const startThread = React.useRef<string | null>(null);   // the chat the opening task was asked to show
  const startStep = React.useRef<string | null>(null);   // the step the opening task was asked to land on (a ghost behind its form)
  const [proposals, setProposals] = React.useState<DoneProposalRecord[]>([]);
  const [undo, setUndo] = React.useState<{ text: string; run: () => Promise<unknown> } | null>(null);
  const undoTimer = React.useRef<number | null>(null);
  // `stay`: a step of a job let go from its tab in the job's workspace, which stays open.
  const [letGoAsk, setLetGoAsk] = React.useState<{ id: string; listType: string; short: string; title: string; stay?: boolean } | null>(null);
  // One task was dropped on another in the sky: he is asked whether to merge them.
  const [mergeAsk, setMergeAsk] = React.useState<{ from: MergeSide; into: MergeSide } | null>(null);
  const [tick, setTick] = React.useState(0);
  const [sliceBusy, setSliceBusy] = React.useState(false);   // an answer to OpenClaw's slice request is on its way
  // Dawn's 3D world, loaded (with three.js) the first time you step inside.
  const spaceRef = React.useRef<DawnSpace | null>(null);
  const [space, setSpace] = React.useState<'off' | 'loading' | 'on'>('off');
  const dataRef = React.useRef<SunriseData | null>(null);
  dataRef.current = data;
  const openRef = React.useRef<string | null>(null);
  openRef.current = open;

  // The open task lives in the address (/?task=<id>[&tab=brief|chat], lib/task-link): opening one pushes an entry,
  // so a phone's back gesture closes it, a reload brings it back and a link can open it. The engine says what is
  // open (onOpen) and the address follows it; back and forward drive the engine, and the address already agrees.
  const engineOpen = React.useRef<string | null>(null);   // what the engine last said is open
  // pushed: the entry naming the task was pushed here, so closing goes back to the one before it. backing: that
  // back is on its way. fromUrl: the engine is opening or closing what the address says.
  const urlState = React.useRef({ pushed: false, backing: false, fromUrl: false });
  const startTab = React.useRef<TaskTab | null>(null);   // the tab the address asked the opening task for
  const writeUrl = React.useCallback((id: string | null, tab: TaskTab | null, push: boolean) => {
    const { pathname, search, hash } = window.location;
    const next = `${pathname}${taskSearch(search, id === null ? null : urlTaskId(id), tab)}${hash}`;
    // No state of our own: Next's patched History copies its router state in and keeps its idea of the URL in step.
    if (push) window.history.pushState(null, '', next);
    else window.history.replaceState(null, '', next);
  }, []);
  const followOpen = React.useCallback((id: string | null) => {
    engineOpen.current = id;
    const u = urlState.current;
    if (!u.fromUrl) { startTab.current = null; startThread.current = null; }
    if (u.fromUrl || u.backing) return;   // the address says so already, or a back is on its way (popstate settles)
    const shown = parseTaskSearch(window.location.search).task;
    if ((id === null ? null : urlTaskId(id)) === shown) return;
    if (id === null) {
      if (u.pushed) { u.pushed = false; u.backing = true; window.history.back(); }
      else writeUrl(null, null, false);   // it was opened by the link the page loaded on: the address drops it
    } else if (shown !== null) writeUrl(id, null, false);   // one task to another (a related task): the same entry
    else { writeUrl(id, null, true); u.pushed = true; }
  }, [writeUrl]);
  const followTab = React.useCallback((tab: TaskTab) => {
    const id = engineOpen.current;
    if (id === null || urlState.current.backing) return;
    const shown = parseTaskSearch(window.location.search);
    const next = tab === 'work' ? null : tab;
    if (shown.task === urlTaskId(id) && shown.tab !== next) writeUrl(id, next, false);   // tabs add no entries
  }, [writeUrl]);
  // Opens what the address names, if it is still open in the journal; otherwise the address drops it. An old link
  // to an action card (/?task=ac_…) opens nothing: the cards are gone from the sky.
  const openFromUrl = React.useCallback(async (task: string, tab: TaskTab | null, pushed: boolean) => {
    const id = engineTaskId(task);
    const d = dataRef.current;
    if (id.startsWith('card:')) {
      if (parseTaskSearch(window.location.search).task === task) writeUrl(null, null, false);
      return;
    }
    const listed = !!d && (id in d.forms || d.today.some((t) => t.id === id && !t.completed)
      || [d.horizon.items, d.horizon.further, d.horizon.holds, d.horizon.stale, d.horizon.waiting ?? [], d.far?.tasks ?? []].some((list) => list.some((t) => t.id === id)));
    // A finished step of an adopted job's thread is on no list, and its address still opens the job, on its tab.
    // A task further down a list than the sky shows: the brief knows every open task (and 404s the rest).
    const ok = listed || !!d?.threads?.[id] || await fetch(`/api/tasks/brief?id=${encodeURIComponent(id)}`)
      .then((r) => r.json()).then((json) => !!json?.success, () => false);
    const made = engineRef.current;
    // Only if the address still names it and nothing else was opened meanwhile.
    if (!made || parseTaskSearch(window.location.search).task !== task || engineOpen.current === id) return;
    if (!ok) { writeUrl(null, null, false); return; }
    const u = urlState.current;
    u.fromUrl = true;
    startTab.current = tab;
    try { made.openTask(id); } finally { u.fromUrl = false; }
    if (engineOpen.current === id) u.pushed = pushed;
  }, [writeUrl]);
  React.useEffect(() => {
    const onPop = () => {
      const u = urlState.current;
      const { task, tab } = parseTaskSearch(window.location.search);
      const want = task === null ? null : engineTaskId(task);
      if (u.backing) {
        u.backing = false;
        // Something was opened while the back was on its way: the address catches up with it.
        if (engineOpen.current !== null && want !== engineOpen.current) { writeUrl(engineOpen.current, null, true); u.pushed = true; }
        return;
      }
      const made = engineRef.current;
      if (!made || want === engineOpen.current) return;
      if (task === null) {
        u.fromUrl = true;
        try { made.closeTask(); } finally { u.fromUrl = false; }
        u.pushed = false;
        return;
      }
      // Forward onto an entry pushed here (or back onto one): the entry before it is the page without it.
      void openFromUrl(task, tab, true);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [openFromUrl, writeUrl]);
  // A task's workspace has its own chat composer in the bottom right corner, where the page's floating "Chat with
  // Cedar" button sits on top of everything. While a workspace is open the page is told, and that button steps
  // aside (HERO_CSS).
  const workspaceOpen = open !== null;
  React.useEffect(() => {
    if (!workspaceOpen) return;
    document.documentElement.setAttribute('data-sr-workspace', '');
    return () => document.documentElement.removeAttribute('data-sr-workspace');
  }, [workspaceOpen]);
  // So is a phone's tray, a sheet at the foot of the window where that button sits.
  const sheetOpen = tray !== null;
  React.useEffect(() => {
    if (!sheetOpen) return;
    document.documentElement.setAttribute('data-sr-sheet', '');
    return () => document.documentElement.removeAttribute('data-sr-sheet');
  }, [sheetOpen]);

  // The journal's data: on load, whenever tasks change anywhere on the page, and every five minutes.
  React.useEffect(() => {
    let cancelled = false;
    fetch('/api/tasks/sunrise')
      .then((r) => r.json())
      .then((json) => {
        if (cancelled) return;
        if (json.success) { setData(json.data as SunriseData); setError(null); }
        else setError(json.error || 'Could not load the horizon');
      })
      .catch(() => { if (!cancelled) setError('Could not load the horizon'); });
    return () => { cancelled = true; };
  }, [taskRefreshCounter, tick]);
  React.useEffect(() => {
    const timer = window.setInterval(() => setTick((n) => n + 1), 5 * 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // OpenClaw's work across tasks: the ground's chip and its tray. Read with the rest, every minute, and every 10 s
  // while the tray is open.
  const worker = useWorkerOverview(tray === 'openclaw', `${taskRefreshCounter}:${tick}`);
  const chip = workerChip(worker.view);
  const loadWorker = worker.load;
  const cards = React.useMemo(() => lateCards(checks), [checks]);
  const chipCount = chip ? chip.count + cards.length : null;
  React.useEffect(() => { engine?.setWorker(chipCount === null ? null : { count: chipCount }); }, [engine, chipCount]);
  // OpenClaw's "did this step take place?" questions, on the steps' own forms in the sky (step-advance-view.ts), and its
  // "looks done" cards on the forms of the tasks they are about (late-check-view.ts). One
  // he just answered leaves its form at once, before OpenClaw's overview is read again.
  const [answered, setAnswered] = React.useState<ReadonlySet<string>>(() => new Set());
  const asks = React.useMemo(() => {
    const all = { ...cardAsks(cards), ...stepAsks(worker.view?.needsYou) };
    for (const [id, ask] of Object.entries(all)) if (answered.has(ask.itemId)) delete all[id];
    return all;
  }, [worker.view, cards, answered]);
  const asksKey = JSON.stringify(asks);
  const asksRef = React.useRef<Record<string, FormAsk>>(asks);
  asksRef.current = asks;
  const answering = React.useRef(new Set<string>());
  // What the sky draws: the journal's data, with those questions, and a move's line only while it still shows.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- asksKey stands for asks, so a new read that says the same lays nothing out again
  const skyData = React.useMemo(() => (data ? { ...data, forms: withStepAsks(data.forms, asks) } : null), [data, asksKey]);

  const loadProposals = React.useCallback(() => {
    fetch('/api/tasks/done-proposals')
      .then((r) => r.json())
      .then((json) => { if (json.success) setProposals(json.records as DoneProposalRecord[]); })
      .catch(() => {});
  }, []);
  React.useEffect(() => { loadProposals(); }, [loadProposals, taskRefreshCounter]);
  // While OpenClaw is answering "done, but when?", check back every few seconds.
  const thinking = proposals.some((p) => p.status === 'thinking');
  React.useEffect(() => {
    if (!thinking) return;
    const timer = window.setInterval(loadProposals, 3000);
    return () => window.clearInterval(timer);
  }, [thinking, loadProposals]);

  // OpenClaw's checks and cards: with the page's data, with every read of its overview, and every 3 s while a check is
  // being answered.
  const loadChecks = React.useCallback(() => {
    fetch('/api/tasks/late-check')
      .then((r) => r.json())
      .then((json) => { if (json.success) setChecks(json.data.records as LateCheckRecord[]); })
      .catch(() => {});
  }, []);
  React.useEffect(() => { loadChecks(); }, [loadChecks, taskRefreshCounter, tick, worker.view]);
  const checking = lateAnyThinking(checks);
  React.useEffect(() => {
    if (!checking) return;
    const timer = window.setInterval(loadChecks, 3000);
    return () => window.clearInterval(timer);
  }, [checking, loadChecks]);
  // Check: ask OpenClaw whether an overdue task still matters. A check it already has (being answered, waiting on
  // him, or failed) is shown instead of starting another. Nothing changes the task until he presses Accept.
  const askCheck = React.useCallback(async (taskId: string) => {
    const had = lateCheckFor(checks, taskId);
    if (had && had.status !== 'accepted') return;
    setCheckAsk((was) => ({ ...was, [taskId]: { starting: true, error: null } }));
    const error = await startLateCheck(taskId);
    setCheckAsk((was) => ({ ...was, [taskId]: { starting: false, error } }));
    loadChecks();
  }, [checks, loadChecks]);
  // Accepted: the receipt shows for a moment, then the sky reloads (the task is done, let go, moved or kept).
  const checkTimer = React.useRef<number | null>(null);
  const onCheckAccepted = React.useCallback(() => {
    if (checkTimer.current) window.clearTimeout(checkTimer.current);
    checkTimer.current = window.setTimeout(() => { checkTimer.current = null; refreshTasks(); }, 2500);
  }, [refreshTasks]);
  React.useEffect(() => () => { if (checkTimer.current) window.clearTimeout(checkTimer.current); }, []);

  const toggleDaily = React.useCallback(async (daily: HorizonDaily) => {
    try {
      // `daily.done` is what it was before the press; say which way so a retry cannot flip it back.
      const json = await post('/api/tasks/today/complete', { taskId: daily.id, listType: daily.listType, date: getCurrentDateISO(), completed: !daily.done });
      if (!json?.success) {
        engineRef.current?.dailyFailed(daily.id);
        engineRef.current?.toast(`${daily.short}: ${json?.error || 'could not be updated'}`);
      }
    } catch {
      engineRef.current?.dailyFailed(daily.id);
      engineRef.current?.toast(`${daily.short} could not be updated: the Journal did not answer`);
    }
    refreshTasks();
  }, [refreshTasks]);
  // The 3D world stands its tasks where Sunrise's rings put them.
  const feedSpace = React.useCallback(() => {
    const layout = engineRef.current?.layoutForSpace();
    if (spaceRef.current && layout && dataRef.current) spaceRef.current.setLayout(layout.spots, dataRef.current.horizon, layout.sectors);
  }, []);
  const hostRef = React.useRef({ toggleDaily, feedSpace });
  hostRef.current = { toggleDaily, feedSpace };
  const chatRef = React.useRef<(taskId: string, threadId: string) => void>(() => {});
  const lateRef = React.useRef<(taskId: string, act: LateAct, at: { left: number; bottom: number }) => void>(() => {});
  const mergeRef = React.useRef<(fromId: string, intoId: string) => void>(() => {});

  const stepInside = React.useCallback(async () => {
    const sky = skyRef.current, made = engineRef.current;
    if (!sky || !made || spaceRef.current) return;
    made.resetView();   // the 3D world takes the sky over at life size
    setSpace('loading');
    try {
      const { DawnSpace: Space } = await import('@/components/horizon/dawn-space');
      if (engineRef.current !== made) return;
      const world = new Space(sky, made.flat);
      spaceRef.current = world;
      // Flying to a task opens it; Escape closes what is open before it leaves the world.
      world.onArrive = (item) => made.openTask(item.id);
      world.onEscape = () => { if (!openRef.current) return false; made.closeTask(); return true; };
      world.onDailyToggle = (id) => {
        const daily = dataRef.current?.horizon.dailies.find((d) => d.id === id);
        if (daily) void hostRef.current.toggleDaily(daily);
      };
      hostRef.current.feedSpace();
      setSpace('on');
      sky.querySelector<HTMLButtonElement>('.hz3d-enter')?.click();
    } catch (err) {
      console.warn('Sunrise 3D unavailable:', err);
      setSpace('off');
      made.toast('The 3D view could not start here');
    }
  }, []);

  // The engine lives for the life of the component. It and the layout programs are loaded on demand, so building
  // them (most of a second) never holds up the page's first paint.
  React.useEffect(() => {
    let disposed = false;
    void import('./engine').then(async ({ SunriseEngine: Engine, loadPrograms }) => {
      const programs = await loadPrograms();
      if (disposed || !skyRef.current) return;
      const made = new Engine(skyRef.current, programs, {
        onOpen: (id, at) => { followOpen(id); startStep.current = at?.step ?? null; setOpen(id); },
        onTray: (kind, track) => { setTray(kind); setTrayTrack(track ?? null); setTrayError(null); },
        onToggleDaily: (daily) => void hostRef.current.toggleDaily(daily),
        onLayout: () => hostRef.current.feedSpace(),
        onChat: (taskId, threadId) => chatRef.current(taskId, threadId),
        onTaskMenu: (taskId, at) => setTaskMenu({ taskId, x: at.right, y: at.bottom }),
        onLate: (taskId, act, at) => lateRef.current(taskId, act, at),
        onMerge: (fromId, intoId) => mergeRef.current(fromId, intoId),
      });
      engineRef.current = made;
      setEngine(made);
    }).catch((err) => { console.error('Sunrise could not start:', err); if (!disposed) setError('Sunrise could not start'); });
    return () => {
      disposed = true;
      spaceRef.current?.destroy();
      spaceRef.current = null;
      setSpace('off');
      engineRef.current?.destroy();
      engineRef.current = null;
      setEngine(null);
    };
  }, []);
  React.useEffect(() => { if (engine && skyData) engine.update(skyData); }, [engine, skyData]);
  // A page loaded on /?task=<id> (a reload, or a link) opens it once the sky has its tasks, and its fonts.
  const urlLoaded = React.useRef(false);
  React.useEffect(() => {
    if (urlLoaded.current || !engine || !data) return;
    urlLoaded.current = true;
    const { task, tab } = parseTaskSearch(window.location.search);
    if (task === null || engineOpen.current !== null) return;
    void (document.fonts?.ready ?? Promise.resolve()).then(() => openFromUrl(task, tab, false));
  }, [engine, data, openFromUrl]);

  const offerUndo = React.useCallback((text: string, run: () => Promise<unknown>) => {
    setUndo({ text, run });
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    undoTimer.current = window.setTimeout(() => setUndo(null), 8000);
  }, []);
  React.useEffect(() => () => { if (undoTimer.current) window.clearTimeout(undoTimer.current); }, []);
  const runUndo = React.useCallback(async () => {
    if (!undo) return;
    setUndo(null);
    await undo.run().catch(() => {});
    refreshTasks();
  }, [undo, refreshTasks]);

  // A yes that marked a step done (in OpenClaw's tray, or on the step's form) is undone the way it was made: a yes that
  // also made the next step is taken back as one move. A refusal (the next step is already done) is said.
  const offerStepUndo = React.useCallback((undo: StepUndo) => {
    offerUndo(undo.said, async () => {
      const json = await post(undo.url, undo.body).catch(() => null);
      if (!json?.success) engineRef.current?.toast(json?.error || 'Undo did not go through. Try again.');
      else if (keptWords(json)) engineRef.current?.toast(`Undone${keptWords(json)}`);
      void loadWorker();
    });
  }, [offerUndo, loadWorker]);
  // A "looks done" card was answered with Done: its Undo takes the whole move back.
  const onCardDone = React.useCallback((short: string, receipt: DoneReceipt | undefined) => {
    if (receipt) offerStepUndo({ url: '/api/tasks/done-at/undo', body: receipt, doneTaskId: receipt.taskId, said: `Done: ${short.replace(/[.…]+$/, '')}.` });
    refreshTasks();
  }, [offerStepUndo, refreshTasks]);
  // His answer to OpenClaw's question on a step's form: the same answer the tray sends.
  const answerStep = React.useCallback(async (taskId: string, yes: boolean) => {
    const ask = asksRef.current[taskId];
    if (!ask || answering.current.has(ask.itemId)) return;   // a second press before the form is drawn again
    answering.current.add(ask.itemId);
    setAnswered((was) => new Set(was).add(ask.itemId));
    const json = await (ask.card
      ? post('/api/tasks/late-check', { action: yes ? 'accept' : 'decline', id: ask.itemId })
      : post('/api/tasks/work/answer', { taskId: ask.workId, itemId: ask.itemId, decision: yes ? 'approve' : 'decline' })).catch(() => null);
    answering.current.delete(ask.itemId);
    if (!json?.success) {
      setAnswered((was) => { const next = new Set(was); next.delete(ask.itemId); return next; });
      engineRef.current?.toast(json?.error || 'That did not save. Try again.');
      void loadWorker();
      return;
    }
    if (ask.card && yes) { onCardDone(json.record?.short ?? 'the task', json.undo); return; }
    const undo = yes ? stepUndoOf(ask.workId, json.data, ask.next) : null;
    if (undo) offerStepUndo(undo);
    else engineRef.current?.toast(yes ? 'Marked done' : 'Noted · it stays open');
    void loadWorker();
    refreshTasks();
  }, [offerStepUndo, onCardDone, refreshTasks, loadWorker]);
  // The Undo on what OpenClaw or an employer's email finished: it opens again, and the step it led to goes.
  const undoMove = React.useCallback(async (moved: FormMoved | undefined) => {
    if (!moved) return;
    const undo = undoOfMove(moved);
    const json = await post(undo.url, undo.body).catch(() => null);
    engineRef.current?.toast(json?.success ? `${undo.said}${keptWords(json)}` : json?.error || 'Undo did not go through. Try again.');
    refreshTasks();
  }, [refreshTasks]);

  const onDone = React.useCallback((short: string) => (receipt: DoneReceipt, label: string) => {
    offerUndo(`Done: ${short.replace(/[.…]+$/, '')} · ${label}.`, () => post('/api/tasks/done-at/undo', receipt));
    engineRef.current?.closeTray();
    refreshTasks();
  }, [offerUndo, refreshTasks]);

  // Let go: no longer worth doing. Not a completion. Asks why first; the reason is required.
  const letGo = React.useCallback(async (reason: string): Promise<string | void> => {
    if (!letGoAsk) return;
    const { id: taskId, listType, short, stay } = letGoAsk;
    const json = await post('/api/tasks/let-go', { taskId, listType, reason }).catch(() => null);
    if (!json?.success) return json?.error || 'Could not let the task go.';
    setLetGoAsk(null);
    engineRef.current?.closeTray();
    if (!stay) engineRef.current?.closeTask();
    offerUndo(`Let go of ${short.replace(/[.…]+$/, '')}.`, () => post('/api/tasks/let-go/restore', { taskId }));
    refreshTasks();
  }, [letGoAsk, offerUndo, refreshTasks]);

  // Merging: one task dragged onto another in the sky. He is asked first, and may leave OpenClaw a note; the task
  // dropped on stays (unless he swaps them), and OpenClaw makes one task of the two afterwards.
  mergeRef.current = (fromId, intoId) => {
    const h = dataRef.current?.horizon;
    if (!h) return;
    const named = [...h.items, ...h.holds, ...h.further, ...h.stale, ...h.waiting ?? [], ...dataRef.current?.far?.tasks ?? []];
    const side = (id: string): MergeSide | null => {
      const found = named.find((item) => item.id === id);
      return found ? { id, title: found.title || found.short } : null;
    };
    const from = side(fromId), into = side(intoId);
    if (from && into) setMergeAsk({ from, into });
  };
  const merge = React.useCallback(async (fromId: string, intoId: string, note: string): Promise<string | void> => {
    const json = await post('/api/tasks/merge', { fromId, intoId, note }).catch(() => null);
    if (!json?.success) return json?.error || 'Could not merge the tasks.';
    const kept = [mergeAsk?.from, mergeAsk?.into].find((task) => task?.id === intoId)?.title ?? 'the other task';
    setMergeAsk(null);
    engineRef.current?.closeTray();
    offerUndo(`Merged into ${kept.replace(/[.…]+$/, '')}.${json.data?.combining ? ' OpenClaw is making one task of the two.' : ''}`,
      () => post('/api/tasks/merge', { action: 'undo', mergeId: json.data?.mergeId }));
    refreshTasks();
  }, [mergeAsk, offerUndo, refreshTasks]);

  // OpenClaw's request to repurpose a slice, answered from its chip on the far side's ground.
  const request = data?.far?.request?.status === 'open' ? data.far.request : null;
  const answerSlice = React.useCallback(async (id: string, name: string, accept: boolean) => {
    setSliceBusy(true);
    setTrayError(null);
    const json = await post('/api/tasks/far/slice-request', { id, accept }).catch(() => null);
    setSliceBusy(false);
    if (!json?.success) { setTrayError(json?.error || 'That did not save. Try again.'); return; }
    engineRef.current?.closeTray();
    engineRef.current?.toast(accept ? `Accepted: the slice is ${name} now.` : 'Declined: the slice stays as it is.');
    refreshTasks();
  }, [refreshTasks]);

  const horizon = data?.horizon ?? null;
  const openTask = (id: string) => engineRef.current?.openTask(id);
  // Opens a task on one tab (a phone's Brief, a wide screen's brief column), and the address says so.
  const openTaskOn = (id: string, tab: TaskTab) => {
    const made = engineRef.current;
    if (!made) return;
    const u = urlState.current;
    const shown = parseTaskSearch(window.location.search).task;
    u.fromUrl = true;
    startTab.current = tab;
    try { made.openTask(id); } finally { u.fromUrl = false; }
    if (engineOpen.current !== id) return;
    if (shown !== null) writeUrl(id, tab, false);
    else { writeUrl(id, tab, true); u.pushed = true; }
  };
  // The bubble under a task: its workspace opens on the chat that waits on him.
  const openChat = (id: string, threadId: string) => {
    startThread.current = threadId;
    openTaskOn(id, 'chat');
    if (engineOpen.current !== id) startThread.current = null;
  };
  chatRef.current = openChat;
  // An overdue task's form in the sky: Let go asks why, Done asks when, Check asks OpenClaw whether it still matters
  // (the same three the Overdue list offers).
  lateRef.current = (taskId, act, at) => {
    if (act === 'step-yes' || act === 'step-no') { setTaskMenu(null); setLateMenu(null); void answerStep(taskId, act === 'step-yes'); return; }
    if (act === 'undo-move') { setTaskMenu(null); void undoMove(dataRef.current?.forms[taskId]?.moved); return; }
    const hold = horizon?.holds.find((h) => h.id === taskId);
    if (!hold) return;
    setTaskMenu(null);
    if (act === 'letgo') { setLateMenu(null); setLetGoAsk({ id: hold.id, listType: hold.listType, short: hold.short, title: hold.title }); return; }
    setLateMenu({ taskId, x: at.left, y: at.bottom, mode: act });
    if (act === 'check') void askCheck(taskId);
  };
  const markUnread = async (taskId: string, threadId: string) => {
    // A step of a job keeps its chats in the job's workspace.
    const json = await post('/api/tasks/brief-chat', { action: 'unread', taskId: data?.threads?.[taskId] ?? taskId, threadId }).catch(() => null);
    if (!json?.success) { setTaskMenu((was) => (was ? { ...was, error: json?.error || 'That did not save. Try again.' } : was)); return; }
    setTaskMenu(null);
    refreshTasks();
  };
  // The menu closes on Escape, on a press anywhere else, and when the sky moves under it.
  React.useEffect(() => {
    if (!taskMenu) return;
    const away = (event: Event) => { if (!(event.target instanceof Element && event.target.closest('.sr-menu'))) setTaskMenu(null); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); setTaskMenu(null); } };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('wheel', away, { passive: true });
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('wheel', away);
      window.removeEventListener('keydown', key, true);
    };
  }, [taskMenu]);
  React.useEffect(() => {
    if (!lateMenu) return;
    const away = (event: Event) => { if (!(event.target instanceof Element && event.target.closest('.sr-late'))) setLateMenu(null); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); setLateMenu(null); } };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [lateMenu]);
  const lateHold = lateMenu && horizon ? horizon.holds.find((h) => h.id === lateMenu.taskId) ?? null : null;
  // A task's check as LateCheck draws it, and whether Check is offered (not while one is open, nor while he is asked whether it took place).
  const checkOf = (taskId: string) => lateCheckFor(checks, taskId);
  const lateCheckView = (taskId: string) => {
    const record = checkOf(taskId), ask = checkAsk[taskId];
    if (!record && !ask?.starting && !ask?.error) return null;
    return (
      <LateCheck record={record} starting={ask?.starting} startError={record ? null : ask?.error ?? null}
        onChanged={loadChecks} onAccepted={(done, undo) => (done.card ? onCardDone(done.short, undo) : onCheckAccepted())} />
    );
  };
  const canCheck = (taskId: string) => {
    const record = checkOf(taskId);
    return !asks[taskId] && !checkAsk[taskId]?.starting && (!record || record.status === 'accepted');
  };
  // Overdue tasks whose check waits on him: counted on the Overdue chip and listed first. They stay red.
  const checkedIds = horizon ? lateCheckedIds(checks, [...horizon.holds, ...horizon.stale].map((h) => h.id)) : new Set<string>();
  const checkedCount = checkedIds.size;
  React.useEffect(() => { engine?.setLateChecked(checkedCount); }, [engine, checkedCount]);
  const menuTalk = taskMenu && data ? data.forms[taskMenu.taskId]?.talk ?? null : null;
  const section = tray === 'track' ? horizon?.wantTracks.find((t) => t.name === trayTrack) : undefined;
  const sectionWants = section ? horizon?.wantsBySection[section.name] ?? [] : [];

  // The far side's slices by key, and the tasks OpenClaw added that he has not approved, best first.
  const sliceName = (key: string) => data?.far?.slices.find((slice) => slice.key === key)?.name || 'Not placed yet';
  const theirsTasks = data?.far?.tasks.filter((t) => t.theirs) ?? [];
  const trayBody = !horizon || !data || !tray ? null : tray === 'openclaw' ? (
    // A job's thread opens as the job's workspace, on its Overview.
    <OpenClawTray worker={worker} onOpenTask={(id) => (id.startsWith('job-') ? openTask(id) : openTaskOn(id, 'brief'))}
      onStepDone={(undo) => { offerStepUndo(undo); refreshTasks(); }}
      threadChats={data.threadChats} onOpenChats={(id) => openTaskOn(id, 'chat')}
      moves={data.moves} onUndoMove={undoMove} cards={cards.map((card) => ({ taskId: card.taskId, title: card.title, view: lateCheckView(card.taskId) }))} />
  ) : tray === 'holds' ? (
    <>
      <p className="sr-t">Overdue</p>
      <p className="sr-s">Done, but when? Or let it go. Check asks OpenClaw whether it still matters.</p>
      {proposedFirst(horizon.holds, checkedIds).map((h) => (
        <div key={h.id} className="sr-hold hz-row-b" data-checked={checkedIds.has(h.id) ? '' : undefined}>
          <DoneTray
            target={{ id: h.id, listType: h.listType, short: h.short, title: h.title, due: h.due, implied: h.implied, left: h.left }}
            record={proposals.find((p) => p.taskId === h.id) ?? null}
            onLetGo={() => setLetGoAsk({ id: h.id, listType: h.listType, short: h.short, title: h.title })}
            onDone={onDone(h.short)}
            onChanged={loadProposals}
          />
          {lateCheckView(h.id)}
          <div className="sr-lc-row">
            <button type="button" className="sr-b sr-open" onClick={() => openTask(h.id)}>Open it</button>
            {canCheck(h.id) && (
              <button type="button" className="sr-b sr-open sr-lc-check" title="Ask OpenClaw whether this still matters" onClick={() => void askCheck(h.id)}>Check</button>
            )}
          </div>
        </div>
      ))}
      {horizon.stale.length > 0 && (
        <>
          <p className="sr-sub">Overdue longer{horizon.holds.length > 0 ? '' : ', nothing recent'} · {horizon.stale.length}</p>
          {proposedFirst(horizon.stale, checkedIds).map((h) => (
            <React.Fragment key={h.id}>
              <div className="sr-old" data-checked={checkedIds.has(h.id) ? '' : undefined}>
                <button type="button" className="sr-oldt" title={h.title} onClick={() => openTask(h.id)}>{h.short}</button>
                <small>{h.left}</small>
                {canCheck(h.id) && (
                  <button type="button" className="sr-b sr-lc-check" title="Ask OpenClaw whether this still matters" onClick={() => void askCheck(h.id)}>Check</button>
                )}
                <button type="button" className="sr-b" onClick={() => setLetGoAsk({ id: h.id, listType: h.listType, short: h.short, title: h.title })}>Let go</button>
              </div>
              {lateCheckView(h.id)}
            </React.Fragment>
          ))}
        </>
      )}
    </>
  ) : tray === 'theirs' ? (
    // What OpenClaw added on its own and he has not approved: open one to approve it, or let it go.
    <>
      <p className="sr-t">From OpenClaw</p>
      <p className="sr-s">{theirsTasks.length === 0 ? 'Nothing waits for your approval.' : 'Tasks OpenClaw added that you have not approved. Open one to approve it or let it go.'}</p>
      <div className="sr-cards">
        {theirsTasks.map((t) => (
          <button key={t.id} type="button" className="sr-card" title={t.title} onClick={() => openTask(t.id)}>
            <small>{sliceName(t.slice)}{t.placed ? '' : ' · not placed yet'}</small>
            <b>{t.title || t.short}</b>
            {t.why && <span>{t.why}</span>}
          </button>
        ))}
      </div>
    </>
  ) : tray === 'slice' ? (
    // OpenClaw asks to repurpose one of the slices: what it would be called, what would go there, and why.
    request ? (
      <>
        <p className="sr-t">A new slice?</p>
        <p className="sr-ask">
          OpenClaw asks to turn {data.far?.slices.some((slice) => slice.key === request.sliceKey && slice.name.trim() !== '')
            ? <b>{sliceName(request.sliceKey)}</b> : 'an empty slice'} into <b>{request.name}</b>.
        </p>
        {request.about && <p className="sr-about">{request.about}</p>}
        {request.why && <p className="sr-why">{request.why}</p>}
        <div className="sr-row">
          <button type="button" className="sr-b sr-yes" disabled={sliceBusy} onClick={() => void answerSlice(request.id, request.name, true)}>Accept</button>
          <button type="button" className="sr-b" disabled={sliceBusy} onClick={() => void answerSlice(request.id, request.name, false)}>Decline</button>
        </div>
        {trayError && <p className="sr-err" role="alert">{trayError}</p>}
      </>
    ) : (
      <p className="sr-s">OpenClaw&apos;s request was answered.</p>
    )
  ) : tray === 'track' ? (
    // A section under the sun: every open task in it, in his queue's order. Press one to open it.
    <>
      <p className="sr-t">{section?.name ?? trayTrack}</p>
      {!section || section.open === 0 ? (
        <p className="sr-s">
          {section?.about ? `${section.about} ` : ''}Nothing here yet. Start a want-to-do task with <code>[{section?.name ?? trayTrack}]</code>, or list a project for {section?.name ?? trayTrack} in <code>tasks/want-tracks.json</code>.
        </p>
      ) : (
        <>
          <p className="sr-s">{section.about ? `${section.about} ` : ''}{sectionWants.length < section.open ? `The first ${sectionWants.length} of ${section.open} open, in your queue's order.` : `${section.open} open, in your queue's order.`}</p>
          <div className="sr-cards">
            {sectionWants.map((w, index) => (
              <button key={w.id} type="button" className="sr-card sr-want" title={w.title} onClick={() => openTask(w.id)}>
                <small>{index + 1}</small>
                <b>{w.title.replace(/^\s*\[[^\]]*\]\s*/, '') || w.short}</b>
              </button>
            ))}
          </div>
        </>
      )}
    </>
  ) : tray === 'today' ? (
    <>
      <p className="sr-t">Today</p>
      <ul className="sr-list">
        {data.today.map((row) => <li key={row.id} className={row.completed ? 'did' : undefined}>{row.short}</li>)}
      </ul>
    </>
  ) : (
    <>
      <p className="sr-t">Dailies</p>
      {horizon.dailies.map((d) => (
        <div key={d.id} className="sr-dailyrow">
          <label className={`daily${d.done ? ' did' : ''}`}>
            <input type="checkbox" checked={d.done} onChange={() => void toggleDaily(d)} /> <span>{d.short}</span>
          </label>
          <button type="button" className="sr-b" title={`Open the workspace of ${d.short}`} onClick={() => openTask(d.id)}>Open</button>
        </div>
      ))}
    </>
  );

  // The workspace an opened task shows, settled when it opens: a step of an adopted job's thread opens as the job's
  // workspace, on that step's tab. It is the pane's key, so finishing that step does not draw the pane again; the
  // engine keeps the step's own id (its form grows into the pane, and the address and "started" name the step).
  const paneOf = React.useRef<{ open: string; id: string } | null>(null);
  if (open === null) paneOf.current = null;
  else if (data && paneOf.current?.open !== open) paneOf.current = { open, id: data.threads?.[open] ?? open };
  const paneId = paneOf.current?.id ?? open;
  // A daily opens to its own kind of workspace: done for today, never let go or dated.
  const openDaily = open ? data?.horizon.dailies.find((d) => d.id === open) ?? null : null;

  // A "done, but when?" conversation whose task is no longer overdue on the ground still needs an answer.
  const waiting = horizon ? proposals.filter((p) => !horizon.holds.some((h) => h.id === p.taskId)) : [];

  return (
    <section className={`sr-hero ${serif.variable}`} aria-label="Sunrise: your tasks by how soon they are due">
      <style dangerouslySetInnerHTML={{ __html: SUNRISE_CSS + GLANCE_CSS + SPACE_CSS + DONE_CSS + BRIEF_CSS + CHAT_CSS + PANE_CSS + OPENCLAW_TRAY_CSS + HERO_CSS + LATE_CHECK_CSS + EXPERIMENTS_CSS + PRACTICE_CSS }} />
      <div
        ref={skyRef}
        className="sr-sky"
        tabIndex={0}
        aria-label="Your tasks on rings by how soon they are due. Press a task to open it. Escape closes."
      />
      {taskMenu && menuTalk && (
        <div className="sr-menu" role="menu" aria-label="Chats about this task"
          style={{ left: Math.max(8, Math.min(taskMenu.x - 12, (typeof window === 'undefined' ? 0 : window.innerWidth) - 268)), top: taskMenu.y + 6 }}>
          <div className="sr-menu-h">Mark unread</div>
          {menuTalk.threads.map((t) => (
            <button key={t.id} type="button" role="menuitem" disabled={t.waiting} onClick={() => void markUnread(taskMenu.taskId, t.id)}
              title={t.waiting ? 'This chat already waits on you' : 'It waits on you again until you open it'}>
              <i className={t.waiting ? 'on' : undefined} aria-hidden="true" /><span>{t.title}</span>{t.waiting && <em>unread</em>}
            </button>
          ))}
          {taskMenu.error && <p role="alert">{taskMenu.error}</p>}
          <button type="button" role="menuitem" className="open" onClick={() => { const id = taskMenu.taskId; setTaskMenu(null); openTaskOn(id, 'chat'); }}>Open its chats ›</button>
        </div>
      )}
      {lateMenu && lateHold && lateMenu.mode === 'check' && (
        <div className="sr-late" role="dialog" aria-label={`OpenClaw’s check: ${lateHold.short}`}
          style={{ left: Math.max(8, Math.min(lateMenu.x - 14, (typeof window === 'undefined' ? 0 : window.innerWidth) - 468)), top: lateMenu.y + 8 }}>
          <p className="sr-lc-t" title={lateHold.title}>Check · {lateHold.short}{lateHold.left ? ` · ${lateHold.left}` : ''}</p>
          {lateCheckView(lateHold.id) ?? <div className="sr-lc"><span className="sr-lc-done" role="status">No check open: the task stays as it is.</span></div>}
        </div>
      )}
      {lateMenu && lateHold && lateMenu.mode === 'done' && (
        <div className="sr-late" role="dialog" aria-label={`Done: ${lateHold.short}`}
          style={{ left: Math.max(8, Math.min(lateMenu.x - 14, (typeof window === 'undefined' ? 0 : window.innerWidth) - 468)), top: lateMenu.y + 8 }}>
          <DoneTray
            key={lateHold.id}
            startOpen
            target={{ id: lateHold.id, listType: lateHold.listType, short: lateHold.short, title: lateHold.title, due: lateHold.due, implied: lateHold.implied, left: lateHold.left }}
            record={proposals.find((p) => p.taskId === lateHold.id) ?? null}
            onLetGo={() => { setLateMenu(null); setLetGoAsk({ id: lateHold.id, listType: lateHold.listType, short: lateHold.short, title: lateHold.title }); }}
            onDone={(receipt, label) => { setLateMenu(null); onDone(lateHold.short)(receipt, label); }}
            onChanged={loadProposals}
          />
        </div>
      )}
      {!engine && <div className="sr-loading">{error || 'Loading your horizon…'}</div>}
      {engine && error && !data && <div className="sr-loading">{error}</div>}
      {engine && createPortal(<div onClick={(e) => e.stopPropagation()}><QuickCaptureInput variant="inline" /></div>, engine.slots.cap)}
      {engine && trayBody && createPortal(
        <>
          {/* Drawn only on a phone, where the tray is a sheet (sunrise-css). */}
          <button type="button" className="sr-x" aria-label="Close" onClick={() => engineRef.current?.closeTray()}>✕</button>
          {trayBody}
        </>,
        engine.slots.tray,
      )}
      {engine && open && data && openDaily && createPortal(
        <DailyWorkspace
          key={open}
          daily={openDaily}
          data={data}
          onClose={() => engineRef.current?.closeTask()}
          onGoto={openTask}
          onChanged={refreshTasks}
          onLetGo={(target) => setLetGoAsk(target)}
          onUndo={offerUndo}
          startTab={startTab.current ?? undefined}
          startThread={startThread.current ?? undefined}
          onTab={followTab}
        />,
        engine.slots.pane,
      )}
      {engine && open && data && !openDaily && createPortal(
        <TaskPane
          key={paneId ?? open}
          taskId={paneId ?? open}
          step={paneId && paneId !== open ? open : undefined}
          data={data}
          onClose={() => engineRef.current?.closeTask()}
          onGoto={openTask}
          onChanged={refreshTasks}
          onLetGo={(target) => setLetGoAsk(target)}
          onUndo={offerUndo}
          startTab={startTab.current ?? undefined}
          startThread={startThread.current ?? undefined}
          startStep={startStep.current ?? undefined}
          onTab={followTab}
        />,
        engine.slots.pane,
      )}
      {engine && data && space !== 'on' && (
        <button type="button" className="sr-enter3d" disabled={space === 'loading'} onClick={() => void stepInside()}>
          <i />{space === 'loading' ? 'Opening the 3D view…' : 'Step inside · explore in 3D'}
        </button>
      )}
      {undo && <span className="sr-undo" role="status">{undo.text}<button type="button" onClick={() => void runUndo()}>Undo</button></span>}
      {waiting.length > 0 && (
        <div className="hz-ground hz-keep" style={{ background: '#17120f', padding: '10px 16px', display: 'grid', gap: 8 }}>
          <div className="hz-row hz-row-b" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            {waiting.map((p) => (
              <DoneTray
                key={p.id}
                target={{ id: p.taskId, listType: p.listType, short: p.short, title: p.title, due: p.due, implied: p.dueIsImplied }}
                record={p}
                onDone={onDone(p.short)}
                onChanged={loadProposals}
              />
            ))}
          </div>
        </div>
      )}
      <div style={{ position: 'relative', zIndex: 70 }}>
        <LetGoReasonModal taskText={letGoAsk?.title ?? null} onCancel={() => setLetGoAsk(null)} onConfirm={letGo} />
        <MergeTasksModal ask={mergeAsk} onCancel={() => setMergeAsk(null)} onConfirm={merge} />
      </div>
    </section>
  );
}
