// The GPU's history: one reading every half minute, kept 30 days, so the GPU's workspace on the Experiments page can
// draw how it has been used. A reading is one line of experiments/gpu-history/<day>.jsonl under the backend data
// dir: [time in s, busy %, memory MiB, heat °C, power W, fan % or null, what was on it or null, and of the machine:
// processors busy %, memory in use MiB, busiest processor %]. What was on it is a first-project (SO-ARM-101)
// experiment's bare id ("60", as every line before projects says it), "<project>:<id>" for another project's
// ("qwen:00"), or "~name" for jobs the Journal could not place. Lines from before the machine was read (Nov 29 2026)
// end at what was on it.
import fs from 'node:fs';
import path from 'node:path';
import { experimentsDir } from './store.ts';
import type { GpuQueueView } from './queue.ts';
import { FIRST_PROJECT } from './types.ts';
export { onGpuOf } from './types.ts';

export const KEEP_DAYS = 30;
/** The hottest a 3090 may run before it slows itself down: what "percent of its limit" means for heat. */
export const HEAT_LIMIT = 93;
const POWER_LIMIT = 350;      // when the card does not say
const GAP_S = 300;            // readings further apart than this are not joined

type Line = [number, number, number, number, number, number | null, string | null, (number | null)?, (number | null)?, (number | null)?];
/** t in ms; the rest are means over the point's stretch. cpu, ram and core are the machine's (null where it was not read). */
export interface GpuPoint { t: number; busy: number; memory: number; heat: number; power: number; fan: number | null; cpu: number | null; ram: number | null; core: number | null }
export interface GpuSpan { from: number; to: number; on: string }   // ms; `on` as in a line
export interface GpuHistory {
  from: number; to: number;            // ms: the stretch asked for
  points: (GpuPoint | null)[];         // evenly spaced; null where nothing was read
  spans: GpuSpan[];                    // what was on the GPU, oldest first
  limits: { memory: number; heat: number; power: number; ram: number; cores: number | null };   // MiB, °C, W, MiB: what 100 % is; and how many processors
  readings: number;                    // how many readings the stretch holds
  since: number | null;                // ms: the oldest reading kept at all
}

const dir = () => path.join(experimentsDir(), 'gpu-history');
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const fileOf = (day: string) => path.join(dir(), `${day}.jsonl`);
function days(): string[] {
  try { return fs.readdirSync(dir()).filter((name) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(name)).map((name) => name.slice(0, 10)).sort(); } catch { return []; }
}
function linesOf(day: string): Line[] {
  let text: string;
  try { text = fs.readFileSync(fileOf(day), 'utf8'); } catch { return []; }
  const out: Line[] = [];
  for (const row of text.split('\n')) {
    if (row === '') continue;
    try { const line = JSON.parse(row) as Line; if (Array.isArray(line) && typeof line[0] === 'number') out.push(line); } catch { /* a line cut short by a stop is skipped */ }
  }
  return out;
}

/**
 * What is on the GPU in a reading of the queue: the running experiment's id ("60" in the first project, "qwen:00" in
 * another), "~name" when it is in no record, or null.
 */
export function onGpu(view: GpuQueueView): string | null {
  const running = view.nodes.find((node) => node.running);
  if (!running) return null;
  if (running.experiment === null) return `~${running.name}`;
  return running.project === null || running.project === FIRST_PROJECT ? running.experiment : `${running.project}:${running.experiment}`;
}

/** Keeps one reading. Days older than 30 are dropped when a new day starts. */
export function appendReading(view: GpuQueueView): void {
  const gpu = view.gpu;
  if (!view.ok || !gpu) return;
  const machine = view.machine;
  const line: Line = [Math.round(view.readAt / 1000), gpu.busy, gpu.memoryUsed, gpu.heat, Math.round(gpu.power), gpu.fan, onGpu(view), machine?.cpu ?? null, machine?.ramUsed ?? null, machine?.core ?? null];
  const file = fileOf(dayOf(view.readAt)), fresh = !fs.existsSync(file);
  fs.mkdirSync(dir(), { recursive: true });
  fs.appendFileSync(file, `${JSON.stringify(line)}\n`);
  if (fresh) for (const day of days()) if (day < dayOf(view.readAt - KEEP_DAYS * 86_400_000)) fs.rmSync(fileOf(day), { force: true });
}

