// How the charts of an experiment's runs are scaled so they read at a glance (RunCharts.tsx draws them): the y axis
// zooms on where the curves are, not on the first steps' hockey stick or on a run that blew up; noisy curves are
// smoothed; ticks are round; run names lose the parts they all share. Pure functions, no drawing.

export type Pt = [number, number];
export interface ScaleLine { points: Pt[] }
export interface YRange {
  lo: number; hi: number;
  above: number;                       // lines that leave the top after the first steps
  highest: number;                     // the highest value of those lines
  start: number | null;                // where the first steps start, when that is off the top; else null
}

const log10 = (v: number) => Math.log10(v);
/** The value a fraction `q` of the way through sorted numbers. */
export function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return NaN;
  const at = (sorted.length - 1) * q, lo = Math.floor(at), hi = Math.ceil(at);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (at - lo);
}

/** Down (or up) to the nearest 1, 2 or 5 times a power of ten. */
export function round125(v: number, up: boolean): number {
  if (!(v > 0)) return v;
  const mag = 10 ** Math.floor(log10(v)), m = v / mag;
  const steps = [1, 2, 5, 10];
  const pick = up ? steps.find((s) => s >= m - 1e-9)! : [...steps].reverse().find((s) => s <= m + 1e-9)!;
  return +(pick * mag).toPrecision(12);
}

/** The first 5 % of the steps are the hockey stick: they are drawn, and do not set the scale. */
export const WARMUP = 0.05;
/** A line whose highest value is more than this many times the middle line's highest is off the top (log charts). */
export const OUTLIER_TIMES = 100;

/**
 * The y range that shows where the curves are. Each line counts from after the first 5 % of the steps (all of it when
 * it has nothing later). A line far above the others (100 times the middle line's highest on a log chart, 20 times
 * the usual size above it otherwise) leaves the top instead of squashing the rest, as long as such lines are at most a
 * third of them (more than that is a group, not a run that blew up) and leaving them out brings the chart much closer. Nothing leaves the bottom, where the best run of
 * a loss is. Level lines (`marks`) are kept in view when they are near. The bounds are round numbers.
 */
export function yRange(lines: ScaleLine[], log: boolean, marks: number[] = []): YRange | null {
  const ok = (y: number) => Number.isFinite(y) && (!log || y > 0);
  const all = lines.flatMap((line) => line.points);
  if (!all.some((p) => ok(p[1]))) return null;
  const xs = all.map((p) => p[0]), xLo = Math.min(...xs), xHi = Math.max(...xs), from = xLo + WARMUP * (xHi - xLo);
  const spans = lines.map((line) => {
    const good = line.points.filter((p) => ok(p[1]));
    const later = good.filter((p) => p[0] >= from);
    const ys = (later.length > 0 ? later : good).map((p) => p[1]);
    return ys.length > 0 ? { lo: Math.min(...ys), hi: Math.max(...ys) } : null;
  }).filter((span): span is { lo: number; hi: number } => span !== null);
  const tops = spans.map((s) => s.hi).sort((a, b) => a - b), bottoms = spans.map((s) => s.lo).sort((a, b) => a - b);
  const mid = quantile(tops, 0.5), size = Math.max(Math.abs(mid), Math.abs(quantile(bottoms, 0.5)), mid - bottoms[0]!);
  const far = log ? mid * OUTLIER_TIMES : mid + 20 * size;
  const out = tops.filter((v) => v > far), kept = Math.max(...tops.filter((v) => v <= far)), top = tops[tops.length - 1]!;
  // Worth it only when it is a few lines and the chart gets much closer: a decade on a log chart, a third of the height otherwise.
  const closer = log ? top >= kept * 10 : top - bottoms[0]! >= 3 * (kept - bottoms[0]!);
  const cap = out.length > 0 && out.length * 3 <= tops.length && closer ? far : Infinity;
  let hi = Math.max(...tops.filter((v) => v <= cap)), lo = bottoms[0]!;
  const above = tops.filter((v) => v > cap);
  for (const mark of marks.filter(ok)) {
    const near = log ? mark >= lo / 10 && mark <= hi * 10 : mark >= lo - (hi - lo) * 0.5 && mark <= hi + (hi - lo) * 0.5;
    if (near) { lo = Math.min(lo, mark); hi = Math.max(hi, mark); }
  }
  if (log) {
    lo = round125(lo, false); hi = round125(hi, true);
    if (lo === hi) { lo = round125(lo / 2, false); hi = round125(hi * 2, true); }
  } else {
    const step = niceStep(hi - lo || Math.abs(hi) || 1);
    lo = Math.floor(lo / step + 1e-9) * step; hi = Math.ceil(hi / step - 1e-9) * step;
    if (lo === hi) { lo -= step; hi += step; }
    lo = +lo.toPrecision(12); hi = +hi.toPrecision(12);
  }
  const first = all.filter((p) => ok(p[1]) && p[0] < from).map((p) => p[1]);
  const start = first.length > 0 && Math.max(...first) > hi ? Math.max(...first) : null;
  return { lo, hi, above: above.length, highest: above.length > 0 ? above[above.length - 1]! : 0, start };
}

