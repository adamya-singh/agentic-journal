'use client';

// On the GPU: the training machine's queue as a line of experiments, the one on the GPU at the left, then who is
// next, each a box that opens its experiment's workspace. The line is read from the machine's task spooler
// (lib/experiments/queue.ts); the times with "about" are estimates from how long finished jobs of the same kind took.
// One GPU serves every project, so the line is the same whichever project shows: a place of another project carries
// that project's name and is drawn a little quieter, and pressing it shows that project.
import React from 'react';
import { planNumber, shownNumber, type Direction, type Experiment, type ExperimentsView, type ProjectSummary } from '@/lib/experiments/types';
import type { GpuQueueView, QueueNode, QueueStage } from '@/lib/experiments/queue';
import { HUES } from './experiments-css';
import { SceneCanvas } from './SceneCanvas';

const EVERY_MS = 20_000;
const MANY: Record<string, string> = { eval: 'evaluations', train: 'trainings', capture: 'captures' };
const ONE: Record<string, string> = { eval: 'evaluation', train: 'training' };

const stageName = (stage: QueueStage) => (stage.total > 1 ? `${stage.total} ${MANY[stage.name] ?? stage.name}` : ONE[stage.name] ?? stage.name);
/** "4 m", "1 h 50 m", "31 h", "5 d 13 h". */
export function span(seconds: number): string {
  const minutes = Math.max(0, Math.round(seconds / 60));
  if (minutes < 1) return `${Math.max(0, Math.round(seconds))} s`;
  if (minutes < 60) return `${minutes} m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 10) return minutes % 60 === 0 ? `${hours} h` : `${hours} h ${minutes % 60} m`;
  if (hours < 48) return `${Math.round(minutes / 60)} h`;
  return `${Math.floor(hours / 24)} d ${hours % 24} h`;
}
/** "03:20" today, "Mon 10:20" this week, "Dec 7" after that. */
export function clock(at: number, now: number): string {
  const when = new Date(at), today = new Date(now);
  const time = `${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`;
  if (when.toDateString() === today.toDateString()) return time;
  if (Math.abs(at - now) < 6 * 86_400_000) return `${when.toLocaleDateString('en-US', { weekday: 'short' })} ${time}`;
  return when.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
const pipStyle = (stage: QueueStage): React.CSSProperties => {
  const done = (stage.done + stage.failed) / stage.total * 100, colour = stage.failed > 0 ? 'var(--gq-bad)' : stage.running ? 'var(--gq-run)' : 'var(--gq-done)';
  return done <= 0 ? {} : { background: `linear-gradient(90deg,${colour} ${done}%,var(--gq-rest) ${done}%)` };
};

/** The projects not showing, for the places of theirs: every project's name, and the records of the others. */
export interface Others { projects: ProjectSummary[]; views: Record<string, ExperimentsView> }
/** Opens an experiment of a project: the showing one's in place, another's by showing that project first. */
export type OpenIn = (id: string, project: string) => void;

/**
 * Who a place on the GPU is for: the experiment, its direction and its project, and the project's name when it is not
 * the one showing. A place whose project the Journal could not tell is read against the showing record.
 */
export function placeOf(project: string | null, id: string | null, view: ExperimentsView, others: Others): { project: string; tag: string | null; experiment: Experiment | null; direction: Direction | undefined } {
  const whose = project ?? view.id, own = whose === view.id;
  const record = own ? view : others.views[whose] ?? null;
  const experiment = id === null || record === null ? null : record.experiments.find((e) => e.id === id) ?? null;
  const direction = experiment && record ? record.directions.find((d) => d.id === experiment.direction) : undefined;
  return { project: whose, tag: own ? null : others.projects.find((p) => p.id === whose)?.name ?? whose, experiment, direction };
}

/** One place in the GPU's line. */
export function QueuePlace({ node, place, next, view, others, now, onOpen }: { node: QueueNode; place: number; next: boolean; view: ExperimentsView; others: Others; now: number; onOpen: OpenIn }) {
  const { project, tag, experiment, direction } = placeOf(node.project, node.experiment, view, others);
  const stage = node.stages[node.stage];
  const left = node.jobs.total - node.jobs.done - node.jobs.failed;
  const state = node.running
    ? `Running${node.startedAt !== null ? ` · ${span((now - node.startedAt) / 1000)}` : ''}`
    : next ? 'Next' : 'Waiting';
  const inside = (
    <>
      <span className="gq-pos">{place}</span>
      <span className="gq-top">
        <span className="gq-pic xh-pic"><SceneCanvas scene={experiment?.picture || 'stack'} sharp={2} label="" /></span>
        <span className="gq-who">
          <span className="gq-brow">{experiment && shownNumber(experiment) !== '' && <b>{shownNumber(experiment)}</b>}{experiment && planNumber(experiment) !== '' && <span>{planNumber(experiment)}</span>}<span className="gq-state">{state}</span></span>
          <span className="gq-brow">{tag !== null && <span className="gq-proj">{tag}</span>}<span>{experiment ? direction?.name ?? 'No direction' : 'Not in the record'}</span></span>
        </span>
      </span>
      <span className="gq-q">{experiment ? experiment.question : node.name}</span>
      <span className="gq-pips" aria-hidden="true">{node.stages.map((s) => <i key={s.name} style={pipStyle(s)} />)}</span>
      {node.running && stage && (
        <span className="gq-now">
          <span className="gq-line">Stage {node.stage + 1} of {node.stages.length} · <b>{stageName(stage)}</b>{stage.total > 1 && ` · ${stage.done + stage.failed} of ${stage.total}`}</span>
          {node.current && <code>tsp {node.current.id} · {node.current.label || 'job'}{node.current.startedAt !== null && ` · ${span((now - node.current.startedAt) / 1000)}`}</code>}
        </span>
      )}
      {node.jobs.failed > 0 && <span className="gq-fail">{node.jobs.failed} failed or skipped</span>}
      {node.running
        ? <span className="gq-foot">
            <span>{node.startedAt !== null ? <>started <b>{clock(node.startedAt, now)}</b></> : <>{left} jobs left</>}</span>
            <span>{node.leftSeconds !== null ? <>about <b>{span(node.leftSeconds)}</b> left</> : node.startedAt !== null && <>{left} jobs left</>}</span>
          </span>
        : <span className="gq-foot">
            <span>{node.stages.length} stages · {node.leftSeconds !== null ? <>about <b>{span(node.leftSeconds)}</b></> : <><b>{left}</b> jobs</>}</span>
            {node.startsAt !== null && <span>starts about <b>{clock(node.startsAt, now)}</b></span>}
          </span>}
    </>
  );
  const style = { '--c': HUES[(direction?.hue ?? 9) % 10] } as React.CSSProperties;
  const words = `Place ${place} in line, ${node.running ? 'running now' : 'waiting'}: ${experiment ? `${tag !== null ? `${tag}, ` : ''}${shownNumber(experiment) === '' ? `a planned experiment${planNumber(experiment) === '' ? '' : ` (${planNumber(experiment)})`}` : `experiment ${shownNumber(experiment)}`}, ${experiment.question}` : node.name}`;
  return experiment
    ? <button type="button" className={`gq-node${node.running ? ' on' : ''}${tag === null ? '' : ' other'}`} style={style} aria-label={`${words}. ${tag === null ? 'Opens its workspace.' : `Shows ${tag} and opens its workspace.`}`} onClick={() => onOpen(experiment.id, project)}>{inside}</button>
    : <div className={`gq-node loose${node.running ? ' on' : ''}`} style={style} aria-label={words} title="The Journal could not tell which experiment these jobs belong to.">{inside}</div>;
}

export function GpuQueue({ view, others, onOpen, onOpenGpu }: { view: ExperimentsView; others: Others; onOpen: OpenIn; onOpenGpu: () => void }) {
  const [queue, setQueue] = React.useState<GpuQueueView | null>(null);
  const [now, setNow] = React.useState(() => Date.now());
  // Read on load, every 20 seconds while the tab is in view, and when it comes back.
  React.useEffect(() => {
    let gone = false;
    const load = () => {
      if (document.visibilityState !== 'visible') return;
      fetch('/api/experiments/queue', { cache: 'no-store' }).then((r) => r.json())
        .then((json) => { if (!gone && json.success) { setQueue(json.data as GpuQueueView); setNow(Date.now()); } })
        .catch(() => { /* the last reading stays, and its age shows */ });
    };
    load();
    const timer = window.setInterval(load, EVERY_MS), tick = window.setInterval(() => setNow(Date.now()), 5_000);
    document.addEventListener('visibilitychange', load);
    return () => { gone = true; window.clearInterval(timer); window.clearInterval(tick); document.removeEventListener('visibilitychange', load); };
  }, []);

  if (!queue) return null;
  const running = queue.nodes.filter((n) => n.running).length, waiting = queue.nodes.length - running;
  const headline = !queue.ok ? 'No reading.'
    : queue.nodes.length === 0 ? 'Nothing in line.'
    : `${running > 0 ? `${running} running` : 'Nothing running'}${waiting > 0 ? `, ${waiting} in line` : ''}.`;
  const age = Math.max(0, (now - queue.readAt) / 1000), stale = age > 90;
  const gpu = queue.gpu;
  return (
    <section className="gq" aria-label="The GPU's queue, the front of the line on the left">
      <div className="gq-in">
        <div className="gq-head">
          <h2>On the GPU. <em>{headline}</em></h2>
          <div className="gq-meta">
            <span className={`gq-live${queue.ok && !stale ? '' : ' off'}`}><i />{queue.ok ? 'read' : 'tried'} <b>{span(age)}</b> ago</span>
            {queue.ok && queue.jobsLeft > 0 && <span><b>{queue.jobsLeft}</b> jobs left</span>}
            {queue.freeAt !== null && <span>GPU free about <b>{clock(queue.freeAt, now)}</b></span>}
          </div>
          <p>{!queue.ok ? `${queue.error} The queue is read from ${queue.host} over ssh.`
            : queue.nodes.length === 0 ? 'No job is running or waiting on the training machine.'
            : 'Front of the line on the left. Press one to open its workspace; press the GPU for its history.'}</p>
        </div>
        {queue.ok && (
          <div className="gq-row">
            <button type="button" className={`gq-gpu${running > 0 ? '' : ' idle'}`} onClick={onOpenGpu} aria-label="The GPU. Opens its workspace: how it has been used over time.">
              <h3>{gpu?.name ?? 'GPU'}</h3>
              {gpu
                ? <>
                    <strong>{Math.round(gpu.busy)}<small>% busy</small></strong>
                    <span className="gq-bar"><i style={{ width: `${Math.min(100, Math.max(0, gpu.busy))}%` }} /></span>
                    <dl>
                      <dt>memory</dt><dd>{(gpu.memoryUsed / 1024).toFixed(1)}/{Math.round(gpu.memoryTotal / 1024)} GB</dd>
                      <dt>heat</dt><dd>{Math.round(gpu.heat)} °C</dd>
                      <dt>power</dt><dd>{Math.round(gpu.power)} W</dd>
                    </dl>
                  </>
                : <dl><dt>no reading</dt><dd /></dl>}
            </button>
            {queue.nodes.map((node, index) => (
              <React.Fragment key={node.key}>
                <span className={`gq-link${index === 0 && node.running ? ' hot' : ''}`} aria-hidden="true" />
                <QueuePlace node={node} place={index + 1} next={index === queue.nodes.findIndex((n) => !n.running)} view={view} others={others} now={now} onOpen={onOpen} />
              </React.Fragment>
            ))}
            {queue.nodes.length === 0 && <span className="gq-none">The GPU is idle.</span>}
          </div>
        )}
      </div>
    </section>
  );
}
