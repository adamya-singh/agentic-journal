// The machine's history: one reading a minute, kept 30 days, so the Status page can draw how hot the machine the
// Journal runs on has been and what was running then. Under the backend data dir:
//   hardware/<day>.jsonl       one reading a line: [time in s, seconds the machine had been up, processor °C, graphics
//                              °C, disk °C, load, memory MiB, turbo (1, 0 or null), {service: processor seconds it used
//                              since the reading before}]
//   hardware/runs/<day>.jsonl  one finished run of a scheduled job a line: [start in s, seconds, 1 ok or 0 failed, job id]
//                              (the uptime monitor adds them as it reads OpenClaw's run log)
//   hardware/machine.json      optional, written by hand for this machine: {"marks": [{"y": 88, "label": "…"}]}, the
//                              levels the chart draws as dotted lines
// A machine that was off, or a Journal that was not running, leaves a gap.
import fs from 'node:fs';
import path from 'node:path';
import { backendDataDir } from '../backend-data.ts';
import type { MachineReading } from './machine.ts';

export const KEEP_DAYS = 30;
/** A service that used less processor than this since the reading before is left out of the line. */
const LEAST_USE_S = 0.3;
/** A machine that was off longer than this between two readings gets an event; a plain restart is quicker. */
const OFF_S = 180;
/** How many services get a band: the ones that used the most processor in the stretch. */
export const SERVICE_BANDS = 4;

export type RangeId = 'd1' | 'd7' | 'd30';
/** The stretches the chart offers: how long, and how long one point is. */
export const RANGES: Record<RangeId, { label: string; span: number; bucket: number }> = {
  d1: { label: '24 hours', span: 86_400, bucket: 300 },
  d7: { label: '7 days', span: 7 * 86_400, bucket: 1800 },
  d30: { label: '30 days', span: 30 * 86_400, bucket: 7200 },
};

export type Line = [number, number, number | null, number | null, number | null, number, number, 0 | 1 | null, Record<string, number>];
export type RunLine = [number, number, 0 | 1, string];
export interface Mark { y: number; label: string }
export interface HardwareEvent { x: number; label: string }
export interface ServiceBand { name: string; cells: [number, number][]; top: number }   // [bucket start s, share of one processor]
export interface JobRuns { id: string; name: string; seconds: number; runs: [number, number, 0 | 1][] }   // [start s, seconds, ok]
export interface HardwareHistory {
  from: number; to: number; bucket: number;     // s
  peak: [number, number][];                      // [middle of the bucket in s, the hottest processor reading in it]
  average: [number, number][];
  events: HardwareEvent[];
  services: ServiceBand[];
  jobs: JobRuns[];
  since: number | null;                          // s: the oldest reading kept at all
}

const dir = () => path.join(backendDataDir(), 'hardware');
const runsDir = () => path.join(dir(), 'runs');
// Days are UTC days, as in the GPU's history: a file's name only has to sort.
const dayOf = (s: number) => new Date(s * 1000).toISOString().slice(0, 10);
const daysIn = (folder: string): string[] => {
  try { return fs.readdirSync(folder).filter((name) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(name)).map((name) => name.slice(0, 10)).sort(); } catch { return []; }
};
function rows<T extends unknown[]>(file: string): T[] {
  let text: string;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return []; }
  const out: T[] = [];
  for (const row of text.split('\n')) {
    if (row === '') continue;
    try { const line = JSON.parse(row) as T; if (Array.isArray(line) && typeof line[0] === 'number') out.push(line); } catch { /* a line cut short by a stop is skipped */ }
  }
  return out;
}
function append(folder: string, s: number, line: unknown[]): void {
  const file = path.join(folder, `${dayOf(s)}.jsonl`), fresh = !fs.existsSync(file);
  fs.mkdirSync(folder, { recursive: true });
  fs.appendFileSync(file, `${JSON.stringify(line)}\n`);
  // Days older than 30 are dropped when a new day starts.
  if (fresh) for (const day of daysIn(folder)) if (day < dayOf(s - KEEP_DAYS * 86_400)) fs.rmSync(path.join(folder, `${day}.jsonl`), { force: true });
}
function between<T extends unknown[]>(folder: string, from: number, to: number): T[] {
  const out: T[] = [];
  for (const day of daysIn(folder)) {
    if (day < dayOf(from) || day > dayOf(to)) continue;
    for (const line of rows<T>(path.join(folder, `${day}.jsonl`))) if ((line[0] as number) >= from && (line[0] as number) <= to) out.push(line);
  }
  return out.sort((a, b) => (a[0] as number) - (b[0] as number));
}

/**
 * A reading as its line: what each service used since the reading before (`before` is that reading's running totals;
 * a service that restarted starts its total again, so its use is the new total).
 */
