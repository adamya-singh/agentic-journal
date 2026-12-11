// What one chart of an experiment's runs shows, decided from its own data (chart-engine.ts draws it): the axes, the
// smoothing, which lines get a colour, seeds merged into one line, the baseline's dashed line, the y range in view,
// and the sentence that says why. Pure functions, no drawing. Every chart starts in the settings its data calls for
// ("Best per chart"); the person changes them under "Adjust".
import type { MonitorChart } from '@/lib/experiments/launches';

export type Pt = [number, number];
export interface Tick { v: number; label: string }
/** One line as a chart gets it: a name and its points, step first. */
export interface RunLine { name: string; points: Pt[] }
/** What a chart needs from MonitorChart. */
export type ChartData = Pick<MonitorChart, 'title' | 'log' | 'good' | 'marks' | 'clock'> & {
  series: RunLine[];
  base?: { label: string; series: RunLine[] };
};

/** The first tenth of the steps is the start of training: drawn, and not used to judge or scale the rest. */
export const WARM = 0.1;
/** Past this roughness a metric is mostly noise around a level (throughput), not a curve. */
export const ROUGH = 0.4;
/** Up to this many lines each keep a colour. */
export const SLOTS = 8;
/** With more lines than that, this many keep a colour: the ones that matter now. */
export const PICKED = 4;

const log10 = Math.log10;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

// ---- Numbers as they are shown

