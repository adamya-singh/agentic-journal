'use client';

// The top of an experiment's Write-up tab when it has a launch plan: ready to queue, with the one button that sends
// all its jobs to the GPU's queue; once sent, where it is in line or how far it has run, and its key charts, live,
// each with a line saying what it means. The plan, the sending and the charts are lib/experiments/launches.ts's and
// launch-pc.ts's; this only shows them.
import React from 'react';
import type { Experiment, Writeup } from '@/lib/experiments/types';
import type { MonitorChart, MonitorView, Position } from '@/lib/experiments/launches';
import { Lines, type LinesFigure } from './ExperimentPost';
import { clock, span } from './GpuQueue';

const EVERY_MS = 45_000;
// Up to eight lines get a colour of their own; more are thin and grey.
const COLOURS = ['#a8541c', '#3d6fa3', '#2f7d4f', '#c98a1a', '#8a5cc2', '#c2452d', '#1f8a8a', '#d9a57e'];
const GREY = '#a3aec6';

type Change = (body: Record<string, unknown>) => Promise<string | void>;

/** The launch panel's view: undefined while it loads, null when the experiment has no plan. Read every 45 s while in view and not paused. */
function useMonitor(id: string, live: boolean): [MonitorView | null | undefined, (view: MonitorView | null) => void, () => void] {
  const [view, setView] = React.useState<MonitorView | null | undefined>(undefined);
  const load = React.useCallback(() => {
    if (document.visibilityState !== 'visible') return;
    fetch(`/api/experiments/launch?id=${encodeURIComponent(id)}`, { cache: 'no-store' }).then((r) => r.json())
      .then((json) => { if (json.success) setView(json.data as MonitorView | null); else setView((was) => was ?? null); })
      .catch(() => setView((was) => was ?? null));
  }, [id]);
  React.useEffect(() => {
    load();
    document.addEventListener('visibilitychange', load);
    return () => document.removeEventListener('visibilitychange', load);
  }, [load]);
  const polling = live && !!view;
  React.useEffect(() => {
    if (!polling) return;
    const timer = window.setInterval(load, EVERY_MS);
    return () => window.clearInterval(timer);
  }, [load, polling]);
  return [view, setView, load];
}

const when = (iso: string) => {
  const at = new Date(iso);
  if (!Number.isFinite(at.getTime())) return iso;
  return `${at.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
};
const about = (at: number | null, now: number) => (at === null ? '' : at <= now + 60_000 ? 'right away' : `about ${clock(at, now)}`);
/** "abr-train-lr1_s202" is "train lr1 s202". */
const jobWords = (label: string) => (label.includes('-') ? label.slice(label.indexOf('-') + 1) : label).replace(/[-_]+/g, ' ');
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Where it stands, in one line, from the launch and the queue. */
function statusLine(m: MonitorView, now: number): { head: string; rest: string; finished: boolean; live: boolean } {
  const l = m.launch, q = m.queue, jobs = l.plan.jobs;
  if (l.state === 'ready') return { head: 'Ready to queue', rest: `${plural(jobs, 'job')} · about ${Math.round(l.plan.gpuHours)} GPU hours`, finished: false, live: false };
  if (l.state === 'sending') return { head: 'Sending to the PC…', rest: '', finished: false, live: true };
  if (l.state === 'failed') return { head: 'Not queued', rest: `${l.error.replace(/\.$/, '')}. Nothing was sent.`, finished: false, live: false };
  if (l.state === 'unknown') return { head: 'Sent', rest: "but the PC's answer was lost.", finished: false, live: false };
  const ids = l.jobs!, range = `jobs ${ids.first}–${ids.last}`, next = l.position === 'next' ? ' · put next in line' : '';
  if (!q.ok) return { head: 'Queued', rest: `${range}${next} · the queue can't be read just now`, finished: false, live: true };
  const node = q.node, done = q.jobs?.done ?? 0;
  if (node?.running && node.current) {
    const left = node.leftSeconds === null ? '' : ` · about ${span(node.leftSeconds)} left`;
    return { head: 'Running', rest: `job ${node.current.id} (${jobWords(node.current.label) || 'job'}) · ${done} of ${jobs} done${left}`, finished: false, live: true };
  }
  if (node) {
    const starts = node.startsAt === null ? '' : ` · starts ${about(node.startsAt, now)}`;
    return { head: 'Queued', rest: `${range}${next} · ${q.ahead} ahead${starts}`, finished: false, live: true };
  }
  if (q.jobs?.analysis === 'done') return { head: 'Finished', rest: `${done} of ${jobs} jobs · analysis ran`, finished: true, live: false };
  if (q.jobs?.analysis === 'failed') return { head: 'Finished', rest: `${done} of ${jobs} jobs · the analysis failed`, finished: true, live: false };
  return { head: 'Queued', rest: `${range}${next} · not in the queue's list any more`, finished: false, live: false };
}

