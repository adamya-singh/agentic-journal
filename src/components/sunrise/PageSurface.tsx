'use client';

// A page OpenClaw made for him (an .html file of the task's work, lib/task-page.ts), run in its tab: a practice
// exam he takes, a quiz, a calculator. The page is not trusted, so it runs two frames deep: a frame of the
// Journal's own with no script (pageShell), whose policy lets the page load from its address and go nowhere else,
// and inside it the page, sandboxed to an opaque origin that cannot reach the Journal or send anything out. The
// page talks to this tab alone, by postMessage (window.journal): what he fills in is read when the tab opens and
// saved as he works (/api/tasks/files/state), the Journal's theme follows him, and a button of the page can put a
// question in the chat's message box (never send it). When OpenClaw writes his state from a chat (marks on an
// exam), the page hears of it within the file's next look (every few seconds).
// What the page tells of what he does (journal.tell) is gathered here and posted together (/api/tasks/files/events);
// a press can ask OpenClaw for an answer streamed into the page (journal.live): asked here, read as it arrives
// (/api/tasks/files/live) and handed on once per frame; the arrangement of its boxes is kept beside his state.
import React from 'react';
import type { FileBlock } from '@/lib/shapes/work';
import { fileUrl, type FileMeta } from '@/lib/task-files';
import { pageShell, readPageMessage, type PageTheme } from '@/lib/task-page';
import { PAGE_LIVE_PER_MINUTE, PAGE_LIVE_RUNNING_MAX, readSse, type PageEventIn, type PageLayout } from '@/lib/task-page-live';

export const PAGE_SURFACE_CSS = `
.srf-frame{flex:1;min-height:0;position:relative;overflow:hidden;background:#fffefb}
.srf-frame>iframe{position:absolute;left:0;top:0;border:0;display:block;background:transparent;transform-origin:0 0}
.srf-frame:fullscreen{width:100vw;height:100vh}
.srf-win .srf-unsaved{position:absolute;left:50%;bottom:12px;z-index:1;transform:translateX(-50%);max-width:calc(100% - 24px);padding:7px 14px;border-radius:999px;background:#b3261e;color:#fff;font:500 12.5px/1.35 var(--sans);text-align:center;box-shadow:0 8px 22px -10px rgba(0,0,0,.6)}
`;

/** How long his changes wait before they are saved together. */
const SAVE_AFTER_MS = 400;
/** Bodies under this go with keepalive when the tab closes (browsers allow 64 KB). */
const KEEPALIVE_MAX = 60_000;
/** What the page tells is posted after this long without a new event, or at this many. */
const TELL_QUIET_MS = 800;
const TELL_BATCH = 40;
/** Events kept for a later try when the Journal could not take them. */
const TELL_KEPT_MAX = 400;
/** How long a live request waits for his last events and state to be saved first. */
const EVENTS_FIRST_MAX_MS = 1500;

const themeNow = (): PageTheme => (typeof document !== 'undefined' && document.documentElement.classList.contains('dark') ? 'dark' : 'light');

/** The Journal's theme as it is now (ThemeProvider sets `dark` on the root), following his switches. */
function useJournalTheme(): PageTheme {
  const [theme, setTheme] = React.useState<PageTheme>(themeNow);
  React.useEffect(() => {
    const watch = new MutationObserver(() => setTheme(themeNow()));
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => watch.disconnect();
  }, []);
  return theme;
}

interface Saved { value: unknown; rev: number; layout: PageLayout | null }
interface LiveRun { stop: AbortController; pending: string; frame: number }

/**
 * The page, fenced, filling the tab. `show` is what goes full screen. `zoom` is the tab's zoom: the page is laid out
 * as if the tab were that much smaller or bigger, as a browser's zoom does. `onAsk` puts text in the chat's box.
 */