/** A number as a tick, a key or a tooltip shows it: 12.5k, 0.25, 3.6e-4. */
export function compact(v: number): string {
  if (!Number.isFinite(v)) return '–';
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e6 || a < 1e-2) return v.toExponential(2).replace('+', '').replace(/\.?0+e/, 'e');
  if (a >= 1000) return `${+(v / 1000).toPrecision(3)}k`;
  return `${+v.toPrecision(3)}`;
}
/** A round step (1, 2 or 5 times a power of ten) that cuts `span` into about `parts`. */
export function niceStep(span: number, parts: number): number {
  const raw = span / parts, mag = 10 ** Math.floor(log10(raw));
  return [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw - 1e-12 * mag) ?? raw;
}
/** A tick's number with as many digits as its step needs. */
export function fmtTick(v: number, step: number): string {
  const a = Math.abs(v);
  if (v === 0) return '0';
  if (a >= 1e6 || a < 1e-3) return v.toExponential(Math.max(0, Math.min(3, Math.ceil(log10(a / step) - 1e-9)))).replace('+', '');
  if (a >= 1000 && step >= 100) return `${+(v / 1000).toFixed(Math.max(0, -Math.floor(log10(step / 1000) + 1e-9)))}k`;
  return v.toFixed(Math.max(0, -Math.floor(log10(step) + 1e-9)));
}
/** A few round ticks of a linear axis over [a, b]. */
export function linTicks(a: number, b: number, parts = 4): Tick[] {
  const step = niceStep(b - a || 1, parts), out: Tick[] = [];
  for (let v = Math.ceil(a / step - 1e-9) * step; v <= b + step * 1e-9; v += step) { const r = +v.toPrecision(12); out.push({ v: r, label: fmtTick(r, step) }); }
  return out;
}
// A clock axis: steps people read a day in, from five minutes to a week.
const CLOCK_STEPS = [300, 900, 1800, 3600, 2 * 3600, 3 * 3600, 6 * 3600, 12 * 3600, 86_400, 2 * 86_400, 7 * 86_400];
const two = (n: number) => String(n).padStart(2, '0');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A time in seconds as a chart says it, in the reader's own time zone: "Dec 11" for a day, "15:35" for a time of day. */
export const clockDay = (s: number): string => { const d = new Date(s * 1000); return `${MONTHS[d.getMonth()]} ${d.getDate()}`; };
export const clockTime = (s: number): string => { const d = new Date(s * 1000); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
/** A few ticks of a clock axis over [a, b] seconds, on round local times: a time of day, or the day at midnight and on steps of days. */
export function clockTicks(a: number, b: number, parts = 6): Tick[] {
  const step = CLOCK_STEPS.find((s) => (b - a) / s <= parts) ?? CLOCK_STEPS[CLOCK_STEPS.length - 1], out: Tick[] = [];
  // Local midnight before a: every step is counted from a midnight, so ticks fall on round local times.
  const start = new Date(a * 1000); start.setHours(0, 0, 0, 0);
  if (step >= 86_400) {
    const days = step / 86_400, first = Math.floor(start.getTime() / 86_400_000);
    for (const d = new Date(start); d.getTime() / 1000 <= b; d.setDate(d.getDate() + 1)) {
      const v = d.getTime() / 1000;
      if (v >= a && (Math.round(d.getTime() / 86_400_000) - first) % days === 0) out.push({ v, label: clockDay(v) });
    }
    return out;
  }
  for (let v = start.getTime() / 1000; v <= b; v += step) if (v >= a) out.push({ v, label: new Date(v * 1000).getHours() === 0 && new Date(v * 1000).getMinutes() === 0 ? clockDay(v) : clockTime(v) });
  return out;
}
/** Which digits a log axis names: 1-2-5 over a short range, 1-3 over a few decades, the decades alone past that. */
export const logDigits = (decades: number): number[] => (decades <= 1.7 ? [1, 2, 5] : decades <= 3.5 ? [1, 3] : [1]);
/** The bottom of an axis moved down to the tick under it, so the place the lines end sits above a gridline with a number on it. */
export function snapDown(lo: number, hi: number, logy: boolean): number {
  let out = lo;
  for (let pass = 0; pass < 2; pass += 1) {
    const span = (hi - out) * 1.14;
    if (!logy) { const step = niceStep(span || 1, 4); out = Math.floor(lo / step + 1e-9) * step; }
    else if (span < 0.9) {
      const a = 10 ** lo, step = niceStep(10 ** (out + span) - 10 ** out || a, 5), q = Math.floor(a / step + 1e-9) * step, k = Math.floor(lo + 1e-9);
      out = q > 0 ? log10(q) : Math.max(...[1, 2, 5].map((m) => k + log10(m)).filter((v) => v <= lo + 1e-9));
    } else {
      const k = Math.floor(lo + 1e-9);
      out = k;
      for (const m of span <= 3.5 ? [1, 2, 5] : [1]) { const v = k + log10(m); if (v <= lo + 1e-9) out = v; }
    }
  }
  return out;
}
/** How jumpy the lines are: the usual step between neighbouring points over the range the line covers. Near 1 is noise, near 0 a curve. */
export function roughness(series: RunLine[], log: boolean): number {
  const q = (list: number[], part: number) => list[Math.min(list.length - 1, Math.floor(part * list.length))], each: number[] = [];
  for (const line of series) {
    const pts = line.points.filter((p) => Number.isFinite(p[1]) && (!log || p[1] > 0));
    if (pts.length < 40) continue;
    const from = pts[0][0] + WARM * (pts[pts.length - 1][0] - pts[0][0]);
    const v = pts.filter((p) => p[0] >= from).map((p) => (log ? log10(p[1]) : p[1]));
    const steps = v.slice(1).map((y, i) => Math.abs(y - v[i])).sort((a, b) => a - b), sorted = [...v].sort((a, b) => a - b);
    const span = q(sorted, 0.9) - q(sorted, 0.1);
    if (span > 0 && steps.length) each.push(q(steps, 0.5) / span);
  }
  each.sort((a, b) => a - b);
  return each.length ? q(each, 0.5) : 0;
}
/** The ticks of a log axis can leave its bottom without a number (1, 2, 3 never names 0.5): the lowest 1-2-5 value in view goes under them. */
export function underTick(a: number, b: number, ticks: Tick[], name: (q: number) => string): Tick[] {
  const first = ticks.length ? ticks[0].v : b;
  for (let k = Math.floor(a); k <= Math.floor(first); k += 1) for (const m of [1, 2, 5]) {
    const v = k + log10(m);
    if (v >= a - 1e-9 && v < first - 0.12) return [{ v, label: name(+(m * 10 ** k).toPrecision(12)) }, ...ticks];
  }
  return ticks;
}
/** A few round ticks of a log axis over [a, b] in decades, at any depth of zoom. `name` writes the value. */
export function logTicks(a: number, b: number, name: (q: number) => string): Tick[] {
  const decades = b - a, out: Tick[] = [];
  if (decades < 0.9) {
    const lo = 10 ** a, hi = 10 ** b, step = niceStep(hi - lo || lo, 5);
    for (let q = Math.ceil(lo / step - 1e-9) * step; q <= hi + step * 1e-9; q += step) { const r = +q.toPrecision(12); if (r > 0) out.push({ v: log10(r), label: name(r) }); }
    return underTick(a, b, out, name);
  }
  const every = decades > 10 ? 3 : decades > 5 ? 2 : 1, digits = every > 1 ? [1] : logDigits(decades);
  for (let k = Math.floor(a); k <= Math.ceil(b); k += 1) {
    if (((k % every) + every) % every !== 0) continue;
    for (const m of digits) { const q = m * 10 ** k, v = log10(q); if (v >= a - 1e-9 && v <= b + 1e-9) out.push({ v, label: name(+q.toPrecision(12)) }); }
  }
  return decades <= 3.5 ? underTick(a, b, out, name) : out;
}

// ---- Names

/** Names without the words they share. */
export function shortNames(names: string[]): string[] {
  if (names.length < 2) return names;
  const words = names.map((n) => n.split('_'));
  if (words.every((w) => w.length === words[0].length)) {
    const same = words[0].map((word, i) => words.every((w) => w[i] === word));
    return same.some(Boolean) && !same.every(Boolean) ? words.map((w) => w.filter((_, i) => !same[i]).join('_')) : names;
  }
  // A name that is the start of another keeps every word: "no_vae" must not shrink to "vae".
  if (names.some((a) => names.some((b) => b !== a && b.startsWith(`${a}_`)))) return names;
  let lead = 0;
  while (words.every((w) => w.length > lead + 1 && w[lead] === words[0][lead])) lead += 1;
  return lead === 0 ? names : words.map((w) => w.slice(lead).join('_'));
}
/** A run's name without its seed ("_s101"): the name of its setting. */
export const seedless = (name: string): string => name.split('_').filter((w) => !/^s\d+$/.test(w)).join('_');

// ---- Curves

/** A moving average that leans on the newest points, corrected at the start. */
export function smooth(pts: Pt[], weight: number): Pt[] {
  if (weight <= 0 || pts.length < 3) return pts;
  let last = 0, n = 0;
  return pts.map(([u, v]) => { last = last * weight + (1 - weight) * v; n += 1; return [u, last / (1 - weight ** n)] as Pt; });
}
/** The curve's value at u, between its points; NaN outside it. */
export function at(pts: Pt[], u: number): number {
  const n = pts.length;
  if (n === 0 || u < pts[0][0] || u > pts[n - 1][0]) return NaN;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (pts[mid][0] <= u) lo = mid; else hi = mid; }
  const a = pts[lo], b = pts[hi];
  return b[0] === a[0] ? a[1] : a[1] + (b[1] - a[1]) * (u - a[0]) / (b[0] - a[0]);
}
/** The middle of sorted numbers. */
export const median = (sorted: number[]): number => { const m = sorted.length >> 1; return sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2; };

