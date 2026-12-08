'use client';

// The GPU's workspace: what opens when he presses the GPU at the front of the queue. It is the workspace a task
// gets (TaskPane, under the id "exp-gpu"), whose one sheet is the GPU's history: every measure on one graph as a
// percent of its limit (memory of what the card has, heat of where it slows itself down, power of its cap; and of
// the machine around it the processors and its own memory), with
// the real values under the pointer, and under the graph what was on the GPU at each moment. The GPU serves every
// project: what was on it may be another project's experiment, named with its project, and pressing it shows that
// project and opens it.
import React from 'react';
import { TaskPane } from '@/components/sunrise/TaskPane';
import { experimentOfWorkspace, numbered, onGpuOf, shownLabel, shownNumber, type ExperimentsView } from '@/lib/experiments/types';
import type { GpuQueueView } from '@/lib/experiments/queue';
import type { GpuHistory, GpuPoint } from '@/lib/experiments/gpu-history';
import { HUES } from './experiments-css';
import { clock, placeOf, span, type OpenIn, type Others } from './GpuQueue';
import { short } from './naming';

type Week = { working: number; idle: number; unread: number; mostMemory: number; readings: number };
type Gpu = { queue: GpuQueueView; history: GpuHistory; week: Week };
type Limits = GpuHistory['limits'];

const EVERY_MS = 15_000;
const RANGES: [number, string, string][] = [[1, '1 h', 'the last hour'], [6, '6 h', 'the last 6 hours'], [24, '24 h', 'the last 24 hours'], [168, '7 d', 'the last 7 days'], [720, '30 d', 'the last 30 days']];
const gb = (mib: number) => (mib / 1024).toFixed(1);
/** Each measure: its colour, its real value in words, and where it stands against its limit (0 to 100). */
const MEASURES = [
  { key: 'busy', name: 'GPU', colour: '#f2b441', dash: '', value: (p: GpuPoint) => `${Math.round(p.busy)} %`, percent: (p: GpuPoint) => p.busy, limit: () => '' },
  { key: 'memory', name: 'GPU memory', colour: '#4cc3d9', dash: '', value: (p: GpuPoint, l: Limits) => `${gb(p.memory)} / ${Math.round(l.memory / 1024)} GB`, percent: (p: GpuPoint, l: Limits) => p.memory / l.memory * 100, limit: (l: Limits) => `${Math.round(l.memory / 1024)} GB` },
  { key: 'heat', name: 'Heat', colour: '#ee6f8c', dash: '', value: (p: GpuPoint) => `${Math.round(p.heat)} °C`, percent: (p: GpuPoint, l: Limits) => p.heat / l.heat * 100, limit: (l: Limits) => `${l.heat} °C` },
  { key: 'power', name: 'Power', colour: '#9d8cf7', dash: '', value: (p: GpuPoint) => `${Math.round(p.power)} W`, percent: (p: GpuPoint, l: Limits) => p.power / l.power * 100, limit: (l: Limits) => `${Math.round(l.power)} W` },
  { key: 'fan', name: 'Fan', colour: '#57c78a', dash: '', value: (p: GpuPoint) => (p.fan === null ? 'no reading' : `${Math.round(p.fan)} %`), percent: (p: GpuPoint) => p.fan, limit: () => '' },
  // The machine around the GPU. All its processors together, and the busiest one: a single pegged core is a few
  // percent of the machine and can still be what the GPU waits on.
  { key: 'cpu', name: 'CPU', colour: '#e9dcc6', dash: '', value: (p: GpuPoint, l: Limits) => (p.cpu === null ? 'no reading' : `${Math.round(p.cpu)} %${l.cores ? ` of ${l.cores} cores` : ''}`), percent: (p: GpuPoint) => p.cpu, limit: () => '' },
  { key: 'core', name: 'Busiest core', colour: '#f5804f', dash: '', value: (p: GpuPoint) => (p.core === null ? 'no reading' : `${Math.round(p.core)} %`), percent: (p: GpuPoint) => p.core, limit: () => '' },
  { key: 'ram', name: 'RAM', colour: '#b7c94a', dash: '', value: (p: GpuPoint, l: Limits) => (p.ram === null ? 'no reading' : `${gb(p.ram)}${l.ram > 0 ? ` / ${Math.round(l.ram / 1024)}` : ''} GB`), percent: (p: GpuPoint, l: Limits) => (p.ram === null || l.ram <= 0 ? null : p.ram / l.ram * 100), limit: (l: Limits) => (l.ram > 0 ? `${Math.round(l.ram / 1024)} GB` : '') },
] as const;
type Key = typeof MEASURES[number]['key'];
const within = (value: number) => Math.min(100, Math.max(0, value));

