'use client';

// The Status page's Hardware section: the machine the Journal runs on (whichever it is), how hot it is now, and a
// chart of its processor's heat with, under it on the same clock, what was running: a band per busy service and a row
// of blocks per scheduled job. lib/hardware reads and keeps the numbers; the chart is the Experiments page's
// (chart-engine.ts, drawn against the clock); HardwareBands below draws what is under it.
import React from 'react';
import { createPortal } from 'react-dom';
import { CHART_CSS } from '@/components/experiments/experiments-css';
import { ChartEngine, ChartGroup, PLOT_LEFT, PLOT_RIGHT, type TipExtras } from '@/components/experiments/chart-engine';
import { clockDay, clockTime } from '@/lib/experiments/chart-view';
import type { MonitorChart } from '@/lib/experiments/launches';
import type { HardwareHistory, RangeId } from '@/lib/hardware/history';
import type { HardwareView } from '@/lib/hardware/view';

const REFRESH_MS = 60_000;
/** How many scheduled jobs get a row of their own: the ones that ran the longest; the rest share one. */
const JOB_ROWS = 5;
const ROW = 27, STRIP = 11;

const HW_CSS = `
.hw{--sans:var(--font-geist-sans),Geist,system-ui,sans-serif;--mono:var(--font-geist-mono),'Geist Mono',ui-monospace,monospace}
.dark .hw .xc{--xc-bg:#101828}
.hw-line{margin:-2px 0 14px;padding-bottom:16px;border-bottom:1px solid var(--xc-rule);font:13px var(--sans);color:var(--xc-dim)}
.hw-bands{display:grid;grid-template-columns:minmax(0,1fr);gap:6px;position:relative}
.hw-bands canvas{display:block;width:100%;cursor:crosshair}
.hw-label{margin:6px 0 -4px;font:600 10px var(--mono);letter-spacing:.1em;text-transform:uppercase;color:var(--xc-accent)}
.hw-note{margin:0 0 4px;font:12.5px/1.45 var(--sans);color:var(--xc-dim);max-width:72ch}
.hw-foot{margin:0;font:12px var(--mono);color:var(--xc-dim)}
.hw-foot button{all:unset;cursor:pointer;color:var(--xc-accent);text-decoration:underline;text-underline-offset:2px}
.hw-foot button:focus-visible{outline:2px solid var(--xc-focus);outline-offset:2px}
`;