// ---- What a chart's own data calls for

const WORDS: Record<string, string> = { lr: 'learning rate', bb: 'backbone learning rate', kl: 'KL weight' };
export interface Factor {
  index: number;                       // which word of the names (split at '_', seed left out)
  share: number;                       // the part of the spread of where runs end that it explains
  short: string;                       // its letters ("kl"), '' when the word is all value
  word: string;                        // its name in words ("KL weight")
  values: string[];                    // its values as the names write them ("kl1", "kl10"), in order
  label: (value: string) => string;    // a value as the key writes it ("kl 10")
}
/** The setting that separates where the runs end the most, when there are too many runs to tell apart and one setting does most of it. */
export function decidingFactor(series: RunLine[], log: boolean): Factor | null {
  const words = series.map((s) => seedless(s.name).split('_'));
  if (series.length <= SLOTS || !words.every((w) => w.length === words[0].length)) return null;
  const ends = series.map((s) => {
    const v = s.points.filter((p) => Number.isFinite(p[1]) && (!log || p[1] > 0)).map((p) => (log ? log10(p[1]) : p[1]));
    return median(v.slice(-Math.max(1, Math.round(v.length * 0.1))).sort((a, b) => a - b));
  });
  const mean = ends.reduce((a, b) => a + b, 0) / ends.length, total = ends.reduce((a, b) => a + (b - mean) ** 2, 0);
  let best: Factor | null = null;
  for (let index = 0; index < words[0].length && total > 0; index += 1) {
    const groups = new Map<string, number[]>();
    words.forEach((w, i) => { const list = groups.get(w[index]) ?? []; list.push(ends[i]); groups.set(w[index], list); });
    if (groups.size < 2 || groups.size > SLOTS) continue;
    let between = 0;
    for (const list of groups.values()) { const m = list.reduce((a, b) => a + b, 0) / list.length; between += list.length * (m - mean) ** 2; }
    const share = between / total;
    if (share >= 0.35 && (!best || share > best.share)) {
      const short = (words[0][index].match(/^[a-z]+/i) ?? [''])[0], num = (w: string) => parseFloat(w.slice(short.length));
      const values = [...groups.keys()].sort((a, b) => (num(a) - num(b)) || a.localeCompare(b));
      best = { index, share, short, word: WORDS[short] ?? (short || 'setting'), values, label: (w) => (short ? `${short} ${w.slice(short.length)}` : w) };
    }
  }
  return best;
}
export interface Flat { items: { name: string; value: number }[]; same: boolean }
/** A metric that does not move (memory): its value per setting, or null when it is a curve. */
export function flatValues(series: RunLine[]): Flat | null {
  if (series.length === 0) return null;
  const groups = new Map<string, number[]>();
  for (const s of series) {
    const pts = s.points.filter((p) => Number.isFinite(p[1]));
    if (pts.length < 2) return null;
    const from = pts[0][0] + WARM * (pts[pts.length - 1][0] - pts[0][0]);
    const v = pts.filter((p) => p[0] >= from).map((p) => p[1]).sort((a, b) => a - b), mid = median(v);
    if (v[v.length - 1] - v[0] > Math.abs(mid) * 0.01) return null;
    const k = seedless(s.name), list = groups.get(k) ?? [];
    list.push(mid); groups.set(k, list);
  }
  const items = [...groups].map(([name, list]) => ({ name, value: median(list.sort((a, b) => a - b)) }));
  const all = items.map((i) => i.value), same = Math.max(...all) - Math.min(...all) <= Math.abs(all[0]) * 0.01;
  return { items, same };
}

