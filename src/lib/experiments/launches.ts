// An experiment's launch: the plan its queue script was rehearsed with, kept under the experiment until he presses
// "Send all jobs to the queue", and what came of sending it. launches.json in the project's folder (projects.ts:
// experiments/launches.json for the first project), by experiment id; an experiment with no entry has no launch. Whoever rehearsed the script on the training machine
// writes the plan (PUT /api/experiments/launch); launch-pc.ts does the sending. Its charts are shown by charts.ts.
//
// Every function that changes the file is synchronous, as the record's store is: two presses of Send in this process
// can't both see "ready", so only one of them reaches the training machine.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { writeJsonFileAtomic } from '../backend-data.ts';
import { ExperimentError, lookupExperiment, projectDir, readStore, updateExperiment } from './store.ts';
import { hasLaunchTools, projectFileName, requireProject } from './projects.ts';
import { FIRST_PROJECT, experimentWords, findExperiment } from './types.ts';
import type { QueueJob, QueueNode } from './queue.ts';

/** One live chart of a running experiment: which metrics, of which runs, drawn against what. */
export interface LiveChart {
  key: string;
  title: string;
  caption: string;                     // what the chart means, in one line
  metrics: string[];                   // exact keys ("03_training/loss"), or one with a single '*' ("02_generalisation/*")
  x: string;                           // the x axis's key, '03_training/step' unless said
  runs: string;                        // a glob on the run's name ('*' and '?'); '' is every run
  lineBy: 'run' | 'metric';            // one line per run, or per metric
  log: boolean;
  good: 'down' | 'up' | '';            // which way is better, when one is
  marks: { y: number; label: string }[];
  // The baseline's line on this chart, when the experiment names a baseline (charts.ts): 'same' (or nothing) draws the
  // chart's own metric of the baseline runs, 'none' draws no line (the chart's baseline is one of its marks), and a
  // list of metrics draws their mean (a loss made of parts: the parts the experiment's own loss has).
  baseline?: 'same' | 'none' | string[];
}
export interface LaunchPlan {
  project: string;
  machine: string;
  script: string;                      // the queue script, as the repository names it
  args: string[];
  command: string;                     // what sending runs there, as he would type it
  jobs: number;
  gpuHours: number;
  stages: { name: string; jobs: number; hours: number }[];
  results: string;                     // the folder the results land in
  rehearsal: { at: string; ok: boolean; sha256: string; checks: { text: string; ok: boolean }[] };
  wandb: { entity: string; project: string; group: string };
  charts: LiveChart[];
}
export const LAUNCH_STATES = ['ready', 'sending', 'queued', 'failed', 'unknown'] as const;
export const POSITIONS = ['end', 'next'] as const;
export type Position = typeof POSITIONS[number];
export interface LaunchState {
  state: typeof LAUNCH_STATES[number];
  launchId: string;                    // of the last attempt; '' before the first
  position: Position;                  // where the last attempt put its jobs: the end of the queue, or next after the job running now
  sentAt: string | null;               // ISO, as the training machine said
  jobs: { first: number; last: number; analysis: number } | null;
  error: string;
  retry: boolean;                      // after a failure: whether trying again can help
  audit: { at: string; what: string }[];
}
export type LaunchView = LaunchState & { plan: LaunchPlan; planSha: string };

/** What the training machine's tools/journal_launch.sh prints, as one `@@launch {json}` line. */
export type Receipt =
  | { ok: true; experiment: string; launchId: string; position?: Position; queued: { first: number; last: number; analysis: number }; jobs: number; at: string; already: boolean }
  // inProgress: the queue script is still running there (a send whose wait was cut short, or a check meanwhile).
  | { ok: false; experiment: string; launchId: string; error: string; retry: boolean; inProgress?: boolean };

export interface MonitorRun { name: string; state: 'waiting' | 'running' | 'finished' | 'failed'; step: number; steps: number; wandbUrl: string; updatedAt: number }
export interface MonitorSeries { run: string; metric: string; points: [number, number][] }
/** `base`: the runs the experiment is compared against, one line per run, when it names a baseline and it could be read. */
export type MonitorChart = LiveChart & {
  series: { name: string; run: string; metric: string; points: [number, number][] }[];
  base?: { label: string; series: { name: string; points: [number, number][] }[] };
  clock?: ChartClock;
};
/**
 * A chart against the clock instead of training steps (the Status page's hardware chart): x is a time in seconds.
 * It is drawn as it is (a linear axis, nothing averaged), its ticks and the step pointed at read as times, `unit`
 * follows every value, a line breaks where two points are more than `gap` seconds apart, `why` is its "Why" line,
 * `events` are moments marked with an upright dotted line and a word, and `span` is the stretch it shows until moved
 * (its points may begin later).
 */
