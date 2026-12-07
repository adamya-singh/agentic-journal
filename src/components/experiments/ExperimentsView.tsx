'use client';

// The Experiments page: Sunrise's sky with the experiments in play on it (the sun is today, one slice per active
// direction), and under it the history going down to the project's start. The sky is Sunrise's own engine
// (components/sunrise/engine.ts), given the record as lib/experiments/sunrise.ts reads it. The page keeps one
// record per project and shows one at a time, chosen with the switch at the top-left of the sky; the GPU's line
// under the sky is every project's.
import React from 'react';
import { createPortal } from 'react-dom';
import { Instrument_Serif } from 'next/font/google';
import type { SunriseEngine } from '@/components/sunrise/engine';
import { SUNRISE_CSS } from '@/components/sunrise/sunrise-css';
import { PANE_CSS, TaskPane } from '@/components/sunrise/TaskPane';
import { BRIEF_CSS } from '@/components/horizon/TaskBriefCard';
import { CHAT_CSS } from '@/components/horizon/BriefChat';
import { FIRST_PROJECT, SKY_RINGS, experimentOfWorkspace, needsReview, workspaceId, type ExperimentsView as View, type ProjectSummary } from '@/lib/experiments/types';
import { EXPERIMENTS_CSS } from './experiments-css';
import { mountScenesIn } from './scenes';
import { ExperimentHistory } from './ExperimentHistory';
import { GpuQueue, type OpenIn } from './GpuQueue';
import { GpuWorkspace } from './GpuWorkspace';
import { ExperimentPane } from './ExperimentPane';
import { PlannedBox } from './PlannedBox';
import { ReviewBox } from './ReviewMark';
import { WriteupTab, useWriteup } from './ExperimentWork';
import { ProjectNotes } from './ProjectNotes';
import { ProjectSwitch } from './ProjectSwitch';
import type { Experiment } from '@/lib/experiments/types';

const serif = Instrument_Serif({ weight: '400', style: ['normal', 'italic'], subsets: ['latin'], variable: '--font-instrument-serif' });

type Change = (body: Record<string, unknown>) => Promise<string | void>;

// Which project shows: the one the address names (/experiments?project=qwen), else the one he looked at last, else
// the first. The address and the browser keep it current; a name the Journal does not know answers with the first.
const SHOWN_KEY = 'experiments-project';
const named = () => new URLSearchParams(location.search).get('project') ?? '';
const remembered = () => { try { return localStorage.getItem(SHOWN_KEY) ?? ''; } catch { return ''; } };
/** The address with its query changed in place (no new history entry): `null` takes a name out. */
function readdress(changes: Record<string, string | null>) {
  const url = new URL(location.href);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  }
  if (url.href !== location.href) history.replaceState(null, '', url);
}

/** The workspace of one experiment: the one a task gets, opening on the experiment's write-up. */
function ExperimentWorkspace({ experiment, view, onGoto, onChange, onClose, onChanged }: {
  experiment: Experiment; view: View; onGoto: OpenIn; onChange: Change; onClose: () => void; onChanged: () => void;
}) {
  const writeup = useWriteup(view.id, experiment.id);
  const asker = React.useRef<((text: string) => void) | null>(null);
  const ask = React.useCallback((text: string) => asker.current?.(text), []);
  return (
    // The work surfaces and the chats with OpenClaw are kept under the experiment's id. What the record knows (its
    // picture, its result, his notes, groups and flag) heads the brief.
    <TaskPane
      taskId={workspaceId(view.id, experiment.id)}
      data={view.sunrise}
      record
      briefHead={<ExperimentPane experiment={experiment} view={view} onGoto={(id) => onGoto(id, view.id)} onChange={onChange} />}
      sheets={[
        { id: 'writeup', label: 'Write-up', tag: experiment.status === 'running' ? 'running' : needsReview(experiment) ? 'new result' : undefined, node: <WriteupTab project={view.id} experiment={experiment} writeup={writeup} onChange={onChange} onAsk={ask} /> },
      ]}
      asker={asker}
      onClose={onClose}
      onGoto={(id) => { const found = experimentOfWorkspace(id); if (found) onGoto(found.id, found.project); }}
      onChanged={onChanged}
      onLetGo={() => {}}
      onUndo={() => {}}
    />
  );
}

