'use client';

// The charts of an experiment's runs, at the bottom of its Write-up tab: the few metrics the runs logged that are
// worth looking at (the ones W&B has), each one wide, with a line saying what it means. They are there from the
// first logged step, live while the experiment runs, and stay once it is over. At the top of the tab is the link
// that opens the experiment on W&B, and the way down to the charts. Which charts and where the experiment is on W&B
// are lib/experiments/charts.ts's; launch-pc.ts reads the numbers; chart-scale.ts decides how they are scaled so
// they read at a glance; this draws them.
import React from 'react';
import type { ChartsView } from '@/lib/experiments/charts';
import type { MonitorChart } from '@/lib/experiments/launches';
import { compact, linearTicks, pickLines, shortNames, smooth, yRange, yTicks, SMOOTH_FROM, type Pt } from '@/lib/experiments/chart-scale';
import { span } from './GpuQueue';

const EVERY_MS = 45_000;
const COLOURS = ['#a8541c', '#3d6fa3', '#2f7d4f', '#c98a1a', '#8a5cc2', '#c2452d', '#1f8a8a', '#d9a57e'];
const GREY = '#a3aec6';
const BAND_ID = 'xw-charts';

/** The charts' view: undefined while it loads, null when the experiment has no charts. Read every 45 s while it runs, in view and not paused. */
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

const W = 820, H = 340, L = 58, R = 16, T = 14, B = 34;

/**
 * One chart, as wide as the column. Its y axis zooms on where the curves are (chart-scale.ts): the first steps and a
 * run that blew up leave the top, and a note says so. Long curves are smoothed. With more than eight lines, the four
 * that matter keep a colour and a name; the rest are thin and grey.
 */