export interface ChartClock { unit: string; gap: number; why: string; events: { x: number; label: string }[]; span: [number, number] }
/** The jobs of a launch as the task spooler lists them. `analysis` is 'gone' when the list no longer has it. */
export interface LaunchJobs { total: number; done: number; failed: number; failedLabels: string[]; analysis: 'waiting' | 'running' | 'done' | 'failed' | 'gone' }
export interface MonitorView {
  launch: LaunchView;
  blocked: string;                     // why it can't be sent now ('' when it can, or when it is not ready)
  queue: {
    ok: boolean; error: string; readAt: number;
    node: QueueNode | null;            // its place in line, while its analysis job has not run
    ahead: number;                     // jobs waiting ahead of it (of everything in line, before it is sent)
    startsAt: number | null;           // ms, estimated; null when unknown
    nextAt: number | null;             // before it is sent: when it would start put next, after the job running now
    jobs: LaunchJobs | null;           // once sent
  };
}

// ---- The file

const file = (project: string) => path.join(projectDir(project), 'launches.json');
type Entry = LaunchState & { plan: LaunchPlan };
type Kept = { version: 1; launches: Record<string, Entry> };
function readKept(project: string): Kept {
  try {
    return JSON.parse(fs.readFileSync(file(project), 'utf8')) as Kept;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, launches: {} };
    throw new ExperimentError(`The launches could not be read. Check ${projectFileName(project, 'launches.json')}.`, 500);
  }
}
const writeKept = (kept: Kept, project: string) => writeJsonFileAtomic(file(project), kept);

/**
 * Why a project's experiments can't be launched from here, or '': its checkout on the training machine has no
 * launch tools (only SO-ARM-101's has them today), so it has no plans.
 */
export function noLaunchTools(project: string = FIRST_PROJECT): string {
  const known = requireProject(project);
  return hasLaunchTools(known) ? '' : `${known.name}'s checkout on the training machine has no launch tools yet (tools/journal_launch.sh), so its experiments can't be sent to the queue from here`;
}

const AUDIT_MAX = 40;
/** A send that has not finished after this long never will (the server stopped mid-send): it reads as unknown. */
export const SEND_STALE_MS = 10 * 60_000;
const note = (entry: Entry, what: string, now: Date) => { entry.audit = [...entry.audit, { at: now.toISOString(), what }].slice(-AUDIT_MAX); };

/** The hash the page shows and Send must name: a plan changed since the page read it is not sent. */
export const planSha = (plan: LaunchPlan) => crypto.createHash('sha256').update(JSON.stringify(plan)).digest('hex');
const range = (jobs: { first: number; last: number }) => `${jobs.first}–${jobs.last}`;
/** How a message names the experiment filed under a key: "Experiment 81", or a planned one by its question. */
function called(key: string, project: string): string {
  let e;
  try { e = lookupExperiment(key, project); } catch { e = undefined; }
  const words = e ? experimentWords(e) : 'this experiment';
  return `${words[0]!.toUpperCase()}${words.slice(1)}`;
}

function shown(entry: Entry, now: number): LaunchView {
  // Entries kept before positions existed went to the end.
  const view: LaunchView = { ...structuredClone(entry), position: entry.position ?? 'end', planSha: planSha(entry.plan) };
  const last = Date.parse(entry.audit[entry.audit.length - 1]?.at ?? '');
  if (view.state === 'sending' && (!Number.isFinite(last) || now - last > SEND_STALE_MS)) {
    view.state = 'unknown';
    view.error = 'The send never finished here, so it is not known whether the jobs were queued.';
  }
  return view;
}

/** The launch of an experiment, or null when it has none. */
export function readLaunch(id: string, now = Date.now(), project: string = FIRST_PROJECT): LaunchView | null {
  const entry = readKept(project).launches[id];
  return entry ? shown(entry, now) : null;
}

/** Every experiment that has a launch plan, and whether the plan can be sent as it stands. One read of the file. */
export function planReadiness(project: string = FIRST_PROJECT): Record<string, 'ok' | 'blocked'> {
  return Object.fromEntries(Object.entries(readKept(project).launches).map(([id, entry]) => [id, sendBlocked(entry) === '' ? 'ok' : 'blocked']));
}

