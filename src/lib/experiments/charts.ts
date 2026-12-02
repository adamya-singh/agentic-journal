// The charts an experiment's workspace shows beside its write-up: which of the metrics its runs logged (the ones
// W&B has) are worth looking at, each with a line saying what it means, and where the experiment is on W&B.
// experiments/charts.json under the backend data dir, by experiment id. Whoever queues the experiment writes them
// (PUT /api/experiments/charts), so they are there from its first logged step, and whoever analyses it writes them
// again once it is over. An experiment with no entry shows its launch plan's charts (launches.ts), when it has one.
// launch-pc.ts reads the numbers from the training machine.
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { writeJsonFileAtomic } from '../backend-data.ts';
import { ExperimentError, experimentsDir, readStore } from './store.ts';
import { chartSchema, readLaunch, wandbSchema, type LiveChart, type MonitorChart, type MonitorRun } from './launches.ts';

export interface Wandb { entity: string; project: string; group: string }
export interface ChartsSpec {
  results: string;                     // the folder the runs write to, as the training machine's repository names it
  wandb: Wandb;
  charts: LiveChart[];
}
/** What the charts band shows. */
export interface ChartsView {
  source: 'charts' | 'launch';         // chosen for the experiment itself, or its launch plan's
  wandb: Wandb;
  wandbUrl: string;                    // the experiment's runs on W&B; '' when it is not known where they are
  started: boolean;                    // false while it is planned or ready: nothing has run, nothing is read
  live: boolean;                       // it is running: the page reads again while it is in view
  runs: MonitorRun[];
  charts: MonitorChart[];
  readAt: number;                      // when the charts were read, ms; 0 when never
  stale: boolean;                      // the charts are the last ones kept: the training machine did not answer
  error: string;
}

export const CHARTS_MAX = 8;

const file = () => path.join(experimentsDir(), 'charts.json');
type Kept = { version: 1; charts: Record<string, ChartsSpec & { at: string }> };
function readKept(): Kept {
  try {
    return JSON.parse(fs.readFileSync(file(), 'utf8')) as Kept;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, charts: {} };
    throw new ExperimentError('The charts could not be read. Check experiments/charts.json.', 500);
  }
}

const specSchema = z.object({
  results: z.string().trim().max(300).default(''),
  wandb: wandbSchema,
  charts: z.array(chartSchema(300)).max(CHARTS_MAX).default([]),
}).strict();

/** The charts chosen for an experiment itself, or null when none were. */
export function readChartsSpec(id: string): ChartsSpec | null {
  const entry = readKept().charts[id];
  if (!entry) return null;
  return { results: entry.results, wandb: entry.wandb, charts: entry.charts };
}

/** Saves (or with null, removes) the charts of an experiment. They replace the ones it had. */
export function writeChartsSpec(id: string, input: unknown, now = new Date()): ChartsSpec | null {
  if (!readStore().experiments.some((e) => e.id === id)) throw new ExperimentError(`There is no experiment ${id}.`, 404);
  const kept = readKept();
  if (input === null) {
    delete kept.charts[id];
    writeJsonFileAtomic(file(), kept);
    return null;
  }
  const parsed = specSchema.safeParse(input);
  if (!parsed.success) throw new ExperimentError(parsed.error.issues.map((issue) => `${issue.path.join('.') || 'charts'}: ${issue.message}`).join(' '));
  const keys = parsed.data.charts.map((c) => c.key);
  const twice = keys.find((key, i) => keys.indexOf(key) !== i);
  if (twice) throw new ExperimentError(`Two charts are called "${twice}".`);
  kept.charts[id] = { ...parsed.data, at: now.toISOString() };
  writeJsonFileAtomic(file(), kept);
  return parsed.data;
}

/** The charts an experiment shows and where they came from: its own, else its launch plan's. null when it has neither. */
export function chartsFor(id: string): { spec: ChartsSpec; source: ChartsView['source'] } | null {
  const own = readChartsSpec(id);
  if (own) return { spec: own, source: 'charts' };
  const plan = readLaunch(id)?.plan;
  if (!plan || (plan.charts.length === 0 && wandbUrl(plan.wandb) === '')) return null;
  return { spec: { results: plan.results, wandb: plan.wandb, charts: plan.charts }, source: 'launch' };
}

/** The experiment's runs on W&B: its group's page, or the project's when no group is named. '' without a project. */
export function wandbUrl(wandb: Wandb): string {
  if (wandb.entity === '' || wandb.project === '') return '';
  const project = `https://wandb.ai/${encodeURIComponent(wandb.entity)}/${encodeURIComponent(wandb.project)}`;
  return wandb.group === '' ? project : `${project}/groups/${encodeURIComponent(wandb.group)}`;
}

/** Where an experiment is on W&B and whether it has run, from the Journal's own files: for the workspace's W&B tab. */
export function wandbPlace(id: string): { wandbUrl: string; started: boolean } | null {
  const experiment = readStore().experiments.find((e) => e.id === id);
  const found = experiment ? chartsFor(id) : null;
  if (!experiment || !found) return null;
  return { wandbUrl: wandbUrl(found.spec.wandb), started: experiment.status !== 'planned' && experiment.status !== 'ready' };
}

/** What a chat about the experiment is told of its charts: where it is on W&B and which metrics are drawn. */
export function chartsSummary(id: string): string {
  const found = chartsFor(id);
  if (!found) return '';
  const url = wandbUrl(found.spec.wandb);
  const charts = found.spec.charts.map((c) => `${c.title} (${c.metrics.join(', ')})`).join('; ');
  return [url && `Its runs on W&B: ${url}`, charts && `Charts on its Write-up tab, drawn from the runs' logged metrics: ${charts}.`].filter(Boolean).join('\n');
}