function Curves({ chart, wandb }: { chart: MonitorChart; wandb: Map<string, string> }) {
  const clip = React.useId();
  const smoothed = chart.series.some((s) => s.points.length >= SMOOTH_FROM);
  const lines = chart.series.map((s) => ({ ...s, shown: smooth(s.points as Pt[], chart.log) }));
  const range = yRange(lines.map((line) => ({ points: line.shown })), chart.log, chart.marks.map((m) => m.y));
  const head = (
    <div className="xw-chart-head">
      <b>{chart.title}</b>
      {chart.good && <small>{chart.good === 'down' ? 'lower is better' : 'higher is better'}</small>}
      {range && chart.log && <small>log scale</small>}
      {range && smoothed && <small>smoothed</small>}
    </div>
  );
  // A chart of a few runs links each of them; one of many leaves that to the link at the top.
  const linked = [...new Set(chart.series.map((s) => s.run))].filter((run) => wandb.get(run));
  const links = linked.length <= 3 ? linked : [], linkNames = shortNames(links).names;
  const caption = (
    <figcaption>
      {chart.caption}
      {links.length > 0 && <span className="xw-wb">{links.map((run, i) => <a key={run} href={wandb.get(run)} target="_blank" rel="noopener noreferrer" title={run}>{links.length === 1 ? 'W&B' : `W&B ${linkNames[i]}`} ↗</a>)}</span>}
    </figcaption>
  );
  if (!range) return <figure className="xo-fig xw-chart">{head}<div className="xw-chart-none">No points yet.</div>{caption}</figure>;

  const last = lines.map((line) => line.shown[line.shown.length - 1]![1]);
  const { picked, why } = pickLines(last, chart.good);
  const short = shortNames(lines.map((line) => line.name));
  const xs = lines.flatMap((line) => line.shown.map((p) => p[0])), xMin = Math.min(...xs), xHi = Math.max(...xs);
  const xLo = xMin >= 0 && xMin < 0.2 * xHi ? 0 : xMin;
  const x = (v: number) => L + (W - L - R) * (v - xLo) / (xHi - xLo || 1);
  const frac = (v: number) => (chart.log ? Math.log10(range.hi / v) / Math.log10(range.hi / range.lo) : (range.hi - v) / (range.hi - range.lo));
  // Far off the chart is drawn just past its edge: the clip hides it, and the numbers stay small.
  const y = (v: number) => Math.max(T - 40, Math.min(H - B + 40, T + (H - B - T) * frac(v)));
  const path = (points: Pt[]) => points.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`).join(' ');
  const colourOf = (index: number) => { const place = picked.indexOf(index); return place < 0 ? GREY : COLOURS[place % COLOURS.length]!; };
  const ticks = yTicks(range.lo, range.hi, chart.log);
  const one = chart.lineBy === 'run' ? 'run' : 'line';
  const note = range.above > 0 ? `${range.above} ${one}${range.above === 1 ? ' goes' : 's go'} off the top, up to ${compact(range.highest)}`
    : range.start !== null ? `the first steps start higher, at ${compact(range.start)}` : '';
  const raw = smoothed && lines.length <= 4;
  return (
    <figure className="xo-fig xw-chart">
      {head}
      <div className="xw-curve">
        <div className="xo-key">
          {picked.map((index) => <span key={lines[index]!.name}><i className="line" style={{ borderTopColor: colourOf(index) }} />{short.names[index]} <b>{compact(last[index]!)}</b></span>)}
          {picked.length < lines.length && <span>{why}; {lines.length - picked.length} more in grey</span>}
          {short.shared !== '' && <span>all: {short.shared}</span>}
        </div>
        {note !== '' && <p className="xw-off">↑ {note}</p>}
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${chart.title}: ${lines.length} line${lines.length === 1 ? '' : 's'} against ${chart.x.split('/').pop()}`}>
          <clipPath id={clip}><rect x={L} y={T} width={W - L - R} height={H - B - T} /></clipPath>
          {ticks.map((tick) => (
            <g key={tick.v}>
              <line className={tick.label ? 'grid' : 'grid faint'} x1={L} x2={W - R} y1={y(tick.v)} y2={y(tick.v)} />
              {tick.label && <text x={L - 8} y={y(tick.v) + 4} textAnchor="end">{tick.label}</text>}
            </g>
          ))}
          {linearTicks(xLo, xHi).map((tick) => <g key={tick.v}><line className="axis" x1={x(tick.v)} x2={x(tick.v)} y1={H - B} y2={H - B + 5} /><text x={x(tick.v)} y={H - B + 19} textAnchor="middle">{tick.label}</text></g>)}
          <line className="axis" x1={L} x2={W - R} y1={H - B} y2={H - B} />
          <text x={W - R} y={H - 2} textAnchor="end">{chart.x.split('/').pop()}</text>
          <g clipPath={`url(#${clip})`}>
            {lines.map((line, index) => (picked.includes(index) ? null : <path key={line.name} d={path(line.shown)} fill="none" stroke={GREY} strokeWidth={1} opacity={0.6} strokeLinejoin="round"><title>{`${line.name}: ${compact(last[index]!)}`}</title></path>))}
            {raw && picked.map((index) => <path key={`raw ${lines[index]!.name}`} d={path(lines[index]!.points as Pt[])} fill="none" stroke={colourOf(index)} strokeWidth={1} opacity={0.28} strokeLinejoin="round" />)}
            {picked.map((index) => <path key={lines[index]!.name} d={path(lines[index]!.shown)} fill="none" stroke={colourOf(index)} strokeWidth={2.2} strokeLinejoin="round" strokeLinecap="round"><title>{`${lines[index]!.name}: ${compact(last[index]!)}`}</title></path>)}
            {picked.map((index) => { const p = lines[index]!.shown[lines[index]!.shown.length - 1]!; return <circle key={lines[index]!.name} cx={x(p[0])} cy={y(p[1])} r={3} fill={colourOf(index)} />; })}
          </g>
          {chart.marks.filter((m) => m.y >= range.lo && m.y <= range.hi).map((m) => <g key={m.label}><line className="mark" x1={L} x2={W - R} y1={y(m.y)} y2={y(m.y)} /><text className="ink halo" x={W - R - 4} y={y(m.y) - 6} textAnchor="end">{m.label}</text></g>)}
        </svg>
      </div>
      {caption}
    </figure>
  );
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
  if (nothing(v)) return null;
  const wandb = new Map(v.runs.map((run) => [run.name, run.wandbUrl]));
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
        ? <div className="xw-grid">{v.charts.map((chart) => <Curves key={chart.key} chart={chart} wandb={wandb} />)}</div>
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
export function useRunCharts(id: string): { top: React.ReactNode; band: React.ReactNode } {
  const [paused, setPaused] = React.useState(false);
  const [view, load, reading] = useCharts(id, paused);
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => { const tick = window.setInterval(() => setNow(Date.now()), 5_000); return () => window.clearInterval(tick); }, []);
  if (!view) return { top: null, band: null };
  return {
    top: <ChartsTop v={view} />,
    band: <ChartsBand v={view} c={{ now, paused, onPause: setPaused, reading, onRead: () => load(true) }} />,
  };
}