/** What a chart's data is like, read once per reading of it. */
export interface Traits {
  ref: number | null;                  // the first positive reference line, for "× reference"
  positive: boolean;                   // every value above zero: a log axis can show it
  settings: number;                    // how many settings (names without the seed)
  groupable: boolean;                  // some setting has more than one seed
  most: number;                        // the most points any line has
  noisy: boolean;                      // mostly noise around a level (throughput)
  calm: number;                        // the smoothing a long line gets: long for noise, light for a curve
  factor: Factor | null;               // the setting that separates a sweep's runs, when one does
  flat: Flat | null;                   // the value of a metric that never moves, when it does not
}
export function traits(chart: ChartData): Traits {
  const s = chart.series;
  const positive = s.every((line) => line.points.every((p) => p[1] > 0));
  const settings = new Set(s.map((line) => seedless(line.name))).size;
  // A metric that is mostly noise (throughput) gets a long average; a curve gets a light one.
  const noisy = roughness(s, chart.log && positive) > ROUGH;
  return {
    ref: chart.marks.find((m) => m.y > 0)?.y ?? null, positive, settings, groupable: settings < s.length,
    most: s.length ? Math.max(...s.map((line) => line.points.length)) : 0,
    noisy, calm: noisy ? 0.9 : 0.6, factor: decidingFactor(s, chart.log && positive), flat: chart.clock ? null : flatValues(s),
  };
}