// ---- The plan, as whoever rehearsed it writes it

const text = (max: number) => z.string().trim().max(max).default('');
const named = (max: number) => z.string().trim().min(1).max(max);
const num = z.number().finite();
const count = z.number().int().nonnegative();
const metric = named(120).refine((m) => m.split('*').length <= 2, 'A metric may have one * at most.');
/** One chart as whoever chose it writes it. A launch plan's caption is 200 characters; the charts kept beside a write-up (charts.ts) get 300. */
export const chartSchema = (caption: number) => z.object({
  key: named(40).regex(/^[\w-]+$/, 'Use letters, digits, _ and -.'),
  title: named(80),
  caption: text(caption),
  metrics: z.array(metric).min(1).max(8),
  x: z.string().trim().min(1).max(120).default('03_training/step'),
  runs: text(120),
  lineBy: z.enum(['run', 'metric']).default('run'),
  log: z.boolean().default(false),
  good: z.enum(['down', 'up', '']).default(''),
  marks: z.array(z.object({ y: num, label: text(60) }).strict()).max(4).default([]),
  baseline: z.union([z.enum(['same', 'none']), z.array(named(120)).min(1).max(8)]).optional(),
}).strict();
export const wandbSchema = z.object({ entity: text(80), project: text(120), group: text(120) }).strict().default({});
const planSchema = z.object({
  project: text(80), machine: text(80),
  script: named(300),
  args: z.array(z.string().trim().max(120)).max(16).default([]),
  command: text(600),
  jobs: z.number().int().positive().max(5000),
  gpuHours: num.nonnegative().default(0),
  stages: z.array(z.object({ name: named(80), jobs: count, hours: num.nonnegative() }).strict()).max(24).default([]),
  results: text(300),
  rehearsal: z.object({
    at: text(40), ok: z.boolean().default(false),
    sha256: z.string().trim().regex(/^([0-9a-f]{64})?$/, 'Use a sha256 in hex, or leave it empty.').default(''),
    checks: z.array(z.object({ text: named(300), ok: z.boolean() }).strict()).max(64).default([]),
  }).strict().default({}),
  wandb: wandbSchema,
  charts: z.array(chartSchema(200)).max(6).default([]),
}).strict();

/**
 * Saves (or with null, removes) the plan an experiment (named by its key or its number) will be sent with; it is kept
 * under the key. A plan saved again starts over from "ready"; one being sent or already in the queue can't change. A
 * planned experiment becomes ready to queue.
 */
export function writeLaunchPlan(asked: string, input: unknown, now = new Date(), project: string = FIRST_PROJECT): LaunchView | null {
  const experiment = findExperiment(readStore(project).experiments, asked);
  if (!experiment) throw new ExperimentError(`There is no experiment ${asked}.`, 404);
  const id = experiment.id;
  const kept = readKept(project);
  const tools = noLaunchTools(project);
  if (tools && input !== null) throw new ExperimentError(`${tools}.`, 409);
  const was = kept.launches[id] ? shown(kept.launches[id], now.getTime()) : null;
  if (was && (was.state === 'sending' || was.state === 'queued' || was.state === 'unknown')) {
    const it = called(id, project);
    throw new ExperimentError(was.state === 'queued' ? `${it} is in the queue already (jobs ${range(was.jobs!)}): its plan can't change now.`
      : was.state === 'sending' ? `${it} is being sent: its plan can't change now.`
      : `${it} was sent and the answer was lost: check again before changing its plan.`, 409);
  }
  if (input === null) {
    delete kept.launches[id];
    writeKept(kept, project);
    return null;
  }
  const parsed = planSchema.safeParse(input);
  if (!parsed.success) throw new ExperimentError(parsed.error.issues.map((issue) => `${issue.path.join('.') || 'plan'}: ${issue.message}`).join(' '));
  const keys = parsed.data.charts.map((c) => c.key);
  const twice = keys.find((key, i) => keys.indexOf(key) !== i);
  if (twice) throw new ExperimentError(`Two charts are called "${twice}".`);
  const entry: Entry = { plan: parsed.data, state: 'ready', launchId: '', position: 'end', sentAt: null, jobs: null, error: '', retry: false, audit: was?.audit ?? [] };
  note(entry, `Plan saved: ${entry.plan.jobs} jobs, ${parsed.data.rehearsal.ok ? 'rehearsal passed' : 'rehearsal did not pass'}.`, now);
  kept.launches[id] = entry;
  writeKept(kept, project);
  if (experiment.status === 'planned') updateExperiment(id, { status: 'ready' }, { project });
  return shown(entry, now.getTime());
}