/** A round step that cuts `span` into about five. */
export function niceStep(span: number): number {
  const raw = span / 5, mag = 10 ** Math.floor(log10(raw));
  return +([1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw - 1e-12) ?? raw).toPrecision(12);
}

export interface Tick { v: number; label: string }
/** A number as a tick or a legend shows it: 12.5k, 0.25, 3e-4. */
export function compact(v: number): string {
  const a = Math.abs(v);
  if (v === 0) return '0';
  if (a >= 1e6 || a < 1e-2) return v.toExponential(1).replace('+', '').replace(/\.0e/, 'e');
  if (a >= 1000) return `${+(v / 1000).toPrecision(3)}k`;
  return `${+v.toPrecision(3)}`;
}
/**
 * The ticks of a y axis. Log: every decade named; with up to three decades in view the 2s and 5s are named too, and
 * up to four decades get faint lines at each digit between (label ''). Linear: round steps.
 */
export function yTicks(lo: number, hi: number, log: boolean): Tick[] {
  if (!log) return linearTicks(lo, hi);
  const decades = log10(hi / lo), out: Tick[] = [];
  for (let k = Math.floor(log10(lo)); k <= Math.ceil(log10(hi)); k += 1) {
    for (let m = 1; m <= 9; m += 1) {
      const v = +(m * 10 ** k).toPrecision(12);
      if (v < lo * (1 - 1e-9) || v > hi * (1 + 1e-9)) continue;
      const named = m === 1 || (decades <= 3 && (m === 2 || m === 5));
      if (named || decades <= 4) out.push({ v, label: named ? compact(v) : '' });
    }
  }
  return out;
}
export function linearTicks(lo: number, hi: number): Tick[] {
  const step = niceStep(hi - lo || 1), out: Tick[] = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) out.push({ v: +v.toPrecision(12), label: compact(+v.toPrecision(12)) });
  return out;
}

/** A curve with this many points or more is smoothed. */
export const SMOOTH_FROM = 40;
/**
 * A noisy curve as a moving average that leans on the newest points (weight 0.6 on what came before, corrected so the
 * start is not pulled to zero), taken in log space on a log chart. A curve of under 40 points is returned as it is.
 */
export function smooth(points: Pt[], log: boolean, weight = 0.6): Pt[] {
  if (points.length < SMOOTH_FROM) return points;
  let last = 0, n = 0;
  return points.map(([x, y]) => {
    const v = log ? log10(y) : y;
    if (!Number.isFinite(v)) return [x, y] as Pt;
    last = last * weight + (1 - weight) * v;
    n += 1;
    const fixed = last / (1 - weight ** n);
    return [x, log ? 10 ** fixed : fixed] as Pt;
  });
}

/**
 * Run names without what they all share: split at `_`, the places where every name has the same word are dropped
 * ("lr1e-4_bb1e-5_steps40000_s101" and "…_s202" are "s101" and "s202", sharing "lr1e-4 bb1e-5 steps40000"). Names
 * with different numbers of words, or one name alone, are left as they are.
 */
export function shortNames(names: string[]): { names: string[]; shared: string } {
  if (names.length < 2) return { names, shared: '' };
  const words = names.map((name) => name.split('_'));
  if (words.some((w) => w.length !== words[0]!.length)) return { names, shared: '' };
  const same = words[0]!.map((word, i) => words.every((w) => w[i] === word));
  if (same.every(Boolean) || !same.some(Boolean)) return { names, shared: '' };
  return {
    names: words.map((w) => w.filter((_, i) => !same[i]).join('_')),
    shared: words[0]!.filter((_, i) => same[i]).join(' '),
  };
}

/** How many lines of a crowded chart keep a colour. */
export const NAMED = 8;
export const PICKED = 4;
/**
 * Which lines of a chart get a colour and a name. Up to eight: all of them. More: the four that matter by where they
 * are now, the best when one way is better (lowest with `good` down, highest with up), else the highest; the rest
 * are drawn thin and grey.
 */
export function pickLines(last: number[], good: 'down' | 'up' | ''): { picked: number[]; why: string } {
  const all = last.map((_, i) => i);
  if (last.length <= NAMED) return { picked: all, why: '' };
  const sorted = [...all].sort((a, b) => (good === 'down' ? last[a]! - last[b]! : last[b]! - last[a]!));
  return { picked: sorted.slice(0, PICKED), why: good === 'down' ? 'lowest now' : 'highest now' };
}