/** The GPU's readings and the queue, read again every 15 seconds while live and in view. */
function useGpu(hours: number, live: boolean): Gpu | null {
  const [gpu, setGpu] = React.useState<Gpu | null>(null);
  React.useEffect(() => {
    let gone = false;
    const load = () => {
      if (document.visibilityState !== 'visible') return;
      fetch(`/api/experiments/gpu?hours=${hours}`, { cache: 'no-store' }).then((r) => r.json())
        .then((json) => { if (!gone && json.success) setGpu(json.data as Gpu); })
        .catch(() => { /* what was read last stays */ });
    };
    load();
    if (!live) return () => { gone = true; };
    const timer = window.setInterval(load, EVERY_MS);
    document.addEventListener('visibilitychange', load);
    return () => { gone = true; window.clearInterval(timer); document.removeEventListener('visibilitychange', load); };
  }, [hours, live]);
  return gpu;
}

/**
 * Who was on the GPU, in words and in its direction's colour. The history keeps the first project's experiments by
 * their number ("62"), another project's with its id ("qwen:11"), and jobs not in any record as "~name".
 */
function onWords(on: string, view: ExperimentsView, others: Others): { id: string | null; project: string; label: string; words: string; colour: string } {
  const was = onGpuOf(on);
  if (!was || 'name' in was) return { id: null, project: view.id, label: '?', words: `${was ? was.name : on} (not in the record)`, colour: '#a3aec6' };
  // The history keeps an experiment by its key; it is shown by its number (one with none yet, by its planned number).
  const { project, id } = was, { tag, experiment, direction } = placeOf(project, id, view, others);
  const number = experiment ? shownLabel(experiment) : id;
  const label = tag === null ? number : number === '' ? project : `${project}:${number}`;
  const words = experiment ? `${tag === null ? '' : `${tag} `}${numbered(experiment, experiment.question)}` : `experiment ${tag === null ? id : `${tag} ${id}`}`;
  return { id: experiment ? id : null, project, label, words, colour: HUES[(direction?.hue ?? 9) % 10] };
}

const W = 1000, H = 320, LEFT = 46, RIGHT = 12, TOP = 10, BOTTOM = 8, STRIP = 26;