/** Why the plan can't be sent as it stands, or ''. */
export function sendBlocked(launch: Pick<LaunchView, 'plan'>): string {
  if (!launch.plan.rehearsal.ok) return 'Rehearse again: the script changed';
  if (launch.plan.rehearsal.sha256 === '') return 'Rehearse it first: the plan has no rehearsal';
  return '';
}

/**
 * Starts sending (or asking about) a launch: ready (or failed, when trying again can help) becomes sending, at once,
 * so a second press is refused. `check` asks after a send whose answer was lost. Answers with the id the training
 * machine is told.
 */
export function beginSend(id: string, action: 'send' | 'check', sha: string, position: Position = 'end', now = new Date(), project: string = FIRST_PROJECT): { launchId: string; position: Position } {
  const tools = noLaunchTools(project);
  if (tools) throw new ExperimentError(`${tools}.`, 409);
  const kept = readKept(project);
  const entry = kept.launches[id];
  if (!entry) throw new ExperimentError(`${called(id, project)} has no launch plan.`, 404);
  const launch = shown(entry, now.getTime());
  if (action === 'check') {
    if (launch.state !== 'unknown') throw new ExperimentError(launch.state === 'sending' ? 'It is being sent already.' : 'There is nothing to check: the answer was not lost.', 409);
    if (!/^[0-9a-f-]{36}$/.test(entry.launchId)) throw new ExperimentError('There is no send to ask about.', 409);
    entry.state = 'sending';
    note(entry, 'Asked the training machine whether it was queued.', now);
    writeKept(kept, project);
    return { launchId: entry.launchId, position: entry.position ?? 'end' };
  }
  if (!POSITIONS.includes(position)) throw new ExperimentError('Say where the jobs go: end or next.');
  if (launch.state === 'sending') throw new ExperimentError('It is being sent already.', 409);
  if (launch.state === 'queued') throw new ExperimentError(`Its jobs are in the queue already (jobs ${range(launch.jobs!)}).`, 409);
  if (launch.state === 'unknown') throw new ExperimentError("It was sent and the answer was lost: check again before sending.", 409);
  if (launch.state === 'failed' && !launch.retry) throw new ExperimentError('The training machine said trying again will not help: rehearse it again first.', 409);
  if (sha !== launch.planSha) throw new ExperimentError('The plan changed since this page showed it. Read it again before sending.', 409);
  const blocked = sendBlocked(launch);
  if (blocked) throw new ExperimentError(`${blocked}.`, 409);
  entry.state = 'sending';
  entry.launchId = crypto.randomUUID();
  entry.position = position;
  entry.error = '';
  note(entry, `Sent ${entry.plan.jobs} jobs to the ${position === 'next' ? 'queue, next after the job running now' : 'end of the queue'} (launch ${entry.launchId}).`, now);
  writeKept(kept, project);
  return { launchId: entry.launchId, position };
}

/** What came back: the training machine's receipt, or silence (`started`: the command had begun when it went quiet). */
export type SendOutcome = { receipt: Receipt } | { silent: true; started: boolean; why: string };

