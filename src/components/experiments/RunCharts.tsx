'use client';

// The charts band of an experiment's Write-up tab: the few metrics its runs logged that are worth looking at (the
// ones W&B has), each with a line saying what it means, and the button that opens the experiment on W&B. It is there
// from the first logged step, live while the experiment runs, and stays once it is over. Which charts and where the
// experiment is on W&B are lib/experiments/charts.ts's; launch-pc.ts reads the numbers; this only shows them.
import React from 'react';
import type { ChartsView } from '@/lib/experiments/charts';
import type { MonitorChart } from '@/lib/experiments/launches';
import { Lines, type LinesFigure } from './ExperimentPost';
import { span } from './GpuQueue';

const EVERY_MS = 45_000;
// Up to eight lines get a colour of their own; more are thin and grey.
const COLOURS = ['#a8541c', '#3d6fa3', '#2f7d4f', '#c98a1a', '#8a5cc2', '#c2452d', '#1f8a8a', '#d9a57e'];
const GREY = '#a3aec6';
/** How many charts an experiment that is over shows before "All N charts": the ones chosen first matter most. */
const FIRST = 3;

/** The band's view: undefined while it loads, null when the experiment has no charts. Read every 45 s while it runs, in view and not paused. */
function useCharts(id: string, paused: boolean): [ChartsView | null | undefined, (fresh?: boolean) => void, boolean] {
  const [view, setView] = React.useState<ChartsView | null | undefined>(undefined);
  const [reading, setReading] = React.useState(false);
  const load = React.useCallback((fresh = false) => {
    if (document.visibilityState !== 'visible') return;
    if (fresh) setReading(true);
    fetch(`/api/experiments/charts?id=${encodeURIComponent(id)}${fresh ? '&fresh=1' : ''}`, { cache: 'no-store' }).then((r) => r.json())
      .then((json) => { if (json.success) setView(json.data as ChartsView | null); else setView((was) => was ?? null); })
      .catch(() => setView((was) => was ?? null))
      .finally(() => { if (fresh) setReading(false); });
  }, [id]);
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

/** One chart: its lines coloured by run (or metric), its caption under it, and its runs' W&B links. */
function Chart({ chart, order, wandb }: { chart: MonitorChart; order: string[]; wandb: Map<string, string> }) {
  const has = chart.series.length > 0;
  const keyOf = (s: MonitorChart['series'][number]) => (chart.lineBy === 'run' ? s.run : s.metric);
  const keys = [...new Set([...order, ...chart.series.map(keyOf)])].filter((key) => chart.series.some((s) => keyOf(s) === key));
  const lines = chart.series.map((s) => {
    const index = keys.indexOf(keyOf(s));
    const coloured = keys.length <= COLOURS.length || index < COLOURS.length;
    return { name: s.name, tone: 'grey' as const, colour: coloured ? COLOURS[index % COLOURS.length] : GREY, dashed: false, thin: !coloured, points: s.points, end: '' };
  }).sort((a, b) => Number(b.thin) - Number(a.thin));   // the grey ones under the coloured ones
  const figure: LinesFigure = { type: 'lines', x: chart.x.split('/').pop() || chart.x, log: chart.log, series: lines, marks: chart.marks, callouts: [] };
  // A chart of a few runs links each of them; one of many leaves that to the band's own button.
  const linked = [...new Set(chart.series.map((s) => s.run))].filter((run) => wandb.get(run));
  const links = linked.length <= 3 ? linked : [];
  return (
    <figure className="xo-fig xw-chart">
      <div className="xw-chart-head"><b>{chart.title}</b>{chart.good && <small>{chart.good === 'down' ? 'lower is better' : 'higher is better'}</small>}</div>
      {has ? <Lines f={figure} dense /> : <div className="xw-chart-none">No points yet.</div>}
      <figcaption>
        {chart.caption}
        {links.length > 0 && <span className="xw-wb">{links.map((run) => <a key={run} href={wandb.get(run)} target="_blank" rel="noopener noreferrer">{links.length === 1 ? 'W&B' : run} ↗</a>)}</span>}
      </figcaption>
    </figure>
  );
}

/** What the band asks of the page around it. */
export interface ChartsControls {
  now: number;
  paused: boolean; onPause: (on: boolean) => void;
  all: boolean; onAll: (on: boolean) => void;
  reading: boolean; onRead: () => void;
}

/** The band for one reading of the charts. */
export function ChartsBand({ v, c }: { v: ChartsView; c: ChartsControls }) {
  // Before anything has run there is nothing to draw, and no run on W&B to open.
  if (!v.started || (v.charts.length === 0 && v.wandbUrl === '')) return null;
  const order = v.runs.map((run) => run.name);
  const wandb = new Map(v.runs.map((run) => [run.name, run.wandbUrl]));
  const logged = v.charts.some((chart) => chart.series.length > 0);
  // Once it is over the write-up is the thing to read: the first few charts, the rest one press away.
  const folded = !v.live && !c.all && v.charts.length > FIRST;
  const shown = folded ? v.charts.slice(0, FIRST) : v.charts;
  const going = v.runs.filter((run) => run.state === 'running').length;
  return (
    <section className="xw-live" aria-label="Charts">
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
        ? <div className="xw-grid">{shown.map((chart) => <Chart key={chart.key} chart={chart} order={order} wandb={wandb} />)}</div>
        : v.charts.length > 0 && !v.error && <p className="xw-dim">{v.live ? 'No run has logged yet; charts appear with the first one.' : 'The runs logged none of these metrics.'}</p>}
      {v.charts.length > 0 && (
        <p className="xw-foot">
          {logged && v.charts.length > FIRST && !v.live && <><button type="button" className="xw-link" onClick={() => c.onAll(!c.all)}>{c.all ? `First ${FIRST} charts` : `All ${v.charts.length} charts`}</button>{' · '}</>}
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

export function RunCharts({ id }: { id: string }) {
  const [paused, setPaused] = React.useState(false);
  const [all, setAll] = React.useState(false);
  const [view, load, reading] = useCharts(id, paused);
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => { const tick = window.setInterval(() => setNow(Date.now()), 5_000); return () => window.clearInterval(tick); }, []);
  if (!view) return null;
  return <ChartsBand v={view} c={{ now, paused, onPause: setPaused, all, onAll: setAll, reading, onRead: () => load(true) }} />;
}
