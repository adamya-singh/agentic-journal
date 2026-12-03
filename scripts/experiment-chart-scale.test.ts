// How the charts of an experiment's runs are scaled (src/lib/experiments/chart-scale.ts): the range that shows the
// curves, round ticks, smoothing, short names, and which lines of a crowded chart keep a colour.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compact, linearTicks, pickLines, round125, shortNames, smooth, yRange, yTicks, type Pt } from '../src/lib/experiments/chart-scale.ts';

const steps = Array.from({ length: 100 }, (_, i) => i * 100);
const line = (f: (step: number, i: number) => number) => ({ points: steps.map((s, i) => [s, f(s, i)] as Pt) });

test('round bounds: down or up to 1, 2 or 5 times a power of ten', () => {
  assert.deepEqual([round125(0.034, false), round125(0.034, true), round125(700, true), round125(5, false), round125(5, true)], [0.02, 0.05, 1000, 5, 5]);
});

test('the range shows where the curves are, not the first steps or a run that blew up', () => {
  // A hockey stick: 50 at the first step, then between 0.03 and 0.2.
  const stick = yRange([line((s, i) => (i < 3 ? 50 : 0.03 + 0.17 * Math.exp(-s / 2000)))], true)!;
  assert.deepEqual([stick.lo, stick.hi, stick.above], [0.02, 0.2, 0]);
  assert.equal(stick.start, 50);
  // Eight runs near 1, one that reached 1e12: it leaves the top, and is counted.
  const runs = [...Array.from({ length: 8 }, (_, r) => line(() => 0.5 + r * 0.1)), line((s, i) => (i > 50 ? 1e12 : 1))];
  const blown = yRange(runs, true)!;
  assert.deepEqual([blown.lo, blown.hi, blown.above, blown.highest], [0.5, 2, 1, 1e12]);
  // Linear: round steps around the curves, and a level line nearby stays in view.
  const flat = yRange([line(() => 0.62), line(() => 0.71)], false, [0.74, 40])!;
  assert.deepEqual([flat.lo, flat.hi, flat.above], [0.6, 0.75, 0]);
  // With three lines, the one that blew up still leaves the top; half of the lines being high is a group, and stays.
  const three = yRange([line(() => 0.03), line(() => 0.045), line((s, i) => (i > 50 ? 1e9 : 0.04))], true)!;
  assert.deepEqual([three.hi, three.above], [0.05, 1]);
  // Lines only a little above the rest are not worth leaving out.
  const near = yRange([...Array.from({ length: 9 }, () => line(() => 1e-3)), line(() => 0.09), line(() => 0.15)], true)!;
  assert.deepEqual([near.hi, near.above], [0.2, 0]);
  const groups = yRange([line(() => 1), line(() => 2), line(() => 5000), line(() => 9000)], true)!;
  assert.deepEqual([groups.lo, groups.hi, groups.above], [1, 10000, 0]);
  // The best run of a loss is far below the others: it stays in view.
  assert.equal(yRange([line(() => 1), line(() => 2), line(() => 3), line(() => 1e-5)], true)!.lo, 1e-5);
  // Nothing to draw: no range. A log chart ignores what is not above zero.
  assert.equal(yRange([{ points: [] }], true), null);
  assert.equal(yRange([{ points: [[0, 0], [1, -1]] }], true), null);
  // One level value still gets a range around it.
  const level = yRange([line(() => 3)], false)!;
  assert.ok(level.lo < 3 && level.hi > 3);
});

test('ticks: every decade on a log axis, the 2s and 5s when there is room, round steps otherwise', () => {
  assert.deepEqual(yTicks(0.02, 0.2, true).filter((t) => t.label).map((t) => t.label), ['0.02', '0.05', '0.1', '0.2']);
  assert.deepEqual(yTicks(1e-3, 1e2, true).map((t) => t.label), ['1e-3', '0.01', '0.1', '1', '10', '100']);
  assert.deepEqual(yTicks(0.01, 1, true).filter((t) => t.label).map((t) => t.label), ['0.01', '0.02', '0.05', '0.1', '0.2', '0.5', '1']);
  assert.deepEqual(linearTicks(0, 40000).map((t) => t.label), ['0', '10k', '20k', '30k', '40k']);
  assert.deepEqual([compact(12500), compact(0.25), compact(0.0003), compact(2.5e7), compact(0)], ['12.5k', '0.25', '3e-4', '2.5e7', '0']);
});

test('a long curve is smoothed and keeps its level; a short one is left alone', () => {
  const noisy = steps.map((s, i) => [s, 1 + (i % 2 ? 0.5 : -0.5)] as Pt);
  const out = smooth(noisy, false);
  assert.equal(out.length, noisy.length);
  assert.equal(out[0]![1], noisy[0]![1]);                                     // the start is not pulled to zero
  assert.ok(out.slice(10).every((p) => Math.abs(p[1] - 1) < 0.2));
  const short = noisy.slice(0, 10);
  assert.equal(smooth(short, false), short);
  assert.ok(smooth(steps.map((s) => [s, 1e-3] as Pt), true).every((p) => Math.abs(p[1] - 1e-3) < 1e-9));
});

test('run names lose the words they all share', () => {
  assert.deepEqual(shortNames(['lr1e-4_bb1e-5_s101', 'lr1e-4_bb1e-5_s202']), { names: ['s101', 's202'], shared: 'lr1e-4 bb1e-5' });
  assert.deepEqual(shortNames(['a_b', 'a_b_c']).shared, '');
  assert.deepEqual(shortNames(['one']).names, ['one']);
  assert.deepEqual(shortNames(['x_1', 'y_2']).shared, '');
});

test('a crowded chart colours the four lines that matter', () => {
  assert.deepEqual(pickLines([3, 1, 2], 'down'), { picked: [0, 1, 2], why: '' });
  const last = [9, 1, 8, 2, 7, 3, 6, 4, 5, 10];
  assert.deepEqual(pickLines(last, 'down'), { picked: [1, 3, 5, 7], why: 'lowest now' });
  assert.deepEqual(pickLines(last, 'up'), { picked: [9, 0, 2, 4], why: 'highest now' });
  assert.deepEqual(pickLines(last, '').why, 'highest now');
});