function readLines(from: number, to: number): Line[] {
  const out: Line[] = [];
  for (const day of days()) {
    if (day < dayOf(from) || day > dayOf(to)) continue;
    for (const line of linesOf(day)) if (line[0] * 1000 >= from && line[0] * 1000 <= to) out.push(line);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/**
 * The last `hours` up to `now`, as `count` evenly spaced points (each the mean of its readings), and what was on the
 * GPU. `card` is the newest reading, for what the card's memory and power limits are.
 */
export function readGpuHistory(hours: number, now: number, card: { memoryTotal: number; powerLimit: number | null } | null = null, count = 360, machine: { ramTotal: number | null; cores: number | null } | null = null): GpuHistory {
  const from = now - hours * 3_600_000, lines = readLines(from, now), width = (now - from) / count;
  const sums = Array.from({ length: count }, () => ({ n: 0, busy: 0, memory: 0, heat: 0, power: 0, fan: 0, fans: 0, cpu: 0, ram: 0, core: 0, machines: 0 }));
  const spans: GpuSpan[] = [];
  let before: Line | null = null;
  for (const line of lines) {
    const sum = sums[Math.min(count - 1, Math.floor((line[0] * 1000 - from) / width))];
    sum.n += 1; sum.busy += line[1]; sum.memory += line[2]; sum.heat += line[3]; sum.power += line[4];
    if (line[5] !== null) { sum.fan += line[5]; sum.fans += 1; }
    if (typeof line[7] === 'number') { sum.cpu += line[7]; sum.ram += line[8] ?? 0; sum.core += line[9] ?? line[7]; sum.machines += 1; }
    const at = line[0] * 1000, last = spans[spans.length - 1], joined = before !== null && line[0] - before[0] <= GAP_S;
    if (line[6] !== null) {
      if (last && joined && last.on === line[6] && before![6] === line[6]) last.to = at;
      else spans.push({ from: at, to: at, on: line[6] });
    }
    before = line;
  }
  const kept = days(), first = kept.length > 0 ? linesOf(kept[0])[0] : undefined;
  return {
    from, to: now,
    points: sums.map((sum, index) => (sum.n === 0 ? null : {
      t: Math.round(from + (index + 0.5) * width), busy: sum.busy / sum.n, memory: sum.memory / sum.n, heat: sum.heat / sum.n, power: sum.power / sum.n, fan: sum.fans > 0 ? sum.fan / sum.fans : null,
      cpu: sum.machines > 0 ? sum.cpu / sum.machines : null, ram: sum.machines > 0 ? sum.ram / sum.machines : null, core: sum.machines > 0 ? sum.core / sum.machines : null,
    })),
    spans,
    limits: { memory: card?.memoryTotal ?? 24576, heat: HEAT_LIMIT, power: card?.powerLimit ?? POWER_LIMIT, ram: machine?.ramTotal ?? 0, cores: machine?.cores ?? null },
    readings: lines.length,
    since: first ? first[0] * 1000 : null,
  };
}

/** The last week in a few numbers, for the brief: hours working (over 10 % busy), hours idle, hours not read, the most memory used (MiB). */
export function weekSummary(now: number, every = 30): { working: number; idle: number; unread: number; mostMemory: number; readings: number } {
  const lines = readLines(now - 7 * 86_400_000, now);
  let working = 0, idle = 0, mostMemory = 0;
  lines.forEach((line, index) => {
    // A reading stands for the time until the next one, up to a gap.
    const next = lines[index + 1], seconds = next && next[0] - line[0] <= GAP_S ? next[0] - line[0] : every;
    if (line[1] > 10) working += seconds; else idle += seconds;
    mostMemory = Math.max(mostMemory, line[2]);
  });
  return { working: working / 3600, idle: idle / 3600, unread: Math.max(0, 168 - (working + idle) / 3600), mostMemory, readings: lines.length };
}

/** The newest reading kept, if it is under ten minutes old: [time in ms, busy %, memory MiB, heat °C, power W, fan %, what was on it]. */
export function lastReading(now: number): { at: number; busy: number; memory: number; heat: number; power: number; fan: number | null; on: string | null; cpu: number | null; ram: number | null; core: number | null } | null {
  const line = readLines(now - 600_000, now).pop();
  return line ? { at: line[0] * 1000, busy: line[1], memory: line[2], heat: line[3], power: line[4], fan: line[5], on: line[6], cpu: line[7] ?? null, ram: line[8] ?? null, core: line[9] ?? null } : null;
}
/** Where the readings are kept, for whoever wants every one of them. */
export const gpuHistoryDir = dir;
