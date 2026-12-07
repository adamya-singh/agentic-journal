// Sending a launch to the training machine, and reading its charts back, over the same ssh the GPU's queue is read
// with (queue-read.ts). The Journal runs one fixed command there and nothing it is sent: the experiment's key (what
// the machine's tools name its files by: `<NN>` below; up to four digits, as a planned one's key is 9001 and up), a
// launch id it made itself and the position are checked here before the command is built. A request may name the
// experiment by its key or its number; the machine is always told the key.
//
//   send:   cd <root> && tools/journal_launch.sh send <NN> <launchId> <end|next>   prints `@@launch {json}`
//   check:  cd <root> && tools/journal_launch.sh check <NN> <launchId>             the same receipt, or "no receipt"
//   charts: cd <root> && tools/pc_read.sh 'tools/journal_metrics.py <NN>'          stdin a request, prints `@@metrics {json}`
//
// <root> is the project's checkout there (projects.ts's projectRoot: LAUNCH_ROOT for SO-ARM-101). Only a project
// whose checkout has these tools is ever sent or read; the others have no launch plans and no charts read from it.
//
// The charts go through the machine's read-only sandbox (pc_read.sh). They are read only while a page asks for them,
// kept 30 seconds, and the last ones read are kept on disk (monitor/<id>.json in the project's folder) for when it does not answer
// and for an experiment that is over, whose charts no longer change.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { PIPE_MARKER, inLoginShell, sshArgs, sshBinary, sshEnv } from '@/lib/code-agents/ssh';
import { writeJsonFileAtomic } from '../backend-data.ts';
import { ExperimentError, experimentKey, lookupExperiment, projectDir } from './store.ts';
import { projectRoot, requireProject } from './projects.ts';
import { FIRST_PROJECT, unstarted } from './types.ts';
import { chartsFor, wandbUrl, type ChartsView } from './charts.ts';
import { withBaseline } from './baseline.ts';
import { lastQueueJobs, queueHost, readGpuQueue } from './queue-read';
import {
  POSITIONS, beginSend, buildCharts, finishSend, launchJobs, launchNode, noLaunchTools, parseMetrics, parseReceipt, readLaunch, sendBlocked,
  type LaunchView, type LiveChart, type MonitorRun, type MonitorSeries, type MonitorView, type Position,
} from './launches.ts';

const SEND_TIMEOUT_MS = 120_000;
const CHECK_TIMEOUT_MS = 40_000;
const METRICS_TIMEOUT_MS = 60_000;
const METRICS_KEEP_MS = 30_000;
const MAX_POINTS = 300;

const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
/** The SO-ARM-101 checkout on the training machine. LAUNCH_ROOT names another. */
export { launchRoot } from './projects.ts';
/** Why sending is off here, or ''. LAUNCH_DISABLED=1 turns it off. */
export const launchDisabled = () => (process.env.LAUNCH_DISABLED === '1' ? 'Sending to the queue is turned off here' : '');

/** An experiment's key, as the training machine's tools take it: 2 to 4 digits (a planned one's key is 9001 and up). */
const ID = /^\d{2,4}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
function root(project: string): string {
  const dir = projectRoot(requireProject(project));
  if (!dir.startsWith('/') || /[\n\0]/.test(dir)) throw new ExperimentError(project === FIRST_PROJECT ? 'LAUNCH_ROOT must be an absolute path.' : `The checkout of project "${project}" must be an absolute path.`, 500);
  return dir;
}

/** The one command a send or a check runs there. The marker says the command had started, for when the answer is lost. */
export function launchCommand(action: 'send' | 'check', id: string, launchId: string, position: Position = 'end', project: string = FIRST_PROJECT): string {
  if (!ID.test(id)) throw new ExperimentError(`"${id}" is not an experiment number.`);
  if (!UUID.test(launchId)) throw new ExperimentError('The launch id is not a UUID.');
  if (!POSITIONS.includes(position)) throw new ExperimentError('Say where the jobs go: end or next.');
  return `printf '%s\\n' ${PIPE_MARKER}; cd ${shq(root(project))} && tools/journal_launch.sh ${action} ${id} ${launchId}${action === 'send' ? ` ${position}` : ''}`;
}
/** The one command the charts are read with. */
export function metricsCommand(id: string, project: string = FIRST_PROJECT): string {
  if (!ID.test(id)) throw new ExperimentError(`"${id}" is not an experiment number.`);
  return `printf '%s\\n' ${PIPE_MARKER}; cd ${shq(root(project))} && tools/pc_read.sh ${shq(`tools/journal_metrics.py ${id}`)}`;
}

