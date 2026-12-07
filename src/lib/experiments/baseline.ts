// The line every chart of an experiment is compared against: the runs it names as its baseline (charts.ts), each
// chart's metric of those runs. They are read from W&B, which has every run's whole history; the training machine
// keeps the logged numbers of recent runs only, and a baseline is usually an older run. The runs are over, so they
// are read once and kept (monitor/<id>.baseline.json in the project's folder) until other runs or charts are named, or the
// charts are read again by hand. With no key (WANDB_API_KEY), or when W&B does not answer, the charts have no
// baseline line and are otherwise whole.
import fs from 'node:fs';
import path from 'node:path';
import { writeJsonFileAtomic } from '../backend-data.ts';
import { projectDir } from './store.ts';
import { FIRST_PROJECT } from './types.ts';
import { thin, type LiveChart, type MonitorChart } from './launches.ts';
import type { ChartsSpec } from './charts.ts';

/** One question to W&B's GraphQL API, answered with its `data`. */
export type Ask = (query: string, variables: Record<string, unknown>) => Promise<unknown>;
type BaseLine = { name: string; points: [number, number][] };
type Lines = Record<string, BaseLine[]>;                      // by chart key
type Kept = { readAt: number; asked: string; lines: Lines };

const API = 'https://api.wandb.ai/graphql';
const TIMEOUT_MS = 20_000;
const RUNS = 'query($e:String!,$p:String!,$f:JSONString){ project(name:$p, entityName:$e){ runs(first:100, filters:$f){ edges{ node{ name displayName historyLineCount } } } } }';
const HISTORY = 'query($e:String!,$p:String!,$n:String!,$specs:[JSONString!]!){ project(name:$p, entityName:$e){ run(name:$n){ sampledHistory(specs:$specs) } } }';