export function lineOf(reading: MachineReading, before: Record<string, number> | null): Line {
  const used: Record<string, number> = {};
  if (before) for (const [name, total] of Object.entries(reading.use)) {
    const was = before[name], seconds = was === undefined || total < was ? total : total - was;
    // A service first seen now has used its total over its whole life, not this minute.
    if (was !== undefined && seconds >= LEAST_USE_S) used[name] = Math.round(seconds * 10) / 10;
  }
  return [reading.t, reading.up, reading.cpu, reading.gpu, reading.disk, reading.load, reading.mem, reading.turbo === null ? null : reading.turbo ? 1 : 0, used];
}
/** Keeps one reading. */
export function appendReading(reading: MachineReading, before: Record<string, number> | null): void {
  append(dir(), reading.t, lineOf(reading, before));
}
/** Keeps one finished run of a scheduled job (times in ms, as OpenClaw's run log has them). */
export function keepRun(run: { job: string; at: number; durationMs: number; ok: boolean }): void {
  const start = Math.round(run.at / 1000);
  append(runsDir(), start, [start, Math.max(0, Math.round(run.durationMs / 1000)), run.ok ? 1 : 0, run.job] satisfies RunLine);
}
/** The levels this machine's chart marks, when hardware/machine.json names some. */
export function machineMarks(): Mark[] {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(dir(), 'machine.json'), 'utf8')) as { marks?: unknown };
    if (!Array.isArray(parsed.marks)) return [];
    return parsed.marks.filter((m): m is Mark => typeof m?.y === 'number' && typeof m?.label === 'string').sort((a, b) => a.y - b.y);
  } catch { return []; }
}

const minutes = (s: number) => (s < 5400 ? `${Math.max(1, Math.round(s / 60))} min` : s < 2 * 86_400 ? `${Math.round(s / 3600)} hr` : `${Math.round(s / 86_400)} days`);

/**
 * What happened to the machine between its readings: it was off for a while (it had been up for less time than at
 * the reading before, and the time it started is well after that reading), or its turbo boost was switched.
 */
export function eventsOf(lines: Line[]): HardwareEvent[] {
  const out: HardwareEvent[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const was = lines[i - 1], now = lines[i];
    if (now[1] < was[1]) { const off = now[0] - now[1] - was[0]; if (off > OFF_S) out.push({ x: was[0], label: `off ${minutes(off)}` }); }
    if (was[7] !== null && now[7] !== null && was[7] !== now[7]) out.push({ x: now[0], label: now[7] ? 'turbo on' : 'turbo off' });
  }
  return out;
}

/** The readings and runs of a stretch, as the chart and its bands draw them. `names` is each job's name by its id. */
export function buildHistory(lines: Line[], runs: RunLine[], names: Map<string, string>, from: number, to: number, bucket: number, since: number | null): HardwareHistory {
  const heat = new Map<number, { top: number; sum: number; n: number }>();
  const use = new Map<string, Map<number, number>>(), total = new Map<string, number>();
  for (const line of lines) {
    const k = Math.floor(line[0] / bucket) * bucket;
    if (line[2] !== null) { const e = heat.get(k) ?? { top: -Infinity, sum: 0, n: 0 }; e.top = Math.max(e.top, line[2]); e.sum += line[2]; e.n += 1; heat.set(k, e); }
    for (const [name, seconds] of Object.entries(line[8] ?? {})) {
      const cells = use.get(name) ?? new Map<number, number>();
      cells.set(k, (cells.get(k) ?? 0) + seconds); use.set(name, cells);
      total.set(name, (total.get(name) ?? 0) + seconds);
    }
  }
  const keys = [...heat.keys()].sort((a, b) => a - b);
  const services = [...total].sort((a, b) => b[1] - a[1]).slice(0, SERVICE_BANDS).map(([name]) => {
    const cells = [...use.get(name)!].sort((a, b) => a[0] - b[0]).map(([k, seconds]) => [k, Math.round(seconds / bucket * 1000) / 1000] as [number, number]);
    return { name, cells, top: Math.max(...cells.map((c) => c[1])) };
  });
  const jobs = new Map<string, JobRuns>();
  for (const [start, seconds, ok, id] of runs) {
    const job = jobs.get(id) ?? { id, name: names.get(id) ?? 'A job no longer scheduled', seconds: 0, runs: [] };
    job.runs.push([start, seconds, ok]); job.seconds += seconds; jobs.set(id, job);
  }
  return {
    from, to, bucket,
    peak: keys.map((k) => [k + bucket / 2, heat.get(k)!.top]),
    average: keys.map((k) => { const e = heat.get(k)!; return [k + bucket / 2, Math.round(e.sum / e.n * 10) / 10]; }),
    events: eventsOf(lines).filter((e) => e.x >= from),
    services, jobs: [...jobs.values()].sort((a, b) => b.seconds - a.seconds),
    since,
  };
}

/** The machine's history over a stretch that ends now. */
export function hardwareHistory(range: RangeId, names: Map<string, string>, now = Date.now()): HardwareHistory {
  const { span, bucket } = RANGES[range], to = Math.round(now / 1000), from = to - span;
  const first = daysIn(dir())[0], oldest = first ? rows<Line>(path.join(dir(), `${first}.jsonl`))[0]?.[0] ?? null : null;
  // A run that began before the stretch and was still going in it counts: a job runs for at most a few hours.
  const runs = between<RunLine>(runsDir(), from - 6 * 3600, to).filter((r) => r[0] + r[1] >= from);
  return buildHistory(between<Line>(dir(), from, to), runs, names, from, to, bucket, oldest);
}

/** The hottest the processor has been since `from` (s), or null when nothing was read. */
export function peakSince(from: number, now = Date.now()): number | null {
  let top: number | null = null;
  for (const line of between<Line>(dir(), from, Math.round(now / 1000))) if (line[2] !== null && (top === null || line[2] > top)) top = line[2];
  return top;
}