export type YMode = 'lin' | 'log' | 'rel' | 'gap';
/** How a chart is drawn: what "Adjust" changes. */
export interface Settings {
  y: YMode;                            // linear, log, × reference (a multiple of the reference line), above best (distance to the lowest value)
  xlog: boolean;
  smooth: number;                      // 0..0.95, the weight of the moving average
  group: boolean;                      // one line per setting, the median of its seeds
  by: number | null;                   // every run, coloured by this word of the names (a Factor's index)
  band: boolean;                       // the seeds' spread shaded for every line, not only the one pointed at
  clip: boolean;                       // the y range leaves out the first steps and a run that blew up
}
/** The settings a chart starts in: what its own data calls for (see reason()). */
export function bestSettings(chart: ChartData, t: Traits): Settings {
  // A chart against the clock is drawn as it was read.
  if (chart.clock) return { xlog: false, clip: false, y: 'lin', smooth: 0, group: false, by: null, band: false };
  const long = t.most >= 40, logy: YMode = chart.log && t.positive ? 'log' : 'lin';
  const group = !t.factor && t.groupable && t.settings >= 2;
  return {
    xlog: false, clip: true,
    // A held-out loss with a reference line and few points reads best as a multiple of that line.
    y: t.noisy ? 'lin' : t.ref && t.positive && chart.log && chart.good === 'down' && !long ? 'rel' : logy,
    smooth: long ? t.calm : 0, group, by: t.factor ? t.factor.index : null, band: group && t.settings <= 3,
  };
}
/** Why the chart starts the way it does, in a sentence or two. */
export function reason(chart: ChartData, t: Traits, st: Settings): string {
  if (chart.clock) return chart.clock.why;
  if (t.flat) return 'Constant at every step, so a number instead of a flat line.';
  const parts: string[] = [];
  if (t.noisy) parts.push('Noise around a level, so a long average.');
  else if (st.y === 'rel') parts.push('Shown as a multiple of the baseline: under ×1 beats it.');
  else if (st.y === 'log') parts.push(st.smooth ? 'Log axis, lightly averaged.' : 'Log axis.');
  else parts.push('Linear axis: the range is narrow.');
  if (st.by != null && t.factor) parts.push(`Every run, coloured by ${t.factor.word}, the setting that separates where they end the most.`);
  else if (st.group) parts.push(st.band ? 'One line per setting; the shade is its seeds\' spread, so a gap inside the shade is not a difference.'
    : 'One line per setting, since no single setting separates the runs.');
  else if (t.settings === 1 && chart.series.length > 1) parts.push('Every seed drawn: how far apart they end is the question.');
  return parts.join(' ');
}
/** The y axis choices a chart offers: log ones only when every value is above zero. */
export function yModes(chart: ChartData, t: Traits): YMode[] {
  return ['lin', ...(t.positive ? ['log'] as const : []), ...(t.positive && t.ref ? ['rel'] as const : []), ...(t.positive && chart.good === 'down' ? ['gap'] as const : [])];
}

// ---- The axes

/** A value onto the axis' own scale and back: y as the y mode says, x linear or log. */
export interface Scale {
  fy: (y: number) => number; iy: (v: number) => number;
  fx: (x: number) => number; ix: (u: number) => number;
  yOk: (y: number) => boolean;         // the value can be shown on a log y axis
}
export function scaleOf(st: Settings, ref: number | null, floor: number): Scale {
  const m = st.y, r = ref ?? 1;
  return {
    fy: (y) => (m === 'lin' ? y : m === 'log' ? log10(y) : m === 'rel' ? log10(y / r) : log10(y - floor)),
    iy: (v) => (m === 'lin' ? v : m === 'log' ? 10 ** v : m === 'rel' ? r * 10 ** v : floor + 10 ** v),
    fx: (x) => (st.xlog ? log10(x) : x),
    ix: (u) => (st.xlog ? 10 ** u : u),
    yOk: (y) => (m === 'gap' ? y - floor > 0 : y > 0),
  };
}
/** How the y axis names a value: ×2 on "× reference", +0.01 on "Above best", the number otherwise. */
export const yName = (mode: YMode): ((q: number) => string) => (mode === 'rel' ? (q) => `×${compact(q)}` : mode === 'gap' ? (q) => `+${compact(q)}` : compact);
/** A value on the y axis, as words: the real number, or the multiple of the reference and the number. */
export const say = (mode: YMode, scale: Scale, v: number): string => (mode === 'rel' ? `×${+(10 ** v).toPrecision(3)} · ${compact(scale.iy(v))}` : compact(scale.iy(v)));

// ---- The lines

export interface Line {
  name: string;                        // the run's name, the setting's when seeds are merged, 'baseline' for the baseline
  short: string;                       // as the key writes it
  n: number;                           // how many runs it stands for
  pts: Pt[];                           // on the axes' own scale, smoothed
  raw: Pt[] | null;                    // before smoothing (one run only)
  lo: Pt[] | null; hi: Pt[] | null;    // the lowest and highest of its seeds, when it merges some
  last: number;                        // where it ends
  slot: number;                        // its colour, 0..7; -1 is grey
  tag: string | null;                  // its value of the setting the chart is coloured by
  base: boolean;                       // the baseline's dashed line
}
export interface Model { lines: Line[]; u0: number; u1: number; floor: number; scale: Scale }