/** Asks W&B with the key in WANDB_API_KEY. WANDB_DISABLED=1 (a test instance) asks nothing. */
export const askWandb: Ask = async (query, variables) => {
  const key = process.env.WANDB_API_KEY;
  if (!key || process.env.WANDB_DISABLED === '1') throw new Error('There is no W&B key here.');
  const response = await fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Basic ${Buffer.from(`api:${key}`).toString('base64')}` },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`W&B answered ${response.status}.`);
  const json = await response.json() as { data?: unknown; errors?: { message?: string }[] };
  if (json.errors?.length) throw new Error(json.errors[0]?.message || 'W&B refused the question.');
  return json.data;
};

/**
 * The metrics of the baseline runs a chart draws: its own when it has exactly one (`baseline` 'same' or unset), the
 * ones it names (their mean is the line), or none: it says 'none', or it draws several metrics, so no one line of
 * the baseline belongs on it.
 */
export function baselineMetrics(chart: LiveChart): string[] | null {
  if (chart.baseline === 'none') return null;
  if (Array.isArray(chart.baseline)) return chart.baseline;
  return chart.metrics.length === 1 && !chart.metrics[0]!.includes('*') ? chart.metrics : null;
}

/** What the baseline line of a chart is called: the baseline's name, and that it is a mean of parts when it is. */
export function baselineLabel(label: string, chart: LiveChart): string {
  return Array.isArray(chart.baseline) && chart.baseline.length > 1 ? `${label}, mean of ${chart.baseline.length} parts` : label;
}

/** One run's rows as a chart's points: the mean of the metrics at each step, the last row of a step logged twice, in step order. */
export function baselinePoints(rows: unknown, x: string, metrics: string[], log: boolean, most: number): [number, number][] {
  const last = new Map<number, number>();
  for (const row of Array.isArray(rows) ? rows as Record<string, unknown>[] : []) {
    const step = row?.[x], values = metrics.map((m) => row?.[m]);
    if (typeof step !== 'number' || !Number.isFinite(step) || !values.every((v) => typeof v === 'number' && Number.isFinite(v))) continue;
    const y = (values as number[]).reduce((a, b) => a + b, 0) / values.length;
    if (!log || y > 0) last.set(step, y);
  }
  return thin([...last].sort((a, b) => a[0] - b[0]), most);
}

const asks = (charts: LiveChart[]) => charts.flatMap((c) => { const metrics = baselineMetrics(c); return metrics ? [{ c, metrics }] : []; });
const askedOf = (spec: ChartsSpec) => JSON.stringify([spec.wandb.entity, spec.wandb.project, spec.baseline?.runs ?? [], asks(spec.charts).map(({ c, metrics }) => [c.key, c.x, metrics, c.log])]);

/** The baseline runs' lines for every chart that draws one, read from W&B now. A run W&B does not have is left out. */
export async function readBaseline(spec: ChartsSpec, most: number, ask: Ask = askWandb): Promise<Lines> {
  const wanted = asks(spec.charts), names = spec.baseline?.runs ?? [];
  if (wanted.length === 0 || names.length === 0) return {};
  const where = { e: spec.wandb.entity, p: spec.wandb.project };
  const found = await ask(RUNS, { ...where, f: JSON.stringify({ display_name: { $in: names } }) }) as { project?: { runs?: { edges?: { node: { name: string; displayName: string; historyLineCount: number | null } }[] } } } | null;
  const nodes = (found?.project?.runs?.edges ?? []).map((edge) => edge.node);
  const specs = wanted.map(({ c, metrics }) => JSON.stringify({ keys: [c.x, ...metrics], samples: most }));
  const lines: Lines = {};
  for (const name of names) {
    // A name used twice (a run started again) is the one that logged the most.
    const run = nodes.filter((node) => node.displayName === name).sort((a, b) => (b.historyLineCount ?? 0) - (a.historyLineCount ?? 0))[0];
    if (!run) continue;
    const read = await ask(HISTORY, { ...where, n: run.name, specs }) as { project?: { run?: { sampledHistory?: unknown[] } } } | null;
    const history = read?.project?.run?.sampledHistory ?? [];
    wanted.forEach(({ c, metrics }, i) => {
      const points = baselinePoints(history[i], c.x, metrics, c.log, most);
      if (points.length > 0) (lines[c.key] ??= []).push({ name, points });
    });
  }
  return lines;
}

const keptFile = (id: string, project: string) => path.join(projectDir(project), 'monitor', `${id}.baseline.json`);
function readKept(id: string, project: string): Kept | null {
  try { return JSON.parse(fs.readFileSync(keptFile(id, project), 'utf8')) as Kept; } catch { return null; }
}
const reading = new Map<string, Promise<Lines>>();
/** For the tests: forget the reads under way. */
export function forgetBaseline(): void { reading.clear(); }

/**
 * The charts with their baseline lines. The lines kept for these runs and charts are used; they are read from W&B
 * when there are none, when other runs or charts were named since, or when `fresh` asks. When W&B can not be read
 * the kept ones stay, and with none the charts come back as they were.
 */
export async function withBaseline(id: string, spec: ChartsSpec, charts: MonitorChart[], fresh: boolean, most: number, ask: Ask = askWandb, project: string = FIRST_PROJECT): Promise<MonitorChart[]> {
  const baseline = spec.baseline;
  if (!baseline || baseline.runs.length === 0 || asks(spec.charts).length === 0) return charts;
  const asked = askedOf(spec), kept = readKept(id, project);
  let lines: Lines = kept && kept.asked === asked ? kept.lines : {};
  if (fresh || !kept || kept.asked !== asked) {
    const slot = `${project} ${id} ${asked}`;
    let read = reading.get(slot);
    if (!read) {
      read = readBaseline(spec, most, ask).then((got) => { writeJsonFileAtomic(keptFile(id, project), { readAt: Date.now(), asked, lines: got } satisfies Kept); return got; })
        .finally(() => reading.delete(slot));
      reading.set(slot, read);
    }
    try { lines = await read; } catch { /* W&B did not answer: the kept lines, or none */ }
  }
  return charts.map((chart) => {
    const series = lines[chart.key];
    return series && series.length > 0 ? { ...chart, base: { label: baselineLabel(baseline.label, chart), series } } : chart;
  });
}
