'use client';

// The charts of an experiment's runs, at the bottom of its Write-up tab: the few metrics the runs logged that are
// worth looking at (the ones W&B has), each one wide, with a line saying what it means. They are there from the
// first logged step, live while the experiment runs, and stay once it is over. At the top of the tab is the link
// that opens the experiment on W&B, and the way down to the charts. Which charts and where the experiment is on W&B
// are lib/experiments/charts.ts's; launch-pc.ts reads the numbers; chart-view.ts decides how each one is drawn from
// its own data; chart-engine.ts draws it on a canvas you can move around in; this mounts them.
import React from 'react';
import type { ChartsView } from '@/lib/experiments/charts';
import type { MonitorChart } from '@/lib/experiments/launches';
import { captionLinks } from '@/lib/experiments/chart-view';
import { ChartEngine, ChartGroup } from './chart-engine';
import { span } from './GpuQueue';

const EVERY_MS = 45_000;
const BAND_ID = 'xw-charts';

/** The charts' view: undefined while it loads, null when the experiment has no charts. Read every 45 s while it runs, in view and not paused. `project` is the experiment's project's id. */
function useCharts(project: string, id: string, paused: boolean): [ChartsView | null | undefined, (fresh?: boolean) => void, boolean] {
  const [view, setView] = React.useState<ChartsView | null | undefined>(undefined);
  const [reading, setReading] = React.useState(false);
  const load = React.useCallback((fresh = false) => {
    if (document.visibilityState !== 'visible') return;
    if (fresh) setReading(true);
    fetch(`/api/experiments/charts?project=${encodeURIComponent(project)}&id=${encodeURIComponent(id)}${fresh ? '&fresh=1' : ''}`, { cache: 'no-store' }).then((r) => r.json())
      .then((json) => { if (json.success) setView(json.data as ChartsView | null); else setView((was) => was ?? null); })
      .catch(() => setView((was) => was ?? null))
      .finally(() => { if (fresh) setReading(false); });
  }, [project, id]);
  React.useEffect(() => {
    const seen = () => load();
    seen();
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, [load]);
  const polling = !!view?.live && !paused;
  React.useEffect(() => {
    if (!polling) return;
    const timer = window.setInterval(() => load(), EVERY_MS);
    return () => window.clearInterval(timer);
  }, [load, polling]);
  return [view, load, reading];
}

/**
 * One chart, as wide as the column, drawn by chart-engine.ts on a canvas you can move around in. The engine is made
 * when the chart mounts, takes each new reading of it (keeping the view and what was chosen under Adjust), and is
 * removed with it. The charts of one band share a ChartGroup: the steps in view and the step pointed at.
 */
function RunChart({ chart, wandb, group }: { chart: MonitorChart; wandb: Map<string, string>; group: ChartGroup }) {
  const host = React.useRef<HTMLDivElement>(null);
  const engine = React.useRef<ChartEngine | null>(null);
  React.useEffect(() => {
    const made = new ChartEngine(host.current!, group);
    engine.current = made;
    return () => { made.destroy(); engine.current = null; };
  }, [group]);
  // A chart of a few runs links each of them; one of many leaves that to the link at the top.
  const links = React.useMemo(() => captionLinks(chart.series, wandb), [chart, wandb]);
  React.useEffect(() => { engine.current?.update(chart, links); }, [chart, links, group]);
  return <div ref={host} className="xc-host" data-chart={chart.key} />;
}

/** What the charts ask of the page around them. */
export interface ChartsControls {
  now: number;
  paused: boolean; onPause: (on: boolean) => void;
  reading: boolean; onRead: () => void;
}

// Before anything has run there is nothing to draw, and no run on W&B to open.
const nothing = (v: ChartsView) => !v.started || (v.charts.length === 0 && v.wandbUrl === '');

/** The line at the top of the Write-up tab: the experiment on W&B, and the way down to its charts. */
export function ChartsTop({ v }: { v: ChartsView }) {
  if (nothing(v)) return null;
  return (
    <p className="xw-top">
      {v.wandbUrl !== '' && <a className="xw-b xw-wandb" href={v.wandbUrl} target="_blank" rel="noopener noreferrer">Open in W&B ↗</a>}
      {v.charts.length > 0 && <button type="button" className="xw-link" onClick={() => document.getElementById(BAND_ID)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>Charts ↓</button>}
    </p>
  );
}

/** The charts, all of them, one under the other. */
export function ChartsBand({ v, c }: { v: ChartsView; c: ChartsControls }) {
  // The band's charts share the steps in view and the step pointed at; another band never does.
  const [group] = React.useState(() => new ChartGroup());
  const wandb = React.useMemo(() => new Map(v.runs.map((run) => [run.name, run.wandbUrl])), [v.runs]);
  if (nothing(v)) return null;
  const logged = v.charts.some((chart) => chart.series.length > 0);
  const going = v.runs.filter((run) => run.state === 'running').length;
  return (
    <section className="xw-live" id={BAND_ID} aria-label="Charts">
      <div className="xw-live-head">
        <h4>Charts</h4>
        <span className="xw-dim">
          {v.runs.length > 0 ? `${v.runs.length} run${v.runs.length === 1 ? '' : 's'}${v.live && going > 0 ? `, ${going} training now` : ''} · ` : ''}the metrics the runs log to W&B
        </span>
        {v.wandbUrl !== '' && <a className="xw-b xw-wandb" href={v.wandbUrl} target="_blank" rel="noopener noreferrer">Open in W&B ↗</a>}
      </div>
      {v.stale && <p className="xw-stale">The PC did not answer. These are the charts read {span((c.now - v.readAt) / 1000)} ago.</p>}
      {!v.stale && v.error && <p className="xw-dim">The charts could not be read: {v.error}</p>}
      {logged
        ? <div className="xw-grid">{v.charts.map((chart) => <RunChart key={chart.key} chart={chart} wandb={wandb} group={group} />)}</div>
        : v.charts.length > 0 && !v.error && <p className="xw-dim">{v.live ? 'No run has logged yet; charts appear with the first one.' : 'The runs logged none of these metrics.'}</p>}
      {v.charts.length > 0 && (
        <p className="xw-foot">
          {v.readAt > 0 ? <>{v.live ? 'Updated' : 'Read'} {span((c.now - v.readAt) / 1000)} ago</> : 'Not read yet'}
          {' · '}
          {v.live
            ? <button type="button" className="xw-link" onClick={() => c.onPause(!c.paused)}>{c.paused ? 'Resume' : 'Pause'}</button>
            : <button type="button" className="xw-link" disabled={c.reading} onClick={c.onRead}>{c.reading ? 'Reading…' : 'Read again'}</button>}
        </p>
      )}
    </section>
  );
}

/** The two parts of an experiment's charts, for its Write-up tab: the line for the top, and the charts for the bottom. */
export function useRunCharts(project: string, id: string): { top: React.ReactNode; band: React.ReactNode } {
  const [paused, setPaused] = React.useState(false);
  const [view, load, reading] = useCharts(project, id, paused);
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => { const tick = window.setInterval(() => setNow(Date.now()), 5_000); return () => window.clearInterval(tick); }, []);
  if (!view) return { top: null, band: null };
  return {
    top: <ChartsTop v={view} />,
    band: <ChartsBand v={view} c={{ now, paused, onPause: setPaused, reading, onRead: () => load(true) }} />,
  };
}