export function ExperimentsView() {
  const skyRef = React.useRef<HTMLDivElement>(null);
  const engineRef = React.useRef<SunriseEngine | null>(null);
  const [engine, setEngine] = React.useState<SunriseEngine | null>(null);
  const [view, setView] = React.useState<View | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState<string | null>(null);
  const viewRef = React.useRef<View | null>(null);
  viewRef.current = view;
  // The project asked for (lit on the switch at once), every project for the switch, and the records of the ones
  // not showing (the GPU's line and its history name their experiments).
  const [project, setProject] = React.useState(() => named() || remembered() || FIRST_PROJECT);
  const projectRef = React.useRef(project);
  projectRef.current = project;
  const [projects, setProjects] = React.useState<ProjectSummary[]>([]);
  const [others, setOthers] = React.useState<Record<string, View>>({});
  const [rowHost, setRowHost] = React.useState<HTMLElement | null>(null);
  // An experiment of another project, to open once that project shows.
  const pendingOpen = React.useRef<string | null>(null);

  const load = React.useCallback(() => {
    const ask = (asked: string): Promise<void> => fetch(`/api/experiments?project=${encodeURIComponent(asked)}`, { cache: 'no-store' })
      .then(async (r) => ({ status: r.status, json: await r.json() }))
      .then(({ status, json }) => {
        if (projectRef.current !== asked) return;   // he switched while it was on its way
        // A project nobody has (an old link, one he no longer has) is not remembered, and the first one shows.
        if (status === 404 && asked !== FIRST_PROJECT) {
          try { if (localStorage.getItem(SHOWN_KEY) === asked) localStorage.removeItem(SHOWN_KEY); } catch { /* nothing kept to drop */ }
          projectRef.current = FIRST_PROJECT;
          setProject(FIRST_PROJECT);
          void ask(FIRST_PROJECT);
          return;
        }
        if (!json.success) { setError(json.error || 'Could not load the experiments'); return; }
        const data = json.data as View;
        if (data.id !== asked) { projectRef.current = data.id; setProject(data.id); }
        setView(data);
        setError(null);
        const list = (json.projects ?? []) as ProjectSummary[];
        setProjects(list);
        void Promise.all(list.filter((p) => p.id !== data.id).map((p) => fetch(`/api/experiments?project=${encodeURIComponent(p.id)}`, { cache: 'no-store' })
          .then((r) => r.json()).then((other) => [p.id, other.success ? other.data as View : null] as const).catch(() => [p.id, null] as const)))
          .then((pairs) => setOthers(Object.fromEntries(pairs.filter(([, record]) => record !== null)) as Record<string, View>));
      })
      .catch(() => setError('Could not load the experiments'));
    void ask(projectRef.current);
  }, []);
  // On load, when the tab comes back, and every five minutes (OpenClaw and other tabs write here too).
  React.useEffect(() => {
    load();
    const seen = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', seen);
    const timer = window.setInterval(load, 5 * 60_000);
    return () => { document.removeEventListener('visibilitychange', seen); window.clearInterval(timer); };
  }, [load]);

  // The project showing is in the address and remembered in this browser, once the Journal has answered with it.
  const showing = view?.id;
  React.useEffect(() => {
    if (!showing) return;
    try { localStorage.setItem(SHOWN_KEY, showing); } catch { /* not remembered: the address still says it */ }
    readdress({ project: showing });
  }, [showing]);

  /** Shows another project, and then opens its experiment `then` when asked. */
  const show = React.useCallback((id: string, then?: string) => {
    if (id === projectRef.current) {
      if (then) { skyRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); engineRef.current?.openTask(workspaceId(id, then)); }
      return;
    }
    engineRef.current?.closeTask();   // an open workspace belongs to the record it came from
    readdress({ open: null });         // a link's ?open= named an experiment of the project it opened on
    pendingOpen.current = then ?? null;
    projectRef.current = id;
    setProject(id);
    load();
  }, [load]);

  /** One change to the record showing. Answers with what went wrong, or nothing. */
  const change = React.useCallback(async (body: Record<string, unknown>): Promise<string | void> => {
    const of = viewRef.current?.id ?? projectRef.current;
    try {
      const json = await fetch('/api/experiments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, project: of }) }).then((r) => r.json());
      if (!json.success) return json.error || 'That did not save. Try again.';
      if (json.projects) setProjects(json.projects as ProjectSummary[]);   // its count on the switch
      if (projectRef.current !== of) return;                              // he has moved to another project since
      setView(json.data as View);
      if (body.op === 'remove') engineRef.current?.closeTask();
      if (body.op === 'create' && json.experiment?.id) engineRef.current?.openTask(workspaceId(of, json.experiment.id as string));
    } catch {
      return 'That did not save: the Journal did not answer.';
    }
  }, []);

  /** A new project, empty, shown at once. */
  const addProject = React.useCallback(async (name: string) => {
    try {
      const json = await fetch('/api/experiments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'add-project', name }) }).then((r) => r.json());
      if (!json.success) { setError(json.error || 'That did not save. Try again.'); return; }
      setProjects(json.projects as ProjectSummary[]);
      show(json.project as string);
    } catch { setError('That did not save: the Journal did not answer.'); }
  }, [show]);

  React.useEffect(() => {
    let disposed = false;
    let fitter: ResizeObserver | null = null, rowWatch: MutationObserver | null = null;
    void import('@/components/sunrise/engine').then(async ({ SunriseEngine: Engine, loadPrograms }) => {
      const programs = await loadPrograms();
      if (disposed || !skyRef.current) return;
      const made = new Engine(skyRef.current, programs, { onOpen: setOpen, onTray: () => {}, onToggleDaily: () => {} }, {
        ringNames: SKY_RINGS, sunWord: 'TODAY', single: true, pictures: true,
        quiet: ['Nothing in play.', 'Add an experiment, or put a direction on the sky from the list under the horizon.'],
        note: () => {
          const now = viewRef.current;
          if (!now) return '';
          const running = now.experiments.filter((e) => e.status === 'running').length, flagged = now.experiments.filter((e) => e.flagged).length;
          const fresh = now.experiments.filter(needsReview).length;
          return `${now.project} · ${now.experiments.length} experiments · ${running} running${fresh > 0 ? ` · ${fresh} new result${fresh === 1 ? '' : 's'}` : ''} · ${flagged} flagged for follow-up`;
        },
        label: 'Experiments in play, one slice per direction: running nearest the sun, then new results and flagged ones, then the latest results',
      });
      engineRef.current = made;
      setEngine(made);
      // The project switch lives on the sky, above the headline (moved down for it in experiments-css.ts). Its
      // presses are its own: the sky would take a press, a wheel or a double-click over it as a pan or a zoom.
      const host = document.createElement('div');
      host.className = 'xs-proj';
      host.setAttribute('role', 'group');
      host.setAttribute('aria-label', 'Projects: which record the sky and the history show');
      for (const type of ['pointerdown', 'wheel', 'dblclick'] as const) host.addEventListener(type, (event) => event.stopPropagation());
      skyRef.current.append(host);
      // It ends before the controls at the top centre, whose width changes (a "Whole sky" button comes and goes).
      const ctl = skyRef.current.querySelector<HTMLElement>('.sr-ctl');
      // When the pills do not all fit, the row scrolls sideways and fades on the side that has more.
      const edges = () => {
        const more = (host.scrollLeft > 2 ? 'l' : '') + (host.scrollLeft + host.clientWidth < host.scrollWidth - 2 ? 'r' : '');
        if (host.dataset['more'] !== more) host.dataset['more'] = more;
      };
      const fit = () => { if (ctl) host.style.setProperty('--xs-room', `${Math.max(140, Math.floor(ctl.getBoundingClientRect().left - host.getBoundingClientRect().left - 14))}px`); edges(); };
      host.addEventListener('scroll', edges, { passive: true });
      fitter = new ResizeObserver(fit);
      if (ctl) fitter.observe(ctl);
      fitter.observe(skyRef.current);
      fitter.observe(host);
      rowWatch = new MutationObserver(() => requestAnimationFrame(edges));
      rowWatch.observe(host, { childList: true, subtree: true, characterData: true });
      setRowHost(host);
    }).catch((err) => { console.error('The experiments sky could not start:', err); if (!disposed) setError('The sky could not start'); });
    return () => {
      disposed = true;
      fitter?.disconnect();
      rowWatch?.disconnect();
      engineRef.current?.destroy();
      engineRef.current = null;
      setEngine(null);
    };
  }, []);
  React.useEffect(() => { if (engine && view) engine.update(view.sunrise); }, [engine, view]);
  // The engine draws each form's picture as an empty canvas (lib/shapes/render.ts); the 3D scene is started on it
  // here, whenever the sky draws forms again.
  React.useEffect(() => {
    const sky = skyRef.current;
    if (!engine || !sky) return;
    // A new result carries a small light on the sky until he marks it reviewed (the engine keeps an element's data).
    const mark = () => {
      const now = viewRef.current;
      const fresh = new Set((now?.experiments ?? []).filter(needsReview).map((e) => workspaceId(now?.id, e.id)));
      for (const thing of sky.querySelectorAll<HTMLElement>('.thing[data-id]')) {
        const on = fresh.has(thing.dataset['id'] ?? '');
        if (on && thing.dataset['fresh'] !== '1') thing.dataset['fresh'] = '1';
        else if (!on && thing.dataset['fresh'] !== undefined) delete thing.dataset['fresh'];
      }
    };
    mountScenesIn(sky);
    mark();
    const seen = new MutationObserver(() => { mountScenesIn(sky); mark(); });
    seen.observe(sky, { childList: true, subtree: true });
    return () => seen.disconnect();
  }, [engine, view]);
  // A link to one experiment (/experiments?open=36, /experiments?project=qwen&open=00) opens it once the sky is up.
  const linked = React.useRef(false);
  React.useEffect(() => {
    if (!engine || !view || linked.current) return;
    linked.current = true;
    const id = new URLSearchParams(location.search).get('open');
    if (id === 'gpu') engine.openTask('exp-gpu');
    else if (id && view.experiments.some((e) => e.id === id)) engine.openTask(workspaceId(view.id, id));
  }, [engine, view]);
  // An experiment of another project (pressed in the GPU's line) opens once its project shows.
  React.useEffect(() => {
    const id = pendingOpen.current;
    if (!engine || !view || id === null || view.id !== project) return;
    pendingOpen.current = null;
    skyRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (view.experiments.some((e) => e.id === id)) engine.openTask(workspaceId(view.id, id));
  }, [engine, view, project]);

  /** Opens an experiment of the project showing ('gpu' is the GPU's own workspace). */
  const openExperiment = React.useCallback((id: string) => {
    skyRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    engineRef.current?.openTask(id === 'gpu' ? 'exp-gpu' : workspaceId(viewRef.current?.id ?? projectRef.current, id));
  }, []);
  /** Opens an experiment of any project: another one shows first. */
  const openIn = React.useCallback<OpenIn>((id, of) => { if (of === viewRef.current?.id) openExperiment(id); else show(of, id); }, [openExperiment, show]);
  // On the sky and in the workspace an experiment goes by its workspace id ("exp-62"; another project's "exp-qwen-00").
  const opened = open && view && view.id === project ? view.experiments.find((e) => workspaceId(view.id, e.id) === open) ?? null : null;
  // An open experiment that is gone (deleted somewhere else) closes.
  React.useEffect(() => { if (open && open !== 'exp-gpu' && view && view.id === project && !opened) engineRef.current?.closeTask(); }, [open, view, opened, project]);

  return (
    <>
      <section className={`sr-hero xs-projects ${serif.variable}`} aria-label="Experiments in play">
        <style dangerouslySetInnerHTML={{ __html: SUNRISE_CSS + BRIEF_CSS + CHAT_CSS + PANE_CSS + EXPERIMENTS_CSS }} />
        <div ref={skyRef} className="sr-sky" tabIndex={0} aria-label="Experiments on rings, one slice per direction. Press one to open it. Escape closes." />
        {!engine && <div className="sr-loading">{error || 'Loading the experiments…'}</div>}
        {engine && error && !view && <div className="sr-loading">{error}</div>}
        {engine && rowHost && projects.length > 0 && createPortal(<ProjectSwitch projects={projects} showing={project} onShow={show} onAdd={(name) => void addProject(name)} />, rowHost)}
        {engine && view && createPortal(
          <>
            <button type="button" className="xs-add" onClick={(event) => { event.stopPropagation(); void change({ op: 'create' }); }}>+ Experiment</button>
            {/* The results he has not reviewed, whether or not their direction is on the sky. */}
            <ReviewBox key={`r-${view.id}`} view={view} onOpen={openExperiment} />
            {/* What is planned and not ready to queue waits here, not on the sky. */}
            <PlannedBox key={`p-${view.id}`} view={view} onOpen={openExperiment} />
          </>,
          engine.slots.cap,
        )}
        {engine && view && opened && createPortal(
          <ExperimentWorkspace key={open} experiment={opened} view={view} onGoto={openIn} onChange={change} onClose={() => engineRef.current?.closeTask()} onChanged={load} />,
          engine.slots.pane,
        )}
        {/* The GPU's own workspace: its history (/experiments?open=gpu). */}
        {engine && view && open === 'exp-gpu' && createPortal(
          <GpuWorkspace view={view} others={{ projects, views: others }} onGoto={openIn} onClose={() => engineRef.current?.closeTask()} />,
          engine.slots.pane,
        )}
        {engine && view && error && <span className="xs-err" role="alert">{error}</span>}
      </section>
      {view && (
        <div className={serif.variable}>
          {/* The GPU's line is every project's: a place of another project shows that project and opens it. */}
          <GpuQueue view={view} others={{ projects, views: others }} onOpen={openIn} onOpenGpu={() => openExperiment('gpu')} />
          <ExperimentHistory key={view.id} view={view} onOpen={openExperiment} onChange={change} />
          {/* His own notes on this project, at the foot of the page. */}
          <ProjectNotes key={`n-${view.id}`} project={view.id} />
        </div>
      )}
    </>
  );
}
