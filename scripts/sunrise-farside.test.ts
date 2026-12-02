// Sunrise's far side: the ranking's first sixteen seats are forms on the four rings, a long series holds one seat,
// every slice with tasks has its sector, and a task OpenClaw added that he has not approved never leads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attentionReference } from '../src/lib/sunrise/attention-reference';
import { salienceSteps } from '../src/lib/sunrise/attention';
import { slotCount } from '../src/lib/sunrise/geometry';
import { toInput } from '../src/lib/sunrise/intent';
import { layoutReference } from '../src/lib/sunrise/layout-reference';
import {
  farBounds, farsideHalves, farsideItem, farsideSalience, farsideSeat, farsideSlices, farsideSplit, phantomItem, sliceWeights,
  underSeat, underSeatCount, underSliceKeys,
} from '../src/lib/sunrise/farside';
import { DEFAULT_SLICES, UNPLACED_SLICE, type FarTask } from '../src/lib/far-side/types';

const slices = DEFAULT_SLICES.filter((slice) => slice.name !== '');
const task = (id: string, slice: string, more: Partial<FarTask> = {}): FarTask => ({
  id, listType: 'want-to-do', title: id, short: id, slice, placed: true, theirs: false, score: 50, why: '', ...more,
});

test('the seats fill 3, 4, 4 and 5 from the inside, and a later seat is always further out', () => {
  const rings = Array.from({ length: slotCount }, (_, position) => farsideSeat(position).ring);
  assert.deepEqual(rings, [0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 3]);
  const entry = (i: number) => ({ task: task(`t${i}`, 'build'), rank: i, slice: 'build' });
  const hours = rings.map((_, position) => farsideItem(entry(position), position, 'Build').hours);
  for (let i = 1; i < hours.length; i++) assert.ok(hours[i] > hours[i - 1], `seat ${i} is further than seat ${i - 1}`);
  // Each ring's seats stay inside its own ring's hours.
  assert.ok(hours[2] < 48 && hours[3] > 48 && hours[6] < farBounds.climb && hours[10] < farBounds.altitude && hours[11] > farBounds.altitude);
});

test('the split never seats more than sixteen, placeholders included, and every slice with tasks has a slot', () => {
  // Build holds the whole head of the ranking; the other slices have one task each, far down.
  const tasks = [
    ...Array.from({ length: 40 }, (_, i) => task(`b${i}`, 'build')),
    task('career', 'career'), task('level', 'level-up'), task('school', 'fluidA'), task('fun', 'recharge'), task('errand', 'life'),
  ];
  const split = farsideSplit(tasks, slices);
  assert.ok(split.ring.length + split.phantoms.length <= slotCount);
  assert.equal(split.ring.length + split.phantoms.length, slotCount);
  for (const slice of split.slices) {
    assert.ok(split.ring.some((e) => e.slice === slice.key) || split.phantoms.includes(slice.key), `${slice.key} has a slot`);
  }
  assert.deepEqual(split.phantoms, ['career', 'level-up', 'fluidA', 'recharge', 'life']);
  // The seats are the head of the ranking, in order.
  assert.deepEqual(split.ring.map((e) => e.task.id), Array.from({ length: 11 }, (_, i) => `b${i}`));
  assert.equal(split.total, tasks.length);
  assert.equal(split.ring.length + split.rest.length + split.bundles.reduce((n, b) => n + b.tasks.length, 0), tasks.length);
});

test('a long series in one slice holds one seat, and the rest of it is one bundle', () => {
  const tasks = [
    ...Array.from({ length: 70 }, (_, i) => task(`cs${i}`, 'level-up', { project: 'stanford-cs336' })),
    ...Array.from({ length: 20 }, (_, i) => task(`x${i}`, 'build')),
    // Nine of a project is not a series.
    ...Array.from({ length: 9 }, (_, i) => task(`p${i}`, 'life', { project: 'move' })),
  ];
  const split = farsideSplit(tasks, slices);
  assert.equal(split.ring.filter((e) => e.task.project === 'stanford-cs336').length, 1);
  assert.equal(split.ring[0].task.id, 'cs0');
  // Life's nine come after Build's twenty: it holds its sector with a placeholder.
  assert.deepEqual(split.phantoms, ['life']);
  assert.equal(split.ring.length, slotCount - 1);
  assert.equal(split.bundles.length, 1);
  const [bundle] = split.bundles;
  assert.equal(bundle.id, 'bundle:far:level-up:stanford-cs336');
  assert.equal(bundle.tasks.length, 69);
  assert.equal(bundle.rank, 1);
  assert.ok(split.rest.every((e) => e.task.project !== 'stanford-cs336'));
  assert.ok(split.ring.some((e) => e.task.project === 'move') || split.rest.some((e) => e.task.project === 'move'));
});

test('a task whose slice is not drawn lands in the slice for tasks not placed yet', () => {
  const drawn = farsideSlices(slices, [task('a', 'build'), task('b', 'gone')]);
  assert.equal(drawn[drawn.length - 1].key, UNPLACED_SLICE);
  const split = farsideSplit([task('a', 'build'), task('b', 'gone')], slices);
  assert.deepEqual(split.slices.map((s) => s.key), ['build', UNPLACED_SLICE]);
  assert.equal(split.ring[1].slice, UNPLACED_SLICE);
  // An unclaimed fluid slice is not drawn.
  assert.ok(!farsideSlices(DEFAULT_SLICES, []).some((s) => s.key === 'fluidB'));
});