/** Several runs as one line: their median at every step (or mean, only where every run has a value), with the lowest and highest beside it. */
function merge(name: string, members: { pts: Pt[]; raw: Pt[] }[], mean = false): Pick<Line, 'name' | 'n' | 'pts' | 'raw' | 'lo' | 'hi'> {
  if (members.length === 1) return { name, n: 1, pts: members[0].pts, raw: members[0].raw, lo: null, hi: null };
  const grid = [...new Set(members.flatMap((m) => m.pts.map((p) => p[0])))].sort((a, b) => a - b);
  const pts: Pt[] = [], lo: Pt[] = [], hi: Pt[] = [];
  for (const u of grid) {
    const vs = members.map((m) => at(m.pts, u)).filter(Number.isFinite).sort((a, b) => a - b);
    if (vs.length === 0 || (mean && vs.length < members.length)) continue;
    pts.push([u, mean ? vs.reduce((a, b) => a + b, 0) / vs.length : median(vs)]); lo.push([u, vs[0]]); hi.push([u, vs[vs.length - 1]]);
  }
  return { name, n: members.length, pts, raw: null, lo, hi };
}

/** The lines of a chart as its settings shape them. */
export function remodel(chart: ChartData, t: Traits, st: Settings): Model {
  const logy = st.y !== 'lin';
  // The floor of "Above best": just under the lowest any run's smoothed curve reached, so one stray low point does not set it.
  const lows = chart.series.map((line) => Math.min(...smooth(line.points, 0.8).map((p) => p[1])));
  const floor = lows.length ? 0.95 * Math.min(...lows) : 0;
  const scale = scaleOf(st, t.ref, floor);
  const shape = (line: RunLine) => {
    const raw = line.points.filter((p) => Number.isFinite(p[1]) && (!st.xlog || p[0] > 0) && (!logy || scale.yOk(p[1]))).map((p) => [scale.fx(p[0]), scale.fy(p[1])] as Pt);
    return { name: line.name, raw, pts: smooth(raw, st.smooth) };
  };
  const runs = chart.series.map(shape).filter((line) => line.pts.length > 0);
  let lines: Line[];
  const blank = { short: '', last: NaN, slot: -1, tag: null, base: false };
  if (st.group) {
    const groups = new Map<string, typeof runs>();
    for (const run of runs) { const k = seedless(run.name), list = groups.get(k) ?? []; list.push(run); groups.set(k, list); }
    lines = [...groups].map(([name, members]) => ({ ...blank, ...merge(name, members) }));
  } else lines = runs.map((run) => ({ ...blank, ...run, n: 1, lo: null, hi: null }));
  const short = shortNames(lines.map((l) => l.name));
  lines.forEach((l, i) => { l.short = short[i] || l.name; l.last = l.pts[l.pts.length - 1][1]; });
  // Coloured by one setting: every run wears the colour of its value of that setting.
  if (st.by != null && !st.group && t.factor) {
    const f = t.factor, by = st.by;
    lines.forEach((l) => { l.tag = seedless(l.name).split('_')[by] ?? null; l.slot = l.tag === null ? -1 : f.values.indexOf(l.tag); });
  }
  // Up to eight lines each keep a colour, in their own order. More: the four that matter now, the rest grey.
  else if (lines.length <= SLOTS) lines.forEach((l, i) => { l.slot = i; });
  else {
    lines.map((_, i) => i).sort((a, b) => (chart.good === 'down' ? lines[a].last - lines[b].last : lines[b].last - lines[a].last))
      .slice(0, PICKED).sort((a, b) => a - b).forEach((index, slot) => { lines[index].slot = slot; });
  }
  // The run this experiment is compared against: one dashed line, the mean of its seeds (a median of three jumps from
  // seed to seed), averaged a little longer than the runs so it reads as a level to compare with.
  const calmer = (line: RunLine) => { const l = shape(line); return l.raw.length >= 40 ? { ...l, pts: smooth(l.raw, Math.max(st.smooth, 0.85)) } : l; };
  const members = chart.base ? chart.base.series.map(calmer).filter((line) => line.pts.length > 0) : [];
  if (chart.base && members.length) {
    const b = merge('baseline', members, true);
    if (b.pts.length) lines.push({ ...b, base: true, short: chart.base.label, last: b.pts[b.pts.length - 1][1], slot: -1, tag: null });
  }
  const us = lines.flatMap((l) => [l.pts[0][0], l.pts[l.pts.length - 1][0]]);
  const u0 = us.length ? Math.min(...us) : 0;
  let u1 = us.length ? Math.max(...us) : 1;
  if (u1 === u0) u1 = u0 + 1;
  return { lines, u0, u1, floor, scale };
}
/** The y range that shows the curves in view: past the first steps, without a run that blew up, with a near reference line. */
export function fitY(model: Model, st: Settings, marks: { y: number }[], shown: Line[], ua: number, ub: number): [number, number] {
  const logy = st.y !== 'lin', { u0, u1, scale } = model, full = u1 - u0;
  const warm = st.clip && !st.xlog && ua <= u0 + WARM * full && ub - ua >= 0.5 * full ? u0 + WARM * full : -Infinity;
  const spans: [number, number][] = [];
  for (const l of shown) {
    let lo = Infinity, hi = -Infinity, any = false;
    for (const [u, v] of l.pts) { if (u < ua || u > ub || u < warm) continue; any = true; if (v < lo) lo = v; if (v > hi) hi = v; }
    // A line with no point in view but passing through it counts where it crosses the middle.
    if (!any && l.pts[0][0] <= ub && l.pts[l.pts.length - 1][0] >= ua) {
      const v = at(l.pts, clamp((ua + ub) / 2, l.pts[0][0], l.pts[l.pts.length - 1][0]));
      if (Number.isFinite(v)) { lo = hi = v; any = true; }
    }
    if (any) spans.push([lo, hi]);
  }
  if (spans.length === 0) return logy ? [-1, 1] : [0, 1];
  const tops = spans.map((s) => s[1]).sort((a, b) => a - b), bottom = Math.min(...spans.map((s) => s[0]));
  let hi = tops[tops.length - 1];
  // A run that blew up leaves the top instead of squashing the rest, when it is a few runs and the view gets much closer.
  if (st.clip && tops.length >= 3) {
    const mid = median(tops), size = Math.max(Math.abs(mid), mid - bottom);
    const far = logy ? mid + 2 : mid + 20 * size, kept = tops.filter((v) => v <= far), out = tops.length - kept.length;
    const keptTop = kept[kept.length - 1];
    const closer = logy ? hi >= keptTop + 1 : hi - bottom >= 3 * (keptTop - bottom);
    if (out > 0 && out * 3 <= tops.length && closer) hi = keptTop;
  }
  let lo = bottom;
  // A reference line near the curves is kept in view.
  for (const m of marks) {
    if (logy && !scale.yOk(m.y)) continue;
    const v = scale.fy(m.y), reach = logy ? 1 : (hi - lo || Math.abs(hi) * 0.02);
    if (v >= lo - reach && v <= hi + reach) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  }
  // A flat line is drawn flat: a linear axis never zooms closer than two percent of the value.
  if (!logy) { const least = Math.abs((hi + lo) / 2) * 0.02 || 1; if (hi - lo < least) { const mid = (hi + lo) / 2; lo = mid - least / 2; hi = mid + least / 2; } }
  else if (hi - lo < 0.02) { lo -= 0.01; hi += 0.01; }
  // Where the lines end is what gets compared: when that is low in the view, the axis reaches down to a numbered gridline under it.
  const ends = shown.map((l) => l.pts.filter((p) => p[0] <= ub).pop()?.[1]).filter((v): v is number => Number.isFinite(v));
  if (st.clip && st.y !== 'rel' && ends.length && Math.min(...ends) < lo + (hi - lo) / 3) lo = snapDown(lo, hi, logy);
  const pad = (hi - lo) * 0.07;
  return [lo - pad, hi + pad];
}

// ---- The caption

/** The links under a chart of a few runs, one per run on W&B; a chart of many leaves W&B to the band's button. */
export function captionLinks(series: { run: string }[], wandb: Map<string, string>): { run: string; href: string; label: string }[] {
  const linked = [...new Set(series.map((s) => s.run))].filter((run) => wandb.get(run));
  if (linked.length === 0 || linked.length > 3) return [];
  const names = shortNames(linked);
  return linked.map((run, i) => ({ run, href: wandb.get(run)!, label: linked.length === 1 ? 'W&B' : `W&B ${names[i]}` }));
}