function HistorySheet({ gpu, view, others, hours, setHours, live, setLive, onGoto }: {
  gpu: Gpu | null; view: ExperimentsView; others: Others; hours: number; setHours: (hours: number) => void; live: boolean; setLive: (live: boolean) => void; onGoto: OpenIn;
}) {
  const [on, setOn] = React.useState<Set<Key>>(() => new Set<Key>(['busy']));
  const [table, setTable] = React.useState(false);
  const [hover, setHover] = React.useState<number | null>(null);   // 0 to 1 across the plot
  const plot = React.useRef<HTMLDivElement>(null);
  if (!gpu) return <div className="gh"><p className="gh-quiet">Reading the GPU…</p></div>;
  const { history, queue } = gpu, limits = history.limits, now = history.to;
  const shown = MEASURES.filter((m) => on.has(m.key));
  const x = (t: number) => LEFT + (t - history.from) / (history.to - history.from) * (W - LEFT - RIGHT);
  const y = (percent: number) => TOP + (1 - within(percent) / 100) * (H - TOP - BOTTOM);
  const points = history.points;
  const latest = [...points].reverse().find((p): p is GpuPoint => p !== null) ?? null;
  // The reading right now is the queue's; the graph's last point is a mean, a little behind it.
  const current: GpuPoint | null = queue.gpu ? { t: queue.readAt, busy: queue.gpu.busy, memory: queue.gpu.memoryUsed, heat: queue.gpu.heat, power: queue.gpu.power, fan: queue.gpu.fan, cpu: queue.machine?.cpu ?? null, ram: queue.machine?.ramUsed ?? null, core: queue.machine?.core ?? null } : null;
  /** A line through the points that were read. */
  const path = (m: typeof MEASURES[number]) => {
    // A missed reading or two does not break the line; a longer silence does. A reading alone is a dot.
    const reach = Math.max(2.5 * (history.to - history.from) / points.length, 150_000);
    let d = '', last: number | null = null;
    for (const p of points) {
      const value = p === null ? null : m.percent(p, limits);
      if (p === null || value === null) continue;
      d += `${last !== null && p.t - last <= reach ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(value).toFixed(1)}h0`;
      last = p.t;
    }
    return d;
  };
  const toggle = (key: Key) => setOn((before) => {
    const next = new Set(before);
    if (!next.delete(key)) next.add(key);
    return next.size === 0 ? before : next;
  });
  const index = hover === null ? null : Math.min(points.length - 1, Math.max(0, Math.round(hover * points.length - 0.5)));
  // The reading under the pointer, or the nearest one a step or two away.
  const under = index === null ? null : [0, -1, 1, -2, 2].map((step) => points[index + step] ?? null).find((p) => p !== null) ?? null;
  const hoverT = hover === null ? null : history.from + hover * (history.to - history.from);
  const underSpan = hoverT === null ? null : history.spans.find((s) => hoverT >= s.from - 30_000 && hoverT <= s.to + 30_000) ?? null;
  const move = (event: React.PointerEvent) => {
    const box = plot.current?.getBoundingClientRect();
    if (!box) return;
    const at = ((event.clientX - box.left) / box.width * W - LEFT) / (W - LEFT - RIGHT);
    setHover(at < 0 || at > 1 ? null : at);
  };
  // Ticks on whole steps of the clock.
  const step = { 1: 600_000, 6: 3_600_000, 24: 4 * 3_600_000, 168: 86_400_000, 720: 5 * 86_400_000 }[hours] ?? 3_600_000;
  const offset = new Date(now).getTimezoneOffset() * 60_000, ticks: number[] = [];
  for (let t = Math.ceil((history.from - offset) / step) * step + offset; t <= history.to; t += step) if (x(t) > LEFT + 20 && x(t) < W - RIGHT - 60) ticks.push(t);
  const tickWord = (t: number) => (hours >= 168 ? new Date(t).toLocaleDateString('en-US', hours > 168 ? { month: 'short', day: 'numeric' } : { weekday: 'short', day: 'numeric' }) : clock(t, now));
  const range = RANGES.find(([h]) => h === hours) ?? RANGES[1];
  const limitWords = shown.map((m) => (m.limit(limits) ? `${m.name === 'RAM' ? 'RAM' : m.name === 'GPU memory' ? 'GPU memory' : m.name.toLowerCase()} ${m.limit(limits)}` : '')).filter(Boolean);
  const rows = Array.from({ length: 13 }, (_, i) => points[Math.min(points.length - 1, Math.round((12 - i) / 12 * (points.length - 1)))]);

  return (
    <div className="gh">
      <h2>The GPU and its machine, <em>{range[2]}.</em></h2>
      <div className="gh-row">
        <div className="gh-seg" role="group" aria-label="How far back">
          {RANGES.map(([h, word]) => <button key={h} type="button" aria-pressed={h === hours} onClick={() => setHours(h)}>{word}</button>)}
        </div>
        <div className="gh-seg" role="group" aria-label="Graph or table">
          <button type="button" aria-pressed={!table} onClick={() => setTable(false)}>Graph</button>
          <button type="button" aria-pressed={table} onClick={() => setTable(true)}>Table</button>
        </div>
        <span className={`gh-live${live && queue.ok ? '' : ' off'}`}><i />{!queue.ok ? 'No answer' : live ? 'Live' : 'Paused'}</span>
        <button type="button" className="gh-btn" onClick={() => setLive(!live)}>{live ? 'Pause' : 'Resume'}</button>
      </div>
      <div className="gh-row" role="group" aria-label="What the graph shows">
        {MEASURES.map((m) => (
          <button key={m.key} type="button" className="gh-tog" aria-pressed={on.has(m.key)} style={{ '--c': m.colour } as React.CSSProperties} onClick={() => toggle(m.key)}>
            <i />{m.name}{current && <b>{m.value(current, limits)}</b>}
          </button>
        ))}
      </div>
      {!queue.ok && <p className="gh-quiet">{queue.error} The graph shows what was read before.</p>}
      {history.readings === 0
        ? <p className="gh-quiet">No readings in {range[2]}. {history.since === null ? 'The Journal has only just started keeping them, one every half minute: the graph fills in from now.' : `The oldest reading kept is from ${clock(history.since, now)}.`}</p>
        : table
          ? (
            <div className="gh-tablewrap">
              <table>
                <thead><tr><th>When</th>{MEASURES.map((m) => <th key={m.key}>{m.name}</th>)}</tr></thead>
                <tbody>{rows.map((p, i) => (p === null
                  ? <tr key={i}><td colSpan={MEASURES.length + 1}>no reading</td></tr>
                  : <tr key={i}><td>{clock(p.t, now)}</td>{MEASURES.map((m) => <td key={m.key}>{m.value(p, limits)}</td>)}</tr>))}</tbody>
              </table>
            </div>
          )
          : (
            <div className="gh-plot" ref={plot} onPointerMove={move} onPointerLeave={() => setHover(null)}>
              <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${shown.map((m) => m.name).join(', ')} over ${range[2]}, each as a percent of its limit`} preserveAspectRatio="none">
                {[0, 25, 50, 75, 100].map((tick) => <line key={tick} x1={LEFT} x2={W - RIGHT} y1={y(tick)} y2={y(tick)} stroke={tick === 100 ? 'rgba(255,210,168,.35)' : 'rgba(255,255,255,.08)'} strokeDasharray={tick === 100 ? '4 4' : undefined} vectorEffect="non-scaling-stroke" />)}
                {shown.map((m) => <path key={m.key} d={path(m)} fill="none" stroke={m.colour} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />)}
              </svg>
              {[0, 50, 100].map((tick) => <span key={tick} className="gh-y" style={{ top: `${y(tick) / H * 100}%` }}>{tick}{tick === 100 ? ' %' : ''}</span>)}
              {latest && shown.map((m) => { const value = m.percent(latest, limits); return value === null ? null : <span key={m.key} className="gh-dot end" style={{ left: `${x(latest.t) / W * 100}%`, top: `${y(value) / H * 100}%`, '--c': m.colour } as React.CSSProperties} />; })}
              {hover !== null && <span className="gh-cross" style={{ left: `${(LEFT + hover * (W - LEFT - RIGHT)) / W * 100}%` }} />}
              {under && shown.map((m) => { const value = m.percent(under, limits); return value === null ? null : <span key={m.key} className="gh-dot" style={{ left: `${x(under.t) / W * 100}%`, top: `${y(value) / H * 100}%`, '--c': m.colour } as React.CSSProperties} />; })}
              {hover !== null && hoverT !== null && (
                <div className="gh-tip" style={hover > 0.6 ? { right: `${(1 - (LEFT + hover * (W - LEFT - RIGHT)) / W) * 100 + 1.5}%` } : { left: `${(LEFT + hover * (W - LEFT - RIGHT)) / W * 100 + 1.5}%` }}>
                  <div className="t">{clock(hoverT, now)}</div>
                  {under
                    ? MEASURES.map((m) => { const value = m.percent(under, limits); return (
                      <div key={m.key} className={`r${on.has(m.key) ? '' : ' dim'}`} style={{ '--c': m.colour } as React.CSSProperties}><i />{m.name}<b>{m.value(under, limits)}</b><small>{value === null ? '' : `${Math.round(value)} %`}</small></div>
                    ); })
                    : <div className="r dim">No reading here.</div>}
                  <div className="on">{underSpan ? <>On it: <b>{onWords(underSpan.on, view, others).words}</b></> : under ? 'Nothing on it.' : ''}</div>
                </div>
              )}
            </div>
          )}
      {history.readings > 0 && !table && (
        <>
          <div className="gh-axis">{ticks.map((t) => <span key={t} style={{ left: `${x(t) / W * 100}%` }}>{tickWord(t)}</span>)}<span className="now" style={{ left: `${x(history.to) / W * 100}%` }}>now</span></div>
          <p className="gh-label">What was on it</p>
          <div className="gh-strip" style={{ height: STRIP }}>
            {history.spans.map((s) => {
              const who = onWords(s.on, view, others), left = x(s.from) / W * 100, width = Math.max(0.3, (x(s.to) - x(s.from)) / W * 100);
              const style = { left: `${left}%`, width: `${width}%`, background: who.colour } as React.CSSProperties;
              return who.id
                ? <button key={`${s.from}-${s.on}`} type="button" style={style} title={`${who.words}. Opens its workspace.`} onClick={() => onGoto(who.id!, who.project)}>{width > 3 ? who.label : ''}</button>
                : <span key={`${s.from}-${s.on}`} style={style} title={who.words}>{width > 3 ? who.label : ''}</span>;
            })}
          </div>
          <p className="gh-note">
            Every line is a percent of its own limit{limitWords.length > 0 ? `: 100 % is ${limitWords.join(', ')}` : ''}. Point at the graph for the real values.
            {history.since !== null && history.since > history.from + 60_000 && ` Readings start ${clock(history.since, now)}: nothing was kept before then.`}
          </p>
        </>
      )}
    </div>
  );
}

function Brief({ gpu, view, others, onGoto }: { gpu: Gpu | null; view: ExperimentsView; others: Others; onGoto: OpenIn }) {
  if (!gpu) return <div className="xp"><div className="xp-in"><p className="xp-d">Reading the GPU…</p></div></div>;
  const { queue, week, history } = gpu, card = queue.gpu, now = queue.readAt;
  const running = queue.nodes.find((n) => n.running), waiting = queue.nodes.filter((n) => !n.running);
  const first = running ? placeOf(running.project, running.experiment, view, others) : null, firstOne = first?.experiment ?? null;
  return (
    <div className="xp">
      <div className="xp-in">
        <div className={`gq-gpu gh-card${running ? '' : ' idle'}`}>
          <h3>{card?.name ?? 'GPU'} · right now</h3>
          {card
            ? <>
                <strong>{Math.round(card.busy)}<small>% busy</small></strong>
                <div className="gq-bar"><i style={{ width: `${within(card.busy)}%` }} /></div>
                <dl>
                  <dt>memory</dt><dd>{gb(card.memoryUsed)} / {Math.round(card.memoryTotal / 1024)} GB</dd>
                  <dt>heat</dt><dd>{Math.round(card.heat)} °C</dd>
                  <dt>power</dt><dd>{Math.round(card.power)} W{card.powerLimit !== null && ` of ${Math.round(card.powerLimit)}`}</dd>
                  {card.fan !== null && <><dt>fan</dt><dd>{Math.round(card.fan)} %</dd></>}
                  {queue.machine?.cpu != null && <><dt>cpu</dt><dd>{Math.round(queue.machine.cpu)} %{queue.machine.core !== null && ` · top core ${Math.round(queue.machine.core)} %`}</dd></>}
                  {queue.machine?.ramUsed != null && <><dt>ram</dt><dd>{gb(queue.machine.ramUsed)}{queue.machine.ramTotal !== null && ` / ${Math.round(queue.machine.ramTotal / 1024)}`} GB</dd></>}
                </dl>
              </>
            : <dl><dt>{queue.error || 'no reading'}</dt><dd /></dl>}
        </div>
        <div>
          <h3 className="xp-h">On it now</h3>
          {running
            ? first && firstOne
              ? <button type="button" className="gh-now" onClick={() => onGoto(firstOne.id, first.project)}>
                  <span className="row"><b>{first.tag !== null && `${first.tag} `}{shownNumber(firstOne)}</b> Running · stage {running.stage + 1} of {running.stages.length}</span>
                  <span className="q">{firstOne.question}</span>
                  <span className="sub">{running.leftSeconds !== null ? `about ${span(running.leftSeconds)} left · ` : ''}opens its workspace</span>
                </button>
              : <p className="xp-d">{running.name} (not in the record)</p>
            : <p className="xp-d">Nothing. The GPU is idle.</p>}
        </div>
        {waiting.length > 0 && (
          <div>
            <h3 className="xp-h">Next in line</h3>
            <p className="xp-rel">
              {waiting.map((node) => { const { project, tag, experiment: e } = placeOf(node.project, node.experiment, view, others); return (
                <span key={node.key} className="gh-next">
                  {e ? <button type="button" className="xp-link" title={e.question} onClick={() => onGoto(e.id, project)}>{tag !== null && `${tag} `}{short(e)}</button> : <b>{node.name}</b>}
                  {node.leftSeconds !== null ? ` about ${span(node.leftSeconds)}` : ` ${node.jobs.total - node.jobs.done - node.jobs.failed} jobs`}{node.startsAt !== null && `, from ${clock(node.startsAt, now)}`}
                </span>
              ); })}
            </p>
          </div>
        )}
        <div>
          <h3 className="xp-h">Last 7 days</h3>
          {week.readings === 0
            ? <p className="xp-d">No readings yet.</p>
            : <p className="xp-d">Working {span(week.working * 3600)}, idle {span(week.idle * 3600)}{week.unread >= 1 && `, not read ${span(week.unread * 3600)}`}. The most memory in use was {gb(week.mostMemory)} GB.</p>}
        </div>
        <p className="xp-rel">Read from {queue.host} every half minute and kept 30 days{history.since !== null && `; the oldest reading is from ${clock(history.since, now)}`}.</p>
      </div>
    </div>
  );
}

/** The GPU's workspace. `onGoto` opens an experiment's workspace in its place, showing its project first when that is another. */
export function GpuWorkspace({ view, others, onGoto, onClose }: { view: ExperimentsView; others: Others; onGoto: OpenIn; onClose: () => void }) {
  const [hours, setHours] = React.useState(6);
  const [live, setLive] = React.useState(true);
  const gpu = useGpu(hours, live);
  return (
    <TaskPane
      taskId="exp-gpu"
      data={view.sunrise}
      record
      briefHead={<Brief gpu={gpu} view={view} others={others} onGoto={onGoto} />}
      sheets={[{ id: 'history', label: 'History', tag: live ? 'live' : undefined, node: <HistorySheet gpu={gpu} view={view} others={others} hours={hours} setHours={setHours} live={live} setLive={setLive} onGoto={onGoto} /> }]}
      onClose={onClose}
      onGoto={(id) => { const found = experimentOfWorkspace(id); if (found) onGoto(found.id, found.project); }}
      onChanged={() => {}}
      onLetGo={() => {}}
      onUndo={() => {}}
    />
  );
}
