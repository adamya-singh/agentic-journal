// How one chart of an experiment's runs is drawn from its own data (src/lib/experiments/chart-view.ts): round ticks
// with a number under where the lines end, how noisy a metric is, short names, the setting that separates a sweep,
// a metric that never moves, the settings each kind of chart starts in, and the baseline's dashed line.
// The held-out losses and throughput below are experiment 61's, as /api/experiments/charts read them (rounded).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ROUGH, bestSettings, compact, decidingFactor, fitY, flatValues, logTicks, reason, remodel, roughness, shortNames, snapDown, traits,
  type ChartData, type Pt, type RunLine,
} from '../src/lib/experiments/chart-view.ts';

const log10 = Math.log10;
const close = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} is not ${b}`);
const chart = (over: Partial<ChartData>): ChartData => ({ title: 'Training loss', log: true, good: 'down', marks: [], series: [], ...over });
const steps = (n: number, every = 100) => Array.from({ length: n }, (_, i) => i * every);
const line = (name: string, xs: number[], f: (x: number, i: number) => number): RunLine => ({ name, points: xs.map((x, i) => [x, f(x, i)] as Pt) });
// Noise that does not change from run to run.
const rnd = (i: number, s: number) => { const x = Math.sin(i * 12.9898 + s * 78.233) * 43758.5453; return x - Math.floor(x); };

// ---- Experiment 61: two settings (no_vae at lr 3e-4 and its default), three seeds each, and the 52M baseline's three seeds.
const STEPS_61 = [0, 2500, 5000, 7500, 10000, 12500, 15000, 17500, 20000, 22500, 25000, 27500, 30000, 32500, 35000, 37500, 40000];
const HELDOUT_61: Record<string, number[]> = {
  'no_vae_lr3e-4_s101': [0.1113, 0.001608, 0.001057, 0.0009624, 0.0008425, 0.0004536, 0.0005429, 0.0008187, 0.000655, 0.0005806, 0.0004298, 0.0004042, 0.0004191, 0.0003402, 0.0003545, 0.000372, 0.0003318],
  'no_vae_lr3e-4_s202': [0.1709, 0.001824, 0.0006031, 0.00104, 0.0006652, 0.0007556, 0.0006816, 0.0005195, 0.0004622, 0.0004938, 0.0003949, 0.0003237, 0.0003829, 0.0004131, 0.000405, 0.0003742, 0.0004067],
  'no_vae_lr3e-4_s303': [0.2672, 0.001453, 0.001463, 0.0009584, 0.0004898, 0.0005721, 0.0006484, 0.000486, 0.0004675, 0.0003845, 0.0004844, 0.0004284, 0.0004158, 0.000436, 0.0004743, 0.0003868, 0.0005044],
  'no_vae_s101': [0.1113, 0.00215, 0.0009128, 0.001667, 0.000716, 0.000434, 0.000509, 0.0003631, 0.0005133, 0.0004476, 0.0003185, 0.0003317, 0.0003209, 0.0002657, 0.0002805, 0.0002767, 0.0002795],
  'no_vae_s202': [0.1709, 0.001673, 0.0009986, 0.0008532, 0.0007261, 0.0005955, 0.0006489, 0.0004221, 0.0003869, 0.0003883, 0.0003912, 0.0003483, 0.0003265, 0.0003856, 0.0004006, 0.0003742, 0.0003518],
  'no_vae_s303': [0.2672, 0.001259, 0.0006454, 0.0008874, 0.0005345, 0.000493, 0.0007177, 0.0004587, 0.0004449, 0.0003466, 0.0004476, 0.0003788, 0.0003089, 0.0003432, 0.0003555, 0.0003247, 0.0003857],
};
const BASE_61: Record<string, number[]> = {
  s101: [0.2401, 0.002047, 0.0009103, 0.0008459, 0.0004919, 0.000427, 0.0005143, 0.0004158, 0.0004242, 0.0003695, 0.0003047, 0.0003456, 0.0003387, 0.0003142, 0.000284, 0.0002872, 0.00029],
  s202: [0.2105, 0.001751, 0.0007697, 0.000675, 0.000737, 0.000666, 0.0005556, 0.0004556, 0.0003659, 0.0003829, 0.0003312, 0.0003611, 0.0003551, 0.0003561, 0.0003785, 0.0003305, 0.0003458],
  s303: [0.3486, 0.001886, 0.0007783, 0.0006187, 0.0005042, 0.000551, 0.0006588, 0.0004393, 0.0003695, 0.000383, 0.000327, 0.0003289, 0.0002919, 0.0003156, 0.0003317, 0.0002862, 0.0003419],
};
const of = (table: Record<string, number[]>) => Object.entries(table).map(([name, ys]) => line(name, STEPS_61, (_, i) => ys[i]));
const heldout61 = chart({
  title: 'Held-out start-90 loss', marks: [{ y: 0.00036, label: 'CNN-4800 / baseline reference (3.6e-4)' }],
  series: of(HELDOUT_61), base: { label: '52M ACT baseline', series: of(BASE_61) },
});
// Sixty points of two runs' throughput (samples/s), from step 13,400.
const THROUGHPUT_61: Record<string, number[]> = {
  'no_vae_lr3e-4_s101': [926, 914, 905, 929, 925, 937, 912, 924, 912, 907, 935, 894, 902, 901, 924, 917, 908, 929, 912, 928, 907, 934, 906, 914, 928, 911, 926, 904, 927, 923, 894, 900, 907, 916, 906, 898, 923, 911, 928, 903, 921, 914, 910, 922, 911, 929, 910, 938, 902, 906, 878, 908, 937, 901, 926, 911, 901, 926, 904, 940],
  'no_vae_lr3e-4_s202': [929, 1013, 916, 1018, 925, 1013, 931, 1011, 915, 926, 1011, 910, 982, 920, 1012, 931, 1005, 922, 1005, 931, 1013, 934, 1017, 916, 1018, 924, 1018, 936, 1021, 914, 921, 980, 914, 1015, 936, 1012, 926, 1021, 913, 1014, 923, 1016, 920, 1014, 915, 1016, 923, 1008, 926, 1009, 903, 927, 1016, 913, 1013, 926, 1019, 1007, 914, 1018],
};
const throughput61 = Object.entries(THROUGHPUT_61).map(([name, ys]) => line(name, steps(60, 130).map((x) => 13400 + x), (_, i) => ys[i]));

// A sweep as experiment 63 ran it: learning rate, backbone learning rate and KL weight, two seeds each. The KL weight
// decides where a run ends; the learning rate moves it a little.
const SWEEP = ['1e-4', '3e-4'].flatMap((lr) => ['1e-5', '1e-4'].flatMap((bb) => ['1', '10'].flatMap((kl) => ['s101', 's202'].map((seed) => `lr${lr}_bb${bb}_kl${kl}_steps40000_${seed}`))));
const sweep = SWEEP.map((name, r) => line(name, steps(120, 330), (x, i) => (name.includes('_kl10_') ? 0.07 : 0.03) * (name.startsWith('lr3e-4') ? 1.1 : 1) * (1 + 3 * Math.exp(-i / 10)) * (1 + 0.01 * rnd(i, r))));

test('numbers as the axes and the key write them', () => {
  assert.deepEqual([0.00036, 3.49028, 12500, 0.25, 0, 2e6].map(compact), ['3.6e-4', '3.49', '12.5k', '0.25', '0', '2e6']);
});

test('log ticks put a number under where the lines end: 0.5 under 1-2-3, and 1-3 ticks over a few decades', () => {
  const name = (q: number) => compact(q);
  assert.deepEqual(logTicks(log10(0.48), log10(3.2), name).map((t) => t.label), ['0.5', '1', '2', '3']);
  const decades = logTicks(log10(0.012), log10(3), name).map((t) => t.label);
  assert.deepEqual(decades, ['0.02', '0.03', '0.1', '0.3', '1', '3']);
  // Lines that fall to different levels: whatever the level, the axis fitted to them has a numbered tick at or under where they end.
  for (const end of [0.0151, 0.023, 0.04, 0.0077, 0.31, 4.4]) {
    const c = chart({ series: [line('a_s1', steps(200), (x, i) => end * (1 + 9 * Math.exp(-i / 20))), line('a_s2', steps(200), (x, i) => end * 1.4 * (1 + 9 * Math.exp(-i / 20)))] });
    const t = traits(c), st = bestSettings(c, t), m = remodel(c, t, st), [va, vb] = fitY(m, st, c.marks, m.lines, m.u0, m.u1);
    const ticks = logTicks(va, vb, name), ends = Math.min(...m.lines.map((l) => l.last));
    assert.ok(ticks.some((tick) => tick.v <= ends + 1e-9 && tick.v >= va), `no tick under ${end}: ${ticks.map((x) => x.label)}`);
  }
  // Experiment 61's held-out loss on a log axis: the lowest setting ends near 3e-4, and a tick sits under it.
  const t = traits(heldout61), st = { ...bestSettings(heldout61, t), y: 'log' as const }, m = remodel(heldout61, t, st);
  const [va, vb] = fitY(m, st, heldout61.marks, m.lines, m.u0, m.u1), ticks = logTicks(va, vb, name);
  assert.ok(ticks[0].v <= Math.min(...m.lines.map((l) => l.last)), ticks.map((x) => x.label).join(' '));
});

test('snapDown moves the bottom of the axis to the round number under it', () => {
  close(snapDown(0.62, 0.9, false), 0.6);
  close(10 ** snapDown(log10(0.016), log10(0.2), true), 0.01);       // a decade and more: down to the decade
  close(10 ** snapDown(log10(0.0155), log10(0.03), true), 0.015);     // less than one: down to a round step
  close(10 ** snapDown(log10(0.3), log10(3), true), 0.2);             // one decade: 1-2-5
});

test('roughness tells a noisy metric from a curve', () => {
  assert.ok(roughness(throughput61, false) > ROUGH, String(roughness(throughput61, false)));
  const curve = [line('a', steps(300), (x, i) => 0.02 + 0.2 * Math.exp(-i / 60) + 0.0005 * (rnd(i, 3) - 0.5))];
  assert.ok(roughness(curve, true) < 0.05);
  assert.equal(roughness([line('short', steps(20), (x, i) => rnd(i, 1))], false), 0);   // too few points to say
});

test('short names drop the words every name shares, and keep a name that starts another whole', () => {
  assert.deepEqual(shortNames(['no_vae_lr3e-4', 'no_vae']), ['no_vae_lr3e-4', 'no_vae']);
  assert.deepEqual(shortNames(['act_lr1e-4_s101', 'act_lr1e-4_s202']), ['s101', 's202']);
  assert.deepEqual(shortNames(['d256_ff1024_e2', 'd256_ff1024_e4']), ['e2', 'e4']);
  assert.deepEqual(shortNames(['run_a_x', 'run_b']), ['a_x', 'b']);
  assert.deepEqual(shortNames(['only']), ['only']);
});

test('the setting that separates a sweep is found, by name', () => {
  const f = decidingFactor(sweep, true)!;
  assert.equal(f.index, 2);
  assert.deepEqual([f.short, f.word, f.values, f.label('kl10')], ['kl', 'KL weight', ['kl1', 'kl10'], 'kl 10']);
  assert.equal(decidingFactor(sweep.slice(0, 8), true), null);       // eight lines keep their own colours
  // Nothing separates runs that end at the same place.
  assert.equal(decidingFactor(SWEEP.map((name, r) => line(name, steps(50), (x, i) => 0.05 + 0.001 * rnd(i, r))), true), null);
});

test('a metric that never moves is a number per setting', () => {
  // Experiment 61's peak GPU memory: every run at 3.49 GB, one seed 0.07 % higher.
  const vram = ['no_vae_lr3e-4_s101', 'no_vae_lr3e-4_s202', 'no_vae_lr3e-4_s303', 'no_vae_s101', 'no_vae_s202', 'no_vae_s303']
    .map((name) => line(name, steps(300, 133), () => (name === 'no_vae_s202' ? 3.49266 : 3.49028)));
  const flat = flatValues(vram)!;
  assert.deepEqual(flat, { items: [{ name: 'no_vae_lr3e-4', value: 3.49028 }, { name: 'no_vae', value: 3.49028 }], same: true });
  assert.equal(flatValues(throughput61), null);
  assert.equal(flatValues([]), null);
  const c = chart({ title: 'Peak GPU memory (GB)', log: false, series: vram });
  assert.equal(reason(c, traits(c), bestSettings(c, traits(c))), 'Constant at every step, so a number instead of a flat line.');
});

test('best per chart: a held-out loss with a reference, two settings with three seeds each', () => {
  const t = traits(heldout61), st = bestSettings(heldout61, t);
  assert.deepEqual(st, { xlog: false, clip: true, y: 'rel', smooth: 0, group: true, by: null, band: true });
  assert.equal(reason(heldout61, t, st), 'Shown as a multiple of the baseline: under ×1 beats it. One line per setting; the shade is its seeds\' spread, so a gap inside the shade is not a difference.');
  const m = remodel(heldout61, t, st), [a, b, base] = m.lines;
  assert.deepEqual(m.lines.map((l) => [l.short, l.n, l.slot, l.base]), [['no_vae_lr3e-4', 3, 0, false], ['no_vae', 3, 1, false], ['52M ACT baseline', 3, -1, true]]);
  // Each setting's line is the median of its seeds, with the lowest and highest beside it, as multiples of the reference.
  close(a.last, log10(0.0004067 / 0.00036));
  close(a.lo![16][1], log10(0.0003318 / 0.00036));
  close(a.hi![16][1], log10(0.0005044 / 0.00036));
  close(b.last, log10(0.0003518 / 0.00036));
  close(base.last, (log10(0.00029 / 0.00036) + log10(0.0003458 / 0.00036) + log10(0.0003419 / 0.00036)) / 3);
  // The reference line is in view, and the first steps (×300) are not what sets the top.
  const [va, vb] = fitY(m, st, heldout61.marks, m.lines, m.u0, m.u1);
  assert.ok(va < 0 && vb > 0 && vb < 1, `${va} ${vb}`);
});

test('best per chart: a noisy metric gets a long average on a linear axis', () => {
  const c = chart({ title: 'Training throughput (samples/s)', log: false, good: 'up', marks: [{ y: 738.5, label: 'baseline' }], series: throughput61 });
  const t = traits(c), st = bestSettings(c, t);
  assert.deepEqual([t.noisy, st.y, st.smooth, st.group], [true, 'lin', 0.9, false]);
  assert.equal(reason(c, t, st), 'Noise around a level, so a long average. Every seed drawn: how far apart they end is the question.');
});

test('best per chart: a sweep is every run, coloured by the setting that separates it', () => {
  const c = chart({ series: sweep, base: { label: "today's settings", series: [sweep[0]] } });
  const t = traits(c), st = bestSettings(c, t);
  assert.deepEqual([st.y, st.smooth, st.group, st.by, st.band], ['log', 0.6, false, 2, false]);
  assert.equal(reason(c, t, st), 'Log axis, lightly averaged. Every run, coloured by KL weight, the setting that separates where they end the most.');
  const m = remodel(c, t, st), runs = m.lines.filter((l) => !l.base);
  assert.equal(runs.length, 16);
  assert.ok(runs.every((l) => l.slot === (l.name.includes('_kl10_') ? 1 : 0) && l.tag === (l.name.includes('_kl10_') ? 'kl10' : 'kl1')));
  // Coloured otherwise: the four lowest now keep a colour, the rest are grey.
  const plain = remodel(c, t, { ...st, by: null });
  assert.deepEqual(plain.lines.filter((l) => l.slot >= 0).map((l) => l.name.split('_')[2]), ['kl1', 'kl1', 'kl1', 'kl1']);
  assert.equal(plain.lines.filter((l) => !l.base && l.slot < 0).length, 12);
  // Grouped: one line per setting, without the shade (more than three settings).
  const grouped = remodel(c, t, { ...st, by: null, group: true });
  assert.deepEqual([grouped.lines.filter((l) => !l.base).length, grouped.lines[0].n], [8, 2]);
});

test('the baseline is the mean of its seeds, only where every seed has a value, and averaged longer when long', () => {
  // Few points: no smoothing; the mean only where both seeds have a value (steps 2000 to 5000).
  const c = chart({ log: false, good: '', series: [line('run_s1', steps(10, 1000), (x) => x / 1000), line('run_s2', steps(10, 1000), (x) => x / 500)],
    base: { label: 'baseline', series: [line('s101', steps(10, 1000), (x) => 10 + x / 1000), line('s202', [2000, 3000, 4000, 5000], (x) => 20 + x / 1000)] } });
  const base = remodel(c, traits(c), bestSettings(c, traits(c))).lines.find((l) => l.base)!;
  assert.deepEqual(base.pts, [[2000, 17], [3000, 18], [4000, 19], [5000, 20]]);
  assert.deepEqual([base.short, base.n], ['baseline', 2]);
  // Forty points or more: each seed averaged with weight max(smoothing, 0.85) before the mean.
  const zig = (s: number) => line(`s${s}`, steps(50), (x, i) => (i % 2 ? 1 : 3) + s);
  const long = chart({ log: false, good: '', series: [line('run', steps(50), () => 1)], base: { label: 'b', series: [zig(0), zig(1)] } });
  const t = traits(long), st = bestSettings(long, t), got = remodel(long, t, st).lines.find((l) => l.base)!;
  assert.equal(st.smooth, 0.6);
  // A weight-0.85 average of 3,1,3,1,... corrected at the start, then the mean of the two seeds (one apart).
  let last = 0;
  const expect = steps(50).map((x, i) => { last = last * 0.85 + 0.15 * (i % 2 ? 1 : 3); return last / (1 - 0.85 ** (i + 1)) + 0.5; });
  got.pts.forEach(([, v], i) => close(v, expect[i], 1e-9));
});

test('a run that blew up leaves the top of the view instead of squashing the rest', () => {
  const runs = [...Array.from({ length: 6 }, (_, r) => line(`r_s${r}`, steps(100), (x, i) => (0.5 + 0.1 * r) * (1 + Math.exp(-i / 10)))), line('r_s9', steps(100), (x, i) => (i > 50 ? 1e12 : 1))];
  const c = chart({ series: runs }), t = traits(c), st = bestSettings(c, t), m = remodel(c, t, st);
  const [, vb] = fitY(m, st, [], m.lines, m.u0, m.u1);
  assert.ok(vb < 1, String(vb));
  const [, all] = fitY(m, { ...st, clip: false }, [], m.lines, m.u0, m.u1);
  assert.ok(all > 11);
});
