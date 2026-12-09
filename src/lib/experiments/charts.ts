// The charts an experiment's workspace shows beside its write-up: which of the metrics its runs logged (the ones
// W&B has) are worth looking at, each with a line saying what it means, and where the experiment is on W&B.
// charts.json in the project's folder (projects.ts: experiments/charts.json for the first project), by experiment id. Whoever queues the experiment writes them
// (PUT /api/experiments/charts), so they are there from its first logged step, and whoever analyses it writes them
// again once it is over. An experiment with no entry shows its launch plan's charts (launches.ts), when it has one.
// launch-pc.ts reads the numbers from the training machine. An experiment can also name its baseline, the runs it is
// compared against: baseline.ts reads those from W&B, and every chart draws them as one dashed line.
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { writeJsonFileAtomic } from '../backend-data.ts';
import { ExperimentError, experimentKey, projectDir } from './store.ts';
import { projectFileName } from './projects.ts';
import { chartSchema, readLaunch, wandbSchema, type LiveChart, type MonitorChart, type MonitorRun } from './launches.ts';
import { FIRST_PROJECT } from './types.ts';

export interface Wandb { entity: string; project: string; group: string }
export interface ChartsSpec {
  results: string;                     // the folder the runs write to, as the training machine's repository names it
  wandb: Wandb;
  charts: LiveChart[];
  // The runs the experiment is compared against, by the names they have on W&B (in the same project), and what to
  // call them ("52M ACT baseline"). Every chart then draws them as one dashed line (baseline.ts reads them).
  baseline?: { label: string; runs: string[] };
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

const file = (project: string) => path.join(projectDir(project), 'charts.json');
type Kept = { version: 1; charts: Record<string, ChartsSpec & { at: string }> };
function readKept(project: string): Kept {
  try {
    return JSON.parse(fs.readFileSync(file(project), 'utf8')) as Kept;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, charts: {} };
    throw new ExperimentError(`The charts could not be read. Check ${projectFileName(project, 'charts.json')}.`, 500);
  }
}

const specSchema = z.object({
  results: z.string().trim().max(300).default(''),
  wandb: wandbSchema,
  charts: z.array(chartSchema(300)).max(CHARTS_MAX).default([]),
  baseline: z.object({ label: z.string().trim().min(1).max(60), runs: z.array(z.string().trim().min(1).max(200)).min(1).max(8) }).strict().optional(),
}).strict();

/** What is wrong with a kept charts entry as the store would take it now (its limits), or '' when it fits. For the numbers cleanup, which rewrites text in kept entries. */
export function chartsSpecProblem(entry: unknown): string {
  const spec: Record<string, unknown> = { ...(entry ?? {}) as Record<string, unknown> };
  delete spec.at;
  const parsed = specSchema.safeParse(spec);
  return parsed.success ? '' : parsed.error.issues.map((issue) => `${issue.path.join('.') || 'charts'}: ${issue.message}`).join(' ');
}

/** The charts chosen for an experiment itself, or null when none were. */
export function readChartsSpec(id: string, project: string = FIRST_PROJECT): ChartsSpec | null {
  const entry = readKept(project).charts[id];
  if (!entry) return null;
  return { results: entry.results, wandb: entry.wandb, charts: entry.charts, ...(entry.baseline ? { baseline: entry.baseline } : {}) };
}

/** Saves (or with null, removes) the charts of an experiment, named by its key or its number; they are kept under the key and replace the ones it had. */
export function writeChartsSpec(asked: string, input: unknown, now = new Date(), project: string = FIRST_PROJECT): ChartsSpec | null {
  const id = experimentKey(asked, project);
  const kept = readKept(project);
  if (input === null) {
    delete kept.charts[id];
    writeJsonFileAtomic(file(project), kept);
    return null;
  }
  const parsed = specSchema.safeParse(input);
  if (!parsed.success) throw new ExperimentError(parsed.error.issues.map((issue) => `${issue.path.join('.') || 'charts'}: ${issue.message}`).join(' '));
  const keys = parsed.data.charts.map((c) => c.key);
  const twice = keys.find((key, i) => keys.indexOf(key) !== i);
  if (twice) throw new ExperimentError(`Two charts are called "${twice}".`);
  kept.charts[id] = { ...parsed.data, at: now.toISOString() };
  writeJsonFileAtomic(file(project), kept);
  return parsed.data;
}

/** The charts an experiment shows and where they came from: its own, else its launch plan's. null when it has neither. */
export function chartsFor(id: string, project: string = FIRST_PROJECT): { spec: ChartsSpec; source: ChartsView['source'] } | null {
  const own = readChartsSpec(id, project);
  if (own) return { spec: own, source: 'charts' };
  const plan = readLaunch(id, Date.now(), project)?.plan;
  if (!plan || (plan.charts.length === 0 && wandbUrl(plan.wandb) === '')) return null;
  return { spec: { results: plan.results, wandb: plan.wandb, charts: plan.charts }, source: 'launch' };
}

/** The experiment's runs on W&B: its group's page, or the project's when no group is named. '' without a project. */
export function wandbUrl(wandb: Wandb): string {
  if (wandb.entity === '' || wandb.project === '') return '';
  const project = `https://wandb.ai/${encodeURIComponent(wandb.entity)}/${encodeURIComponent(wandb.project)}`;
  return wandb.group === '' ? project : `${project}/groups/${encodeURIComponent(wandb.group)}`;
}

/** What a chat about the experiment is told of its charts: where it is on W&B and which metrics are drawn. */
export function chartsSummary(id: string, project: string = FIRST_PROJECT): string {
  const found = chartsFor(id, project);
  if (!found) return '';
  const url = wandbUrl(found.spec.wandb);
  const charts = found.spec.charts.map((c) => `${c.title} (${c.metrics.join(', ')})`).join('; ');
  const baseline = found.spec.baseline ? `Each chart also draws its baseline, ${found.spec.baseline.label} (${found.spec.baseline.runs.join(', ')}).` : '';
  return [url && `Its runs on W&B: ${url}`, charts && `Charts on its Write-up tab, drawn from the runs' logged metrics: ${charts}.`, baseline].filter(Boolean).join('\n');
}