test('the ring program shows every slice with tasks, in the slices’ order, each as wide as its share', () => {
  const tasks = [
    ...Array.from({ length: 30 }, (_, i) => task(`b${i}`, 'build')),
    ...Array.from({ length: 120 }, (_, i) => task(`l${i}`, 'level-up')),
    task('career', 'career'), task('school', 'fluidA'), task('fun', 'recharge'), task('errand', 'life'),
  ];
  const split = farsideSplit(tasks, slices);
  const name = new Map(split.slices.map((s) => [s.key, s.name]));
  const items = [...split.ring.map((e) => farsideItem(e, e.position, name.get(e.slice)!)), ...split.phantoms.map(phantomItem)];
  const groups = split.slices.map((s) => s.key);
  const weights = sliceWeights(split);
  const stage = { viewportWidth: 1400, horizonY: 760, topLeft: { width: 420, height: 120 }, topRight: { width: 400, height: 80 } };
  const input = toInput({ items, groups, bounds: farBounds, dailies: false, weights }, stage, (item) => item.id.startsWith('slice:') ? 0 : 140);
  const layout = layoutReference(input);
  const shown = layout.sectors.slice(0, groups.length);
  assert.ok(shown.every((s) => s.shown), 'every slice has its sector');
  for (let i = 1; i < shown.length; i++) assert.ok(shown[i].a0 < shown[i - 1].a0, 'in the slices’ order, from the left');
  // Level Up holds most of the tasks, so it is the widest; a slice with one task is still more than a sliver.
  const width = (key: string) => { const s = shown[groups.indexOf(key)]; return s.a0 - s.a1; };
  assert.ok(width('level-up') > width('build') && width('build') > width('life'));
  assert.ok(width('life') >= 4);
  for (const w of weights.values()) assert.ok(w >= 1 / 16 && w <= 4 && Math.round(w * 16) === w * 16);
});

test('a task OpenClaw added that he has not approved never leads, even at the head of the ranking', () => {
  const salience = (theirs: boolean[]) => attentionReference({
    width: 1400, salience: theirs.map((t, position) => Math.round(farsideSalience(position, t) * salienceSteps)),
  });
  const plain = salience(Array.from({ length: 16 }, () => false));
  assert.equal(plain.levels[0], 3, 'the best leads');
  assert.ok(plain.levels.slice(1, 4).every((level) => level === 2), 'the next three open as hooks');
  const theirs = salience([true, true, false, ...Array.from({ length: 13 }, () => false)]);
  assert.ok(theirs.levels[0] < 2 && theirs.levels[1] < 2, 'neither of OpenClaw’s leads or opens');
  assert.equal(theirs.levels[2], 3, 'the best of his own leads');
  for (let position = 0; position < 16; position++) assert.ok(farsideSalience(position, true) * salienceSteps < 22);
});

test('the far side has two halves: Level Up, Recharge and Life are under the sun, each half ranked on its own', () => {
  // The whole ranking leads with Career; what is under the sun still has its own best by the sun.
  const tasks = [
    ...Array.from({ length: 30 }, (_, i) => task(`job${i}`, 'career')),
    ...Array.from({ length: 20 }, (_, i) => task(`learn${i}`, 'level-up')),
    task('build', 'build'), task('fun', 'recharge'), task('school', 'fluidA'), task('loose', 'nowhere'),
  ];
  const { above, under } = farsideHalves(tasks, slices);
  assert.deepEqual(above.slices.map((s) => s.key), ['career', 'build', 'fluidA', UNPLACED_SLICE]);
  assert.deepEqual(under.slices.map((s) => s.key), ['level-up', 'recharge']);
  for (const slice of under.slices) assert.ok(underSliceKeys.has(slice.key));
  // Every task is in exactly one half, and a rank is a place in its half.
  assert.equal(above.total + under.total, tasks.length);
  assert.equal(above.ring[0].task.id, 'job0');
  assert.deepEqual([under.ring[0].task.id, under.ring[0].rank], ['learn0', 0]);
  // Under the sun there are thirteen seats, placeholders included, and every slice there has a slot.
  assert.equal(under.ring.length + under.phantoms.length, underSeatCount);
  assert.ok(under.ring.some((e) => e.slice === 'recharge') || under.phantoms.includes('recharge'));
  assert.ok(above.ring.length + above.phantoms.length <= slotCount);
  // With nothing in its slices, nothing is under the sun.
  assert.equal(farsideHalves([task('a', 'career')], slices).under.total, 0);
});

test('the seats under the sun fill 4, 4 and 5 from the second ring out', () => {
  const seats = Array.from({ length: underSeatCount }, (_, position) => underSeat(position));
  assert.deepEqual(seats.map((seat) => seat.ring), [1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 3]);
  for (const seat of seats) assert.ok(seat.through > 0 && seat.through < 1);
  assert.deepEqual(underSeat(99), { ring: 3, through: 0.9 });
});