interface Ran { stdout: string; code: number | null; timedOut: boolean }
/** Runs a script on the training machine, with `input` on its stdin. Never rejects. */
function onPc(script: string, input: string, timeoutMs: number): Promise<Ran> {
  return new Promise((resolve) => {
    const child = execFile(sshBinary(), sshArgs(queueHost(), inLoginShell(script)), { env: sshEnv(), timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 }, (error, stdout) => {
      const failed = error as (NodeJS.ErrnoException & { killed?: boolean; code?: number | string }) | null;
      resolve({ stdout: String(stdout), code: failed ? (typeof failed.code === 'number' ? failed.code : null) : 0, timedOut: !!failed?.killed });
    });
    child.stdin?.on('error', () => { /* a command that does not read its stdin */ });
    child.stdin?.end(input);
  });
}

/**
 * Sends a launch (or asks about one whose answer was lost) and records what came back. A second press while the
 * first is out is refused (409) before anything reaches the machine.
 */
export async function sendLaunch(asked: string, action: 'send' | 'check', sha: string, position: Position = 'end', options: { timeoutMs?: number; project?: string } = {}): Promise<LaunchView | null> {
  const project = options.project ?? FIRST_PROJECT;
  if (!ID.test(asked)) throw new ExperimentError(`"${asked}" is not an experiment number.`);
  const id = experimentKey(asked, project);
  const tools = noLaunchTools(project);
  if (tools) throw new ExperimentError(`${tools}.`, 409);
  if (action === 'send' && launchDisabled()) throw new ExperimentError(`${launchDisabled()}.`, 403);
  if (action === 'send' && !POSITIONS.includes(position)) throw new ExperimentError('Say where the jobs go: end or next.');
  const started = beginSend(id, action, sha, position, new Date(), project);
  let command: string;
  try { command = launchCommand(action, id, started.launchId, started.position, project); } catch (e) {
    finishSend(id, started.launchId, action, { silent: true, started: false, why: e instanceof Error ? e.message : '' }, new Date(), project);
    throw e;
  }
  const ran = await onPc(command, '', options.timeoutMs ?? (action === 'send' ? SEND_TIMEOUT_MS : CHECK_TIMEOUT_MS));
  const receipt = parseReceipt(ran.stdout, id);
  if (receipt) return finishSend(id, started.launchId, action, { receipt }, new Date(), project);
  const why = ran.timedOut ? 'It did not answer in time.' : ran.code === 255 ? `${queueHost()} could not be reached.`
    : ran.code !== null ? `The command ended (exit ${ran.code}) without a receipt.` : '';
  return finishSend(id, started.launchId, action, { silent: true, started: ran.stdout.includes(PIPE_MARKER), why }, new Date(), project);
}

// ---- The charts

/** `asked`: the metrics and x axes the charts read were for, so charts chosen again are read again. */
type Snapshot = { readAt: number; runs: MonitorRun[]; series: MonitorSeries[]; asked?: string };
const snapshotFile = (id: string, project: string) => path.join(projectDir(project), 'monitor', `${id}.json`);
function readSnapshot(id: string, project: string): Snapshot | null {
  try { return JSON.parse(fs.readFileSync(snapshotFile(id, project), 'utf8')) as Snapshot; } catch { return null; }
}
const askedOf = (charts: LiveChart[]) => JSON.stringify(charts.map((c) => [c.x, [...c.metrics].sort()]).sort());

type Read = { snapshot: Snapshot | null; error: string };
const kept = new Map<string, { at: number; asked: string; read: Promise<Read> }>();
/** For the tests: forget the charts read. */
export function forgetMetrics(): void { kept.clear(); }

async function readOnce(id: string, charts: LiveChart[], project: string): Promise<Read> {
  const metrics = [...new Set(charts.flatMap((c) => c.metrics))];
  const xs = [...new Set(charts.map((c) => c.x))];
  const runs = new Map<string, MonitorRun>(), series: MonitorSeries[] = [];
  let error = '';
  for (const x of xs) {
    const request = JSON.stringify({ metrics: metrics.filter((m) => charts.some((c) => c.x === x && c.metrics.includes(m))), x, maxPoints: MAX_POINTS });
    // MONITOR_METRICS_FIXTURE: a file holding what the machine would print, for a test instance.
    const fixture = process.env.MONITOR_METRICS_FIXTURE;
    const stdout = fixture ? await fs.promises.readFile(fixture, 'utf8').catch(() => '') : (await onPc(metricsCommand(id, project), request, METRICS_TIMEOUT_MS)).stdout;
    const read = parseMetrics(stdout);
    if (!read.ok) { error = stdout.includes(PIPE_MARKER) || fixture ? read.error : `${queueHost()} did not answer.`; break; }
    for (const run of read.runs) runs.set(run.name, run);
    series.push(...read.series);
  }
  if (error) return { snapshot: readSnapshot(id, project), error };
  const snapshot: Snapshot = { readAt: Date.now(), runs: [...runs.values()], series, asked: askedOf(charts) };
  writeJsonFileAtomic(snapshotFile(id, project), snapshot);
  return { snapshot, error: '' };
}
function readMetrics(id: string, charts: LiveChart[], fresh: boolean, project: string): Promise<Read> {
  const slot = `${project} ${id}`, asked = askedOf(charts), have = kept.get(slot);
  if (have && have.asked === asked && Date.now() - have.at < (fresh ? 3_000 : METRICS_KEEP_MS)) return have.read;
  const read = readOnce(id, charts, project);
  kept.set(slot, { at: Date.now(), asked, read });
  return read;
}