/** One live chart: its lines coloured by run (or metric), its caption under it, and its runs' W&B links. */
function LiveChart({ chart, order, wandb }: { chart: MonitorChart; order: string[]; wandb: Map<string, string> }) {
  const has = chart.series.length > 0;
  const keyOf = (s: MonitorChart['series'][number]) => (chart.lineBy === 'run' ? s.run : s.metric);
  const keys = [...new Set([...order, ...chart.series.map(keyOf)])].filter((key) => chart.series.some((s) => keyOf(s) === key));
  const lines = chart.series.map((s) => {
    const index = keys.indexOf(keyOf(s));
    const coloured = keys.length <= COLOURS.length || index < COLOURS.length;
    return { name: s.name, tone: 'grey' as const, colour: coloured ? COLOURS[index % COLOURS.length] : GREY, dashed: false, thin: !coloured, points: s.points, end: '' };
  }).sort((a, b) => Number(b.thin) - Number(a.thin));   // the grey ones under the coloured ones
  const figure: LinesFigure = { type: 'lines', x: chart.x.split('/').pop() || chart.x, log: chart.log, series: lines, marks: chart.marks, callouts: [] };
  const links = [...new Set(chart.series.map((s) => s.run))].filter((run) => wandb.get(run)).slice(0, 6);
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

function Charts({ m, now, live, setLive }: { m: MonitorView; now: number; live: boolean; setLive: (on: boolean) => void }) {
  if (m.charts.length === 0) return null;
  const order = m.runs.map((run) => run.name);
  const wandb = new Map(m.runs.map((run) => [run.name, run.wandbUrl]));
  const logged = m.charts.some((c) => c.series.length > 0);
  return (
    <div className="xw-live">
      {m.queue.jobs && m.queue.jobs.failed > 0 && <p className="xw-err">{plural(m.queue.jobs.failed, 'job')} failed: {m.queue.jobs.failedLabels.join(', ')}</p>}
      {m.stale && <p className="xw-stale">The PC did not answer. These are the charts read {span((now - m.readAt) / 1000)} ago.</p>}
      {!m.stale && m.error && <p className="xw-dim">The charts could not be read: {m.error}</p>}
      {logged
        ? <div className="xw-grid">{m.charts.map((chart) => <LiveChart key={chart.key} chart={chart} order={order} wandb={wandb} />)}</div>
        : !m.error && <p className="xw-dim">No run has logged yet; charts appear with the first one.</p>}
      <p className="xw-foot">
        {m.readAt > 0 ? <>Updated {span((now - m.readAt) / 1000)} ago</> : 'Not read yet'}
        {' · '}<button type="button" className="xw-link" onClick={() => setLive(!live)}>{live ? 'Pause' : 'Resume'}</button>
      </p>
    </div>
  );
}

export function LaunchPanel({ experiment: e, writeup: w, onChange }: { experiment: Experiment; writeup: Writeup | null | undefined; onChange: Change }) {
  const [live, setLive] = React.useState(true);
  const [m, setM, load] = useMonitor(e.id, live);
  const [confirming, setConfirming] = React.useState(false);
  const [position, setPosition] = React.useState<Position>('end');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => { const tick = window.setInterval(() => setNow(Date.now()), 5_000); return () => window.clearInterval(tick); }, []);
  if (!m) return null;
  const l = m.launch, plan = l.plan;

  const act = async (action: 'send' | 'check') => {
    setBusy(true);
    setError('');
    setM({ ...m, launch: { ...l, state: 'sending' } });
    try {
      const json = await fetch('/api/experiments/launch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: e.id, action, planSha: l.planSha, position }) }).then((r) => r.json());
      if (!json.success) setError(json.error || 'That did not go through.');
      // Queued makes the experiment running: the record is read again (an empty change answers with it).
      else if (json.data?.state === 'queued') await onChange({ op: 'update', id: e.id, patch: {} });
    } catch {
      setError('The Journal did not answer. Read the panel again before trying.');
    }
    setConfirming(false);
    setBusy(false);
    load();
  };

  const line = statusLine(m, now);
  const sendable = l.state === 'ready' || (l.state === 'failed' && l.retry);
  const status = <div className={`xw-status${line.live ? ' live' : ''}`}><b>{line.head}</b><span>{line.rest}</span></div>;
  const charts = l.state === 'queued' ? <Charts m={m} now={now} live={live} setLive={setLive} /> : null;

  // After the analysis ran and the write-up is written, the panel is one line; the charts stay a press away.
  if (line.finished && w?.post) {
    return (
      <details className="xw-launch fold">
        <summary><b>{line.head}</b> · {line.rest}</summary>
        {charts}
      </details>
    );
  }
  const q = m.queue;
  const startAt = position === 'next' ? q.nextAt : q.startsAt;
  const where = !q.ok ? 'The queue could not be read just now, so it is not known what they go behind.'
    : position === 'next' ? `They go next, after the job running now${startAt !== null ? `, and should start ${about(startAt, now)}` : ''}.`
    : q.ahead === 0 ? 'Nothing is waiting: they start right away.'
    : `They go behind ${plural(q.ahead, 'waiting job')}${startAt !== null ? ` and should start ${about(startAt, now)}` : ''}.`;

  return (
    <section className="xw-launch" aria-label="Launch">
      {status}
      {l.state === 'ready' && plan.rehearsal.at && (
        <p className="xw-dim">
          Rehearsed {when(plan.rehearsal.at)}{plan.rehearsal.checks.length > 0 ? ': ' : '.'}
          {plan.rehearsal.checks.map((c, i) => <React.Fragment key={c.text}>{i > 0 && ' · '}<span className={c.ok ? undefined : 'xw-no'}>{c.ok ? '' : '! '}{c.text}</span></React.Fragment>)}
        </p>
      )}
      {l.state === 'ready' && plan.stages.length > 0 && (
        <details className="xw-fold">
          <summary>{plural(plan.stages.length, 'stage')}</summary>
          <div className="xw-tw"><table>
            <thead><tr><th>Stage</th><th>Jobs</th><th>GPU hours</th></tr></thead>
            <tbody>{plan.stages.map((s) => <tr key={s.name}><th scope="row">{s.name}</th><td>{s.jobs}</td><td>{+s.hours.toFixed(1)}</td></tr>)}</tbody>
          </table></div>
        </details>
      )}
      {l.state === 'ready' && l.error && <p className="xw-err">{l.error}</p>}
      {sendable && !confirming && (
        <div className="xw-acts">
          <button type="button" className="xw-b go" disabled={!!m.blocked || busy} onClick={() => setConfirming(true)}>
            {l.state === 'failed' ? 'Try again' : `Send all ${plan.jobs} jobs to the queue`}
          </button>
          {m.blocked && <span className="xw-dim">{m.blocked}.</span>}
        </div>
      )}
      {sendable && confirming && (
        <div className="xw-confirm" role="group" aria-label="Queue them?">
          <div className="xw-seg" role="radiogroup" aria-label="Where in the queue">
            <button type="button" role="radio" aria-checked={position === 'end'} onClick={() => setPosition('end')}>End of the queue</button>
            <button type="button" role="radio" aria-checked={position === 'next'} onClick={() => setPosition('next')}>Next after the job running now</button>
          </div>
          <p>Queue {plural(plan.jobs, 'job')} on the PC? {where} This runs <code>{[plan.script, ...plan.args].join(' ')}</code> once.</p>
          <div className="xw-acts">
            <button type="button" className="xw-b go" disabled={busy} onClick={() => void act('send')}>Queue them</button>
            <button type="button" className="xw-b" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
          </div>
        </div>
      )}
      {l.state === 'unknown' && (
        <div className="xw-acts">
          <button type="button" className="xw-b go" disabled={busy} onClick={() => void act('check')}>Check again</button>
          {l.error.replace("Sent, but the PC's answer was lost.", '').trim() !== '' && <span className="xw-dim">{l.error.replace("Sent, but the PC's answer was lost.", '').trim()}</span>}
        </div>
      )}
      {error !== '' && <p className="xw-err" role="alert">{error}</p>}
      {charts}
    </section>
  );
}