/** A failure receipt that only says the queue script is still running there (journal_launch.py's words, or its inProgress). */
const stillRunning = (r: Extract<Receipt, { ok: false }>) => r.inProgress === true || /\bstill running\b/i.test(r.error);
const localDay = (at: Date) => `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;

/**
 * Records what came of a send or a check. A receipt that says queued makes the experiment running from the day it
 * was sent. Silence before the command started is a send that never happened; after, nobody knows.
 */
export function finishSend(id: string, launchId: string, action: 'send' | 'check', outcome: SendOutcome, now = new Date(), project: string = FIRST_PROJECT): LaunchView | null {
  const kept = readKept(project);
  const entry = kept.launches[id];
  if (!entry || entry.state !== 'sending' || entry.launchId !== launchId) return readLaunch(id, now.getTime(), project);
  let running: string | null = null;
  if ('silent' in outcome) {
    if (action === 'check' || outcome.started) {
      entry.state = 'unknown';
      entry.error = `${action === 'check' ? 'The PC did not answer.' : "Sent, but the PC's answer was lost."} ${outcome.why}`.trim();
      entry.retry = true;
      note(entry, action === 'check' ? 'The training machine did not answer the check.' : 'The answer was lost after the command started.', now);
    } else {
      entry.state = 'ready';
      entry.error = `The PC did not answer: nothing was sent. ${outcome.why}`.trim();
      entry.retry = true;
      note(entry, 'The training machine did not answer; nothing was sent.', now);
    }
  } else if (outcome.receipt.ok) {
    const r = outcome.receipt;
    entry.state = 'queued';
    entry.jobs = r.queued;
    entry.sentAt = r.at;
    if (r.position) entry.position = r.position;
    entry.error = '';
    entry.retry = false;
    note(entry, `Queued as jobs ${range(r.queued)}, analysis ${r.queued.analysis}${r.already ? ' (it was in the queue already)' : ''}.`, now);
    const sent = new Date(r.at);
    running = localDay(Number.isFinite(sent.getTime()) ? sent : now);
  } else if (stillRunning(outcome.receipt)) {
    // Its queue script is still running there: it may yet queue everything, so nothing can be said but "check again".
    entry.state = 'unknown';
    entry.error = outcome.receipt.error === 'no receipt' ? 'The PC is still queueing it; check again in a minute.' : outcome.receipt.error;
    entry.retry = true;
    note(entry, 'The training machine is still running the queue script.', now);
  } else if (action === 'check' && outcome.receipt.error === 'no receipt') {
    entry.state = 'ready';
    entry.error = 'The PC has no record of it: nothing was queued.';
    entry.retry = true;
    note(entry, 'The training machine has no receipt: nothing was queued.', now);
  } else {
    entry.state = 'failed';
    entry.error = outcome.receipt.error || 'The script failed.';
    entry.retry = outcome.receipt.retry;
    note(entry, `Not queued: ${entry.error}`, now);
  }
  writeKept(kept, project);
  if (running !== null) updateExperiment(id, { status: 'running', when: running }, { project });
  return shown(entry, now.getTime());
}

// ---- What the training machine says, read

const receiptSchema = z.union([
  z.object({
    ok: z.literal(true), experiment: z.string(), launchId: z.string(),
    queued: z.object({ first: count, last: count, analysis: count }).refine((q) => q.first <= q.last, 'first is after last'),
    jobs: count, at: z.string(), already: z.boolean().default(false), position: z.enum(POSITIONS).optional().catch(undefined),
  }),
  z.object({
    ok: z.literal(false), experiment: z.string().default(''), launchId: z.string().default(''), error: z.string().max(2000).default(''),
    retry: z.boolean().default(false), inProgress: z.boolean().optional().catch(undefined),
  }),
]);

/** The last `@@<word> {json}` line of what a command printed, parsed, or undefined when there is none. */
export function markedJson(stdout: string, word: string): unknown {
  const lines = stdout.split('\n').filter((line) => line.startsWith(`@@${word} `));
  if (lines.length === 0) return undefined;
  try { return JSON.parse(lines[lines.length - 1]!.slice(word.length + 3)); } catch { return null; }
}

/** The receipt in what journal_launch.sh printed for experiment `id`, or null when there is none (or it is not one). */
export function parseReceipt(stdout: string, id: string): Receipt | null {
  const parsed = receiptSchema.safeParse(markedJson(stdout, 'launch'));
  if (!parsed.success) return null;
  if (parsed.data.experiment !== '' && parsed.data.experiment !== id) return null;
  return parsed.data as Receipt;
}

const runSchema = z.object({
  name: z.string().min(1).max(200),
  state: z.enum(['waiting', 'running', 'finished', 'failed']).catch('waiting'),
  step: z.number().finite().catch(0), steps: z.number().finite().catch(0),
  wandbUrl: z.string().max(500).catch('').transform((url) => (/^https:\/\//.test(url) ? url : '')),
  updatedAt: z.number().finite().catch(0),
});
const metricsSchema = z.union([
  z.object({
    ok: z.literal(true),
    runs: z.array(runSchema).max(500).default([]),
    series: z.array(z.object({ run: z.string().max(200), metric: z.string().max(200), points: z.array(z.tuple([z.number(), z.number()])).max(5000) })).max(4000).default([]),
    readAt: z.number().finite().optional(),
  }),
  z.object({ ok: z.literal(false), error: z.string().max(2000).default('') }),
]);
/** What journal_metrics.py printed, as one `@@metrics {json}` line; an error when it printed none or not one. */
export function parseMetrics(stdout: string): { ok: true; runs: MonitorRun[]; series: MonitorSeries[] } | { ok: false; error: string } {
  const found = markedJson(stdout, 'metrics');
  if (found === undefined) return { ok: false, error: 'The PC printed no charts.' };
  const parsed = metricsSchema.safeParse(found);
  if (!parsed.success) return { ok: false, error: 'The PC printed charts the Journal can not read.' };
  if (!parsed.data.ok) return { ok: false, error: parsed.data.error || 'The PC could not read the charts.' };
  return { ok: true, runs: parsed.data.runs, series: parsed.data.series };
}

// ---- Charts

/** A run's name against a chart's glob: '*' any characters, '?' one; '' is every run. */
export function runMatches(glob: string, name: string): boolean {
  if (glob === '') return true;
  const pattern = glob.split('').map((c) => (c === '*' ? '.*' : c === '?' ? '.' : c.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&'))).join('');
  return new RegExp(`^${pattern}$`).test(name);
}
/** A metric's key against one of a chart's: exact, or with its one '*' standing for anything. */
export function metricMatches(pattern: string, key: string): boolean {
  const star = pattern.indexOf('*');
  if (star < 0) return pattern === key;
  const head = pattern.slice(0, star), tail = pattern.slice(star + 1);
  return key.length >= head.length + tail.length && key.startsWith(head) && key.endsWith(tail);
}
const lastPart = (key: string) => key.split('/').pop() || key;

/** At most `most` points, evenly picked, the last always kept. */
export function thin(points: [number, number][], most: number): [number, number][] {
  if (points.length <= most) return points;
  const out: [number, number][] = [];
  for (let i = 0; i < most - 1; i += 1) out.push(points[Math.floor(i * (points.length - 1) / (most - 1))]!);
  out.push(points[points.length - 1]!);
  return out;
}

/**
 * Each chart with its lines: the series of the runs its glob takes and the metrics it names, in step order, finite,
 * above zero on a log chart, at most `most` points each. A line is named by its run (or its metric, with lineBy
 * 'metric'), and by both when the chart has several of the other.
 */
export function buildCharts(charts: LiveChart[], series: MonitorSeries[], most = 300): MonitorChart[] {
  return charts.map((c) => {
    const mine = series.filter((s) => runMatches(c.runs, s.run) && c.metrics.some((m) => metricMatches(m, s.metric)));
    const runs = new Set(mine.map((s) => s.run)).size, metrics = new Set(mine.map((s) => s.metric)).size;
    const lines = mine.map((s) => {
      const points = s.points.filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y) && (!c.log || y > 0)).sort((a, b) => a[0] - b[0]);
      const name = c.lineBy === 'run' ? (metrics > 1 ? `${s.run} · ${lastPart(s.metric)}` : s.run) : (runs > 1 ? `${lastPart(s.metric)} · ${s.run}` : lastPart(s.metric));
      return { name, run: s.run, metric: s.metric, points: thin(points, most) };
    }).filter((line) => line.points.length > 0);
    const seen = new Set<string>();
    return { ...c, series: lines.filter((line) => (seen.has(line.name) ? false : (seen.add(line.name), true))) };
  });
}

// ---- Its jobs in the queue

/** Its jobs as the task spooler lists them: first..last, and the analysis job. */
export function launchJobs(jobs: QueueJob[], ids: { first: number; last: number; analysis: number }): LaunchJobs {
  const mine = jobs.filter((job) => job.id >= ids.first && job.id <= ids.last && job.id !== ids.analysis);
  const failed = mine.filter((job) => job.state === 'skipped' || (job.state === 'finished' && job.exit !== 0));
  const analysis = jobs.find((job) => job.id === ids.analysis);
  return {
    total: ids.last - ids.first + 1,
    done: mine.filter((job) => job.state === 'finished' && job.exit === 0).length,
    failed: failed.length,
    failedLabels: failed.map((job) => job.label || String(job.id)).slice(0, 12),
    analysis: !analysis ? 'gone' : analysis.state === 'queued' ? 'waiting' : analysis.state === 'running' ? 'running'
      : analysis.state === 'finished' && analysis.exit === 0 ? 'done' : 'failed',
  };
}

/** Its place in line: the node whose analysis job is its own, else the one over its range of jobs. */
export function launchNode(nodes: QueueNode[], ids: { first: number; last: number; analysis: number }): QueueNode | null {
  return nodes.find((node) => node.analysis === ids.analysis) ?? nodes.find((node) => node.key === `jobs-${ids.first}-${ids.last}`) ?? null;
}