/**
 * What the charts band of an experiment's Write-up tab shows: where its runs are on W&B, and its charts with their
 * lines. While it is running they are read from the training machine (kept 30 seconds). Once it is over they are
 * read once and kept: the kept ones are shown until other charts are chosen or `fresh` asks to read again. Before
 * it has run nothing is read. null when no charts were chosen for it and it has no launch plan.
 */
export async function chartsView(asked: string, fresh = false, project: string = FIRST_PROJECT): Promise<ChartsView | null> {
  if (!ID.test(asked)) return null;
  const experiment = lookupExperiment(asked, project);
  const id = experiment?.id ?? asked;
  const found = experiment ? chartsFor(id, project) : null;
  if (!experiment || !found) return null;
  const { spec, source } = found;
  const started = !unstarted(experiment);
  const live = experiment.status === 'running';
  const base = { source, wandb: spec.wandb, wandbUrl: wandbUrl(spec.wandb), started, live };
  const empty = { ...base, runs: [], charts: spec.charts.map((c) => ({ ...c, series: [] })), readAt: 0, stale: false, error: '' };
  if (!started || spec.charts.length === 0) return empty;
  // A project whose checkout has no chart reader: its charts are drawn from W&B's baseline alone, with no runs.
  const tools = noLaunchTools(project);
  if (tools) return { ...empty, charts: await withBaseline(id, spec, empty.charts, fresh, MAX_POINTS, undefined, project), error: `${requireProject(project).name}'s checkout on the training machine has no chart reader yet (tools/journal_metrics.py).` };
  const before = live || fresh ? null : readSnapshot(id, project);
  const read: Read = before && before.asked === askedOf(spec.charts) ? { snapshot: before, error: '' } : await readMetrics(id, spec.charts, fresh, project);
  const snapshot = read.snapshot;
  if (!snapshot) return { ...empty, error: read.error };
  return {
    ...base, runs: snapshot.runs, charts: await withBaseline(id, spec, buildCharts(spec.charts, snapshot.series, MAX_POINTS), fresh, MAX_POINTS, undefined, project),
    readAt: snapshot.readAt, stale: read.error !== '', error: read.error,
  };
}

/** What the launch panel shows: the launch, whether it can be sent, and its place in line. Its charts are chartsView's. */
export async function monitorView(asked: string, project: string = FIRST_PROJECT): Promise<MonitorView | null> {
  // A project whose checkout has no launch tools has no plans: there is nothing to show, and nothing is read.
  if (noLaunchTools(project)) return null;
  const id = lookupExperiment(asked, project)?.id ?? asked;
  const launch = readLaunch(id, Date.now(), project);
  if (!launch) return null;
  const queue = await readGpuQueue();
  const ids = launch.jobs;
  const node = ids && queue.ok ? launchNode(queue.nodes, ids) : null;
  const running = queue.nodes.find((n) => n.running) ?? null;
  // Sent: the jobs in line before its place. Not yet: everything in line, and when the GPU is free.
  const before = node ? queue.nodes.slice(0, queue.nodes.indexOf(node)) : [];
  const ahead = ids ? before.reduce((n, other) => n + other.jobs.total - other.jobs.done - other.jobs.failed, 0) : queue.jobsLeft;
  const startsAt = ids ? node?.startsAt ?? null : queue.freeAt ?? (queue.ok && queue.jobsLeft === 0 ? queue.readAt : null);
  const nextAt = ids ? null : !queue.ok ? null : !running ? queue.readAt : running.current?.leftSeconds != null ? queue.readAt + running.current.leftSeconds * 1000 : null;
  return {
    launch,
    blocked: launch.state === 'ready' || (launch.state === 'failed' && launch.retry) ? launchDisabled() || sendBlocked(launch) : '',
    queue: {
      ok: queue.ok, error: queue.error, readAt: queue.readAt, node, ahead, startsAt, nextAt,
      jobs: ids && queue.ok ? launchJobs(lastQueueJobs(), ids) : null,
    },
  };
}