const span = (s: number) => (s < 90 ? `${Math.max(1, Math.round(s))}s` : s < 5400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} hr`);
const upFor = (s: number) => (s < 5400 ? `${Math.max(1, Math.round(s / 60))} min` : s < 2 * 86_400 ? `${Math.round(s / 3600)} hr` : `${Math.round(s / 86_400)} days`);
const share = (v: number) => `${Math.round(v * 100)} % of a core`;
const bucketWords = (s: number) => (s < 3600 ? `${s / 60} minutes` : s === 3600 ? 'an hour' : `${s / 3600} hours`);

interface Row { kind: 'service' | 'job'; name: string; cells?: [number, number][]; top?: number; runs?: [number, number, 0 | 1][] }

/** The rows under the chart: the busiest services, the jobs that ran the longest, and one row for every other job. */
function rowsOf(h: HardwareHistory): Row[] {
  const rows: Row[] = h.services.map((s) => ({ kind: 'service', name: s.name, cells: s.cells, top: s.top }));
  for (const job of h.jobs.slice(0, JOB_ROWS)) rows.push({ kind: 'job', name: job.name, runs: job.runs });
  const rest = h.jobs.slice(JOB_ROWS);
  if (rest.length) rows.push({ kind: 'job', name: `${rest.length} other job${rest.length === 1 ? '' : 's'}`, runs: rest.flatMap((j) => j.runs) });
  return rows;
}

/** What was running in the stretch [a, b] seconds: for the box that reads the time pointed at. */
function runningIn(h: HardwareHistory, a: number, b: number): TipExtras {
  const ran: { seconds: number; row: TipExtras['rows'][number] }[] = [];
  for (const job of h.jobs) {
    let seconds = 0, failed = false;
    for (const [start, length, ok] of job.runs) {
      const over = Math.min(b, start + Math.max(length, 1)) - Math.max(a, start);
      if (over > 0) { seconds += over; if (!ok) failed = true; }
    }
    if (seconds > 0) ran.push({ seconds, row: { colour: failed ? 'var(--xc-s8)' : 'var(--xc-accent)', name: job.name, value: span(seconds) } });
  }
  const rows = ran.sort((x, y) => y.seconds - x.seconds).map((r) => r.row);
  for (const service of h.services) {
    const cell = service.cells.find(([t]) => t <= (a + b) / 2 && (a + b) / 2 < t + h.bucket);
    if (cell && cell[1] >= 0.02) rows.push({ colour: 'var(--xc-ink)', name: service.name, value: share(cell[1]) });
  }
  return { title: rows.length ? 'running then' : 'nothing recorded as running', rows: rows.slice(0, 8) };
}

/**
 * What was running, under the chart and on its clock: it follows the chart when it is moved and marks the time
 * pointed at, on the chart or here.
 */
function HardwareBands({ h, group, engine }: { h: HardwareHistory; group: ChartGroup; engine: () => ChartEngine | null }) {
  const canvas = React.useRef<HTMLCanvasElement>(null);
  const rows = React.useMemo(() => rowsOf(h), [h]);
  const [tip, setTip] = React.useState<{ x: number; left: number; extras: TipExtras } | null>(null);
  const view = React.useCallback((): [number, number] => engine()?.xView() ?? [h.from, h.to], [engine, h]);

  const paint = React.useCallback(() => {
    const c = canvas.current;
    if (!c) return;
    const width = c.clientWidth, height = rows.length * ROW + 2;
    if (width < 40) return;
    const cs = getComputedStyle(c), tok = (name: string) => cs.getPropertyValue(name).trim();
    const dpr = window.devicePixelRatio || 1, ctx = c.getContext('2d');
    if (!ctx) return;
    if (c.width !== Math.round(width * dpr) || c.height !== Math.round(height * dpr)) { c.width = Math.round(width * dpr); c.height = Math.round(height * dpr); c.style.height = `${height}px`; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, width, height);
    const [ua, ub] = view(), l = PLOT_LEFT, w = width - PLOT_LEFT - PLOT_RIGHT;
    const X = (u: number) => l + w * (u - ua) / (ub - ua);
    const ink = tok('--xc-ink'), dim = tok('--xc-dim'), rule = tok('--xc-rule'), accent = tok('--xc-accent'), bad = tok('--xc-s8');
    ctx.font = `600 9.5px ${tok('--mono') || 'ui-monospace, monospace'}`; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    rows.forEach((row, i) => {
      const y = i * ROW + ROW - STRIP - 2;
      ctx.globalAlpha = 1; ctx.fillStyle = dim; ctx.fillText(row.name.toUpperCase(), l, y - 4);
      ctx.fillStyle = rule; ctx.fillRect(l, y, w, STRIP);
      ctx.save(); ctx.beginPath(); ctx.rect(l, y, w, STRIP); ctx.clip();
      if (row.kind === 'service') {
        ctx.fillStyle = ink;
        for (const [t, v] of row.cells!) { ctx.globalAlpha = 0.06 + 0.8 * Math.sqrt(v / (row.top || 1)); ctx.fillRect(X(t), y, Math.max(1, X(t + h.bucket) - X(t)) + 0.5, STRIP); }
      } else {
        ctx.globalAlpha = 0.9;
        for (const [start, length, ok] of row.runs!) { ctx.fillStyle = ok ? accent : bad; ctx.fillRect(X(start), y, Math.max(1.5, X(start + length) - X(start)), STRIP); }
      }
      ctx.restore();
    });
    ctx.globalAlpha = 1;
    const cursor = group.cursor;
    if (cursor && cursor.x >= ua && cursor.x <= ub) { const x = Math.round(X(cursor.x)) + 0.5; ctx.strokeStyle = dim; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke(); }
  }, [rows, view, group, h.bucket]);

  React.useEffect(() => {
    let frame = 0;
    const draw = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; paint(); }); };
    draw();
    group.watchers.add(draw);
    const observer = typeof ResizeObserver !== 'undefined' && canvas.current ? new ResizeObserver(draw) : null;
    if (observer && canvas.current) observer.observe(canvas.current);
    return () => { group.watchers.delete(draw); observer?.disconnect(); cancelAnimationFrame(frame); };
  }, [paint, group]);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect(), px = e.clientX - box.left, w = box.width - PLOT_LEFT - PLOT_RIGHT;
    if (px < PLOT_LEFT || px > PLOT_LEFT + w) { leave(); return; }
    const [ua, ub] = view(), x = ua + (ub - ua) * (px - PLOT_LEFT) / w, half = Math.max(h.bucket, (ub - ua) / w * 3) / 2;
    group.cursor = { from: null, x };
    group.drawAll();
    setTip({ x, left: px + 16 + 230 > box.width ? Math.max(0, px - 16 - 230) : px + 16, extras: runningIn(h, x - half, x + half) });
  };
  const leave = () => { if (group.cursor?.from === null) { group.cursor = null; group.drawAll(); } setTip(null); };

  if (rows.length === 0) return null;
  return (
    <div className="hw-bands">
      <p className="hw-label">What was running</p>
      <canvas ref={canvas} onPointerMove={point} onPointerDown={point} onPointerLeave={leave} role="img"
        aria-label={`What was running: ${rows.map((r) => r.name).join(', ')}.`} />
      {tip && (
        <div className="xc-tip" style={{ left: tip.left, top: 22, width: 230 }}>
          <div className="xc-at">{clockDay(tip.x)}, {clockTime(tip.x)}</div>
          <div className="xc-at">{tip.extras.title}</div>
          {tip.extras.rows.map((r) => (
            <div key={`${r.name}:${r.colour}`} className="xc-row"><i className="sq" style={{ '--c': r.colour } as React.CSSProperties} /><span>{r.name}</span><b>{r.value}</b></div>
          ))}
        </div>
      )}
      <p className="hw-note">A block is one run of a scheduled job, red when it failed. A service&rsquo;s band is darker the more processor it used.</p>
    </div>
  );
}

/** The chart the engine draws from a reading of the machine's history. */
function chartOf(v: HardwareView): MonitorChart {
  const h = v.history, any = h.peak.length > 0;
  const starts = h.since !== null && h.since > h.from + h.bucket ? ` Readings start ${clockDay(h.since)}.` : '';
  return {
    key: `hardware-heat:${v.range}`, title: 'CPU temperature (°C)', metrics: [], x: 'time', runs: '', lineBy: 'metric', log: false, good: 'down',
    caption: 'The processor’s own sensor on the machine that runs the Journal, read once a minute.',
    marks: v.marks,
    series: any ? [{ name: 'Average', run: '', metric: '', points: h.average }, { name: 'Peak', run: '', metric: '', points: h.peak }] : [],
    clock: {
      unit: '°C', gap: h.bucket * 2.5, events: h.events, span: [h.from, h.to],
      why: `Each point is ${bucketWords(h.bucket)}: the hottest reading in it, and the average. A break in the line means the machine was off or the Journal was not running.${starts}`,
    },
  };
}

function HardwareChart({ v, range, onRange }: { v: HardwareView; range: RangeId; onRange: (id: RangeId) => void }) {
  const [group] = React.useState(() => new ChartGroup());
  const host = React.useRef<HTMLDivElement>(null);
  const engine = React.useRef<ChartEngine | null>(null);
  const [slots, setSlots] = React.useState<{ pick: HTMLElement; bands: HTMLElement } | null>(null);
  React.useEffect(() => {
    const made = new ChartEngine(host.current!, group);
    engine.current = made;
    // The stretch's buttons sit in the chart's own head, before "Adjust"; the bands sit over its caption.
    const pick = document.createElement('div');
    pick.className = 'xc-pick'; pick.setAttribute('role', 'group'); pick.setAttribute('aria-label', 'Stretch');
    made.root.querySelector('.xc-right')?.prepend(pick);
    const bands = document.createElement('div');
    made.root.insertBefore(bands, made.root.querySelector('figcaption'));
    setSlots({ pick, bands });
    return () => { made.destroy(); engine.current = null; setSlots(null); };
  }, [group]);
  const chart = React.useMemo(() => chartOf(v), [v]);
  React.useEffect(() => {
    const made = engine.current;
    if (!made) return;
    const h = v.history;
    made.extras = (x) => runningIn(h, Math.floor(x / h.bucket) * h.bucket, Math.floor(x / h.bucket) * h.bucket + h.bucket);
    made.update(chart);
    group.drawAll();
  }, [chart, v, group]);
  const current = React.useCallback(() => engine.current, []);
  return (
    <>
      <div ref={host} className="xc-host" data-chart="hardware-heat" />
      {slots && createPortal(v.ranges.map((r) => (
        <button key={r.id} type="button" aria-pressed={r.id === range} onClick={() => { group.xr = null; onRange(r.id); }}>{r.label}</button>
      )), slots.pick)}
      {slots && createPortal(<HardwareBands h={v.history} group={group} engine={current} />, slots.bands)}
    </>
  );
}

export function HardwareSection() {
  const [range, setRange] = React.useState<RangeId>('d1');
  const [view, setView] = React.useState<HardwareView>();
  const [paused, setPaused] = React.useState(false);
  const [now, setNow] = React.useState(() => Date.now());

  const load = React.useCallback((asked: RangeId) => {
    if (document.visibilityState !== 'visible') return;
    fetch(`/api/uptime/hardware?range=${asked}`, { cache: 'no-store' }).then((r) => r.json())
      .then((json) => { if (json.success) setView(json.data as HardwareView); })
      .catch(() => {})
      .finally(() => setNow(Date.now()));
  }, []);
  React.useEffect(() => {
    load(range);
    if (paused) return;
    const timer = window.setInterval(() => load(range), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [load, range, paused]);
  React.useEffect(() => { const tick = window.setInterval(() => setNow(Date.now()), 5_000); return () => window.clearInterval(tick); }, []);

  if (!view) return null;
  const f = view.facts, n = view.now, degrees = (c: number) => `${Math.round(c)}°C`;
  const tiles: [string, string][] = [];
  if (n.cpu !== null) tiles.push([degrees(n.cpu), 'CPU now']);
  if (n.peakToday !== null) tiles.push([degrees(n.peakToday), 'CPU peak today']);
  if (n.gpu !== null) tiles.push([degrees(n.gpu), 'GPU']);
  if (n.disk !== null) tiles.push([degrees(n.disk), 'SSD']);
  const line = [
    `Load ${n.load.toFixed(2)} on ${f.threads} threads`,
    `memory ${(n.mem / 1024).toFixed(1)} of ${(f.memTotal / 1024).toFixed(1)} GB`,
    f.battery ? `battery ${f.battery.percent} %${f.battery.onAc ? ', on AC' : ', not charging'}` : '',
    n.turbo === null ? '' : `turbo boost ${n.turbo ? 'on' : 'off'}`,
  ].filter(Boolean).join(' · ');
  const ago = Math.max(0, Math.round((now - view.readAt) / 1000));
  return (
    <section id="hardware" className="hw mt-6 scroll-mt-[calc(var(--app-header-h)+1rem)] overflow-hidden rounded-md border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
      <style>{CHART_CSS + HW_CSS}</style>
      <div className="flex items-center justify-between gap-3 border-b border-gray-200 px-4 py-4 sm:px-8 dark:border-gray-800">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Hardware</h2>
          <p className="mt-0.5 text-sm text-gray-500 dark:text-gray-400">
            {[f.host, f.model, f.processor, `up ${upFor(view.upSeconds)}`].filter(Boolean).join(' · ')}
          </p>
        </div>
        {view.status === 'operational'
          ? <span className="shrink-0 text-sm sm:text-base text-[#2fcc66]">Operational</span>
          : <span className="shrink-0 text-sm sm:text-base text-[#d4ac0d]">Running Hot</span>}
      </div>
      <div className="px-4 py-5 sm:px-8">
        <div className="xc">
          {tiles.length > 0 && (
            <div className="xc-flat">{tiles.map(([value, label]) => <div key={label}><b>{value}</b><span>{label}</span></div>)}</div>
          )}
          <p className="hw-line">{line}</p>
        </div>
        <HardwareChart v={view} range={range} onRange={setRange} />
        <div className="xc" style={{ marginTop: 10 }}>
          <p className="hw-foot">
            Updated {ago < 60 ? `${ago}s` : `${Math.round(ago / 60)} min`} ago ·{' '}
            <button type="button" onClick={() => setPaused((on) => !on)}>{paused ? 'Resume' : 'Pause'}</button>
          </p>
        </div>
      </div>
    </section>
  );
}