export function PageView({ taskId, block, meta, zoom, show, onAsk }: {
  taskId: string; block: FileBlock; meta: FileMeta; zoom: number; show: React.RefObject<HTMLDivElement | null>; onAsk: (text: string) => void;
}) {
  const theme = useJournalTheme();
  const shell = React.useRef<HTMLIFrameElement>(null);
  const stateUrl = `/api/tasks/files/state?id=${encodeURIComponent(taskId)}&block=${encodeURIComponent(block.id)}`;

  // The page's address carries the file's version, so a file OpenClaw writes again is loaded again; and the theme
  // it opens in (later switches reach it by message, with no reload).
  const themeRef = React.useRef(theme);
  themeRef.current = theme;
  const srcDoc = React.useMemo(() => {
    const src = `${fileUrl(taskId, block.id, { raw: true, v: meta.mtime })}&theme=${themeRef.current}`;
    return pageShell(src, window.location.origin, meta.name);
  }, [taskId, block.id, meta.mtime, meta.name]);

  // ---- Talking to the page.
  const pageWindow = React.useCallback((): Window | null => shell.current?.contentWindow?.[0] ?? null, []);
  const tell = React.useCallback((message: Record<string, unknown>) => {
    try { pageWindow()?.postMessage({ ...message, aj: 'journal' }, '*'); } catch { /* the page is going */ }
  }, [pageWindow]);

  // What he filled in: as saved, and what is waiting to be saved.
  const saved = React.useRef<Saved | null>(null);
  const pending = React.useRef<{ value: unknown; waiting: number[] } | null>(null);
  const saving = React.useRef(false);
  const timer = React.useRef<number | undefined>(undefined);
  const said = React.useRef<{ hello: boolean; asks: number[] }>({ hello: false, asks: [] });
  const [unsaved, setUnsaved] = React.useState<string | null>(null);
  const current = React.useCallback(() => (pending.current ? pending.current.value : saved.current?.value ?? null), []);

  // A new version of the file is a new page: what the old one was still waiting for is not its business (its
  // request numbers start again). His changes still waiting are saved, and the new page is handed them.
  React.useEffect(() => {
    if (pending.current) pending.current.waiting = [];
    said.current = { hello: false, asks: [] };
  }, [srcDoc]);

  /** Answers what the page asked before his state was read. */
  const answerWaiting = React.useCallback(() => {
    if (said.current.hello) tell({ type: 'ready', theme: themeRef.current, state: current(), layout: saved.current?.layout ?? null });
    for (const id of said.current.asks) tell({ type: 'reply', id, ok: true, value: current() });
    said.current = { hello: false, asks: [] };
  }, [tell, current]);

  const flush = React.useCallback(async (leaving = false) => {
    window.clearTimeout(timer.current);
    const out = pending.current;
    if (!out || (saving.current && !leaving)) return;
    pending.current = null;
    saving.current = true;
    const body = JSON.stringify({ value: out.value });
    try {
      const res = await fetch(stateUrl, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body, keepalive: leaving && body.length < KEEPALIVE_MAX });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) throw new Error(typeof json?.error === 'string' ? json.error : 'The Journal could not save it.');
      saved.current = { value: out.value, rev: json.data.rev, layout: saved.current?.layout ?? null };
      setUnsaved(null);
      for (const id of out.waiting) tell({ type: 'reply', id, ok: true });
    } catch (error) {
      const why = error instanceof Error ? error.message : 'The Journal could not save it.';
      // Kept to go with his next change, unless a newer one is already waiting.
      if (!pending.current) pending.current = { value: out.value, waiting: [] };
      setUnsaved(why);
      for (const id of out.waiting) tell({ type: 'reply', id, ok: false, error: why });
    } finally {
      saving.current = false;
      if (pending.current?.waiting.length && !leaving) timer.current = window.setTimeout(() => void flush(), SAVE_AFTER_MS);
    }
  }, [stateUrl, tell]);

  // His state is read once the tab opens (and again when OpenClaw wrote it, below).
  React.useEffect(() => {
    let cancelled = false;
    saved.current = null;
    fetch(stateUrl).then((res) => res.json()).then((json) => {
      if (cancelled) return;
      saved.current = json?.success ? { value: json.data.value ?? null, rev: json.data.rev ?? 0, layout: json.data.layout ?? null } : { value: null, rev: 0, layout: null };
      answerWaiting();
    }).catch(() => {
      if (cancelled) return;
      saved.current = { value: null, rev: 0, layout: null };
      answerWaiting();
    });
    return () => { cancelled = true; };
  }, [stateUrl, answerWaiting]);

  // ---- What he does on the page (journal.tell): gathered, and posted together once the page is quiet.
  const told = React.useRef<Array<PageEventIn & { at: string }>>([]);
  const tellTimer = React.useRef<number | undefined>(undefined);
  const postEvents = React.useCallback((leaving = false): Promise<unknown> => {
    window.clearTimeout(tellTimer.current);
    const events = told.current.splice(0, 100);
    if (!events.length) return Promise.resolve();
    const body = JSON.stringify({ id: taskId, block: block.id, events });
    const posted = fetch('/api/tasks/files/events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: leaving && body.length < KEEPALIVE_MAX })
      .then((res) => { if (!res.ok) throw new Error(String(res.status)); })
      .catch(() => {
        // Tried again with the next ones (the oldest go first when too many wait).
        if (leaving) return;
        told.current = [...events, ...told.current].slice(-TELL_KEPT_MAX);
        tellTimer.current = window.setTimeout(() => postEvents(), 5000);
      });
    return told.current.length ? Promise.all([posted, postEvents(leaving)]) : posted;
  }, [taskId, block.id]);

  // ---- How he left the boxes: kept beside his state, the latest one first when several wait.
  const layoutOut = React.useRef<{ layout: PageLayout | null } | null>(null);
  const layoutSaving = React.useRef(false);
  const saveLayout = React.useCallback(async (leaving = false) => {
    const out = layoutOut.current;
    if (!out || (layoutSaving.current && !leaving)) return;
    layoutOut.current = null;
    layoutSaving.current = true;
    const body = JSON.stringify(out);
    try {
      const res = await fetch(`${stateUrl}&part=layout`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body, keepalive: leaving && body.length < KEEPALIVE_MAX });
      if (!res.ok) throw new Error(String(res.status));
      if (saved.current) saved.current = { ...saved.current, layout: out.layout };
    } catch {
      layoutOut.current ??= out;
    } finally {
      layoutSaving.current = false;
      if (layoutOut.current && !leaving) void saveLayout();
    }
  }, [stateUrl]);

  // (The latest flush, for the live requests and for leaving.)
  const flushRef = React.useRef(flush);
  flushRef.current = flush;

  // ---- Live answers (journal.live): asked on his press, read as they come, handed to the page once per frame.
  const runs = React.useRef(new Map<number, LiveRun>());
  const starts = React.useRef<number[]>([]);
  const stopAll = React.useCallback(() => {
    for (const run of runs.current.values()) { run.stop.abort(); if (run.frame) cancelAnimationFrame(run.frame); }
    runs.current.clear();
  }, []);
  // A new version of the file is a new page: what the old one asked for is stopped. So is all of it when the tab closes.
  React.useEffect(() => stopAll, [srcDoc, stopAll]);

  const startLive = React.useCallback((id: number, ask: string, about: unknown) => {
    const refuse = (error: string) => tell({ type: 'live', id, error });
    // Only on his press: the page cannot ask OpenClaw for anything by itself. (A press in the page counts here too.)
    const activation = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
    if (activation && !activation.isActive) { refuse('journal.live only runs on a press.'); return; }
    if (runs.current.has(id)) return;
    if (runs.current.size >= PAGE_LIVE_RUNNING_MAX) { refuse(`journal.live: ${PAGE_LIVE_RUNNING_MAX} answers are already being written on this page. Wait for one.`); return; }
    const now = Date.now();
    starts.current = starts.current.filter((at) => now - at < 60_000);
    if (starts.current.length >= PAGE_LIVE_PER_MINUTE) { refuse(`journal.live: at most ${PAGE_LIVE_PER_MINUTE} a minute on a page.`); return; }
    starts.current.push(now);
    const run: LiveRun = { stop: new AbortController(), pending: '', frame: 0 };
    runs.current.set(id, run);
    tell({ type: 'live', id, status: 'sent' });
    // The text that came since the last frame goes to the page together, once per frame.
    const handOn = () => { run.frame = 0; if (run.pending) { tell({ type: 'live', id, delta: run.pending }); run.pending = ''; } };
    const finish = (message: Record<string, unknown>) => {
      if (runs.current.get(id) !== run) return;
      if (run.frame) cancelAnimationFrame(run.frame);
      handOn();
      runs.current.delete(id);
      tell({ type: 'live', id, ...message });
    };
    void (async () => {
      try {
        // What he just did (the wrong pick the press is about) is posted first, so the turn is told of it; a slow
        // post does not hold the answer up for long.
        await Promise.race([Promise.all([flushRef.current(), postEvents()]), new Promise((resolve) => window.setTimeout(resolve, EVENTS_FIRST_MAX_MS))]);
        if (run.stop.signal.aborted) return;
        const res = await fetch('/api/tasks/files/live', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: run.stop.signal,
          body: JSON.stringify({ id: taskId, block: block.id, ask, about }),
        });
        if (!res.ok || !res.body) {
          const json = await res.json().catch(() => null);
          finish({ error: typeof json?.error === 'string' ? json.error : 'The Journal could not ask OpenClaw.' });
          return;
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          const read = readSse(buffer + decoder.decode(value, { stream: true }));
          buffer = read.rest;
          for (const event of read.events) {
            if (event.event === 'delta') {
              run.pending += event.text;
              if (!run.frame) run.frame = requestAnimationFrame(handOn);
            } else if (event.event === 'status') {
              handOn();
              tell({ type: 'live', id, status: event.phase, ...(event.ahead !== undefined ? { ahead: event.ahead } : {}) });
            } else if (event.event === 'done') { finish({ done: true, text: event.text }); return; }
            else { finish({ error: event.error }); return; }
          }
        }
        finish({ error: 'The answer was cut off. Try again.' });
      } catch {
        // Stopped by the page (it already knows), or the page went away: nothing to tell.
        if (run.stop.signal.aborted) { runs.current.delete(id); return; }
        finish({ error: 'The Journal could not reach OpenClaw. Try again.' });
      }
    })();
  }, [taskId, block.id, tell, postEvents]);

  // Whatever is waiting is saved when he leaves the tab, hides the window or closes it.
  const leaveRef = React.useRef(() => {});
  leaveRef.current = () => { void flush(true); postEvents(true); void saveLayout(true); };
  React.useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') leaveRef.current(); };
    const onLeave = () => leaveRef.current();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onLeave);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onLeave);
      leaveRef.current();
    };
  }, []);

  const askRef = React.useRef(onAsk);
  askRef.current = onAsk;
  React.useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      // Only the page in this tab's frame is listened to, and only what it may ask.
      const page = pageWindow();
      if (!page || event.source !== page) return;
      const message = readPageMessage(event.data);
      if (!message) return;
      if (message.type === 'hello') {
        if (saved.current) tell({ type: 'ready', theme: themeRef.current, state: current(), layout: saved.current.layout });
        else said.current.hello = true;
      } else if (message.type === 'state.get') {
        if (saved.current) tell({ type: 'reply', id: message.id, ok: true, value: current() });
        else said.current.asks.push(message.id);
      } else if (message.type === 'state.set') {
        pending.current = { value: message.value, waiting: [...(pending.current?.waiting ?? []), message.id] };
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => void flushRef.current(), SAVE_AFTER_MS);
      } else if (message.type === 'ask') {
        askRef.current(message.text);
        tell({ type: 'reply', id: message.id, ok: true });
      } else if (message.type === 'tell') {
        told.current.push({ ...message.event, at: new Date().toISOString() });
        if (told.current.length > TELL_KEPT_MAX) told.current.splice(0, told.current.length - TELL_KEPT_MAX);
        window.clearTimeout(tellTimer.current);
        if (told.current.length >= TELL_BATCH) postEvents();
        else tellTimer.current = window.setTimeout(() => postEvents(), TELL_QUIET_MS);
      } else if (message.type === 'live') startLive(message.id, message.ask, message.about);
      else if (message.type === 'live.stop') {
        const run = runs.current.get(message.id);
        if (run) { runs.current.delete(message.id); run.stop.abort(); if (run.frame) cancelAnimationFrame(run.frame); }
      } else if (message.type === 'live.bad') tell({ type: 'live', id: message.id, error: message.error });
      else if (message.type === 'layout.set') {
        layoutOut.current = { layout: message.layout };
        void saveLayout();
      } else tell({ type: 'reply', id: message.id, ok: false, error: message.error });
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [tell, current, pageWindow, postEvents, startLive, saveLayout]);

  // He switched the Journal's theme: the page follows without a reload.
  React.useEffect(() => { tell({ type: 'theme', theme }); }, [theme, tell]);

  // OpenClaw wrote his state from a chat (the file's look every few seconds says so): the page is handed it.
  React.useEffect(() => {
    const rev = meta.stateRev ?? 0;
    const known = saved.current?.rev;
    if (known === undefined || rev === known || pending.current || saving.current) return;
    let cancelled = false;
    fetch(stateUrl).then((res) => res.json()).then((json) => {
      if (cancelled || !json?.success || pending.current || saving.current) return;
      if (saved.current && json.data.rev === saved.current.rev) return;
      saved.current = { value: json.data.value ?? null, rev: json.data.rev ?? 0, layout: saved.current?.layout ?? null };
      tell({ type: 'state', value: saved.current.value });
    }).catch(() => { /* the next look tries again */ });
    return () => { cancelled = true; };
  }, [meta.stateRev, stateUrl, tell]);

  // Full screen: the page alone. Escape leaves it and nothing more (the task stays open), whether the browser
  // handed the key to the Journal before or after it left the full screen.
  const leftAt = React.useRef(0);
  React.useEffect(() => {
    let showing = false;
    const onChange = () => {
      const now = document.fullscreenElement === show.current && show.current !== null;
      if (showing && !now) leftAt.current = Date.now();
      showing = now;
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const now = document.fullscreenElement === show.current && show.current !== null;
      if (!now && Date.now() - leftAt.current > 600) return;
      event.preventDefault();
      event.stopPropagation();
      if (now) void document.exitFullscreen().catch(() => {});
    };
    document.addEventListener('fullscreenchange', onChange);
    window.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('fullscreenchange', onChange); window.removeEventListener('keydown', onKey, true); };
  }, [show]);

  // Zoomed, the page is laid out in a frame that much smaller (or bigger) and drawn scaled to fill the tab.
  const z = zoom > 0 ? zoom : 1;
  const size = `${100 / z}%`;
  return (
    <div className="srf-frame" ref={show}>
      <iframe ref={shell} srcDoc={srcDoc} title={meta.name} style={{ width: size, height: size, ...(z !== 1 ? { transform: `scale(${z})` } : {}) }} />
      {unsaved && <p className="srf-unsaved" role="alert">What you filled in is not saved yet: {unsaved} It is tried again with your next change.</p>}
    </div>
  );
}
