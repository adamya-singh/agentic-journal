// Sunrise's motes: every open task with no form of its own still has a place in the sky, and no two names touch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildHorizon } from '../src/lib/horizon';
import { rings } from '../src/lib/sunrise/geometry';
import { lateThrough, moteCell, placeMotes, wideCells, type MoteItem, type MoteStage } from '../src/lib/sunrise/motes';

const stage: MoteStage = {
  cx: 700, cy: 800, kx: 1.1, ky: 1.1, core: 80,
  outerR: 1100, outerRy: 1100, underK: 1.1, underKy: 1.1, underPush: 64,
  sectors: [{ name: 'Data Context', a0: 174, a1: 120 }, { name: 'Regression', a0: 118, a1: 60 }, { name: 'Other', a0: 58, a1: 6 }],
  tracks: [{ name: 'Recharge', a0: 174, a1: 130 }, { name: 'Level Up', a0: 128, a1: 50 }, { name: 'Life', a0: 48, a1: 6 }],
};
const mote = (id: string, kind: MoteItem['kind'], group: string, hours = 0): MoteItem => ({ id, kind, name: id, title: id, group, hours });
const angleOf = (p: { x: number; y: number }, below = false) => Math.atan2(below ? p.y - stage.cy : stage.cy - p.y, p.x - stage.cx) * 180 / Math.PI;
const radiusOf = (p: { x: number; y: number }) => Math.hypot(p.x - stage.cx, p.y - stage.cy);

test('what is overdue lies on the horizon, on its subject’s side, further out the longer it has been due', () => {
  const items = [mote('day', 'late', 'Data Context', -20), mote('week', 'late', 'Data Context', -8 * 24), mote('months', 'late', 'Data Context', -70 * 24), mote('right', 'late', 'Other', -3 * 24)];
  const at = placeMotes(items, stage);
  for (const id of ['day', 'week', 'months', 'right']) assert.equal(at.get(id)!.y, stage.cy - 1, id);
  // Data Context's slice is left of the sun, Other's right of it.
  assert.ok(at.get('day')!.x < stage.cx && at.get('right')!.x > stage.cx);
  assert.ok(at.get('day')!.x > at.get('week')!.x && at.get('week')!.x > at.get('months')!.x, 'later is further from the sun');
  // Nothing lies on the sun, or past Orbit's edge.
  assert.ok(stage.cx - at.get('day')!.x > stage.core);
  assert.ok(stage.cx - at.get('months')!.x <= rings[4] * stage.kx + 1);
  assert.ok(lateThrough(0) === 0 && lateThrough(24 * 400) === 1);
  // Many due the same day do not pile onto one point.
  const same = placeMotes(Array.from({ length: 12 }, (_, i) => mote(`s${i}`, 'late', 'Data Context', -30 * 24)), stage);
  const xs = [...same.values()].map((p) => p.x).sort((a, b) => a - b);
  for (let i = 1; i < xs.length; i++) assert.ok(xs[i] - xs[i - 1] >= 13 - 1e-6);
});

test('tasks with no date are stars past the last ring, over their subject’s slice, and no two names touch', () => {
  const items = [
    ...Array.from({ length: 40 }, (_, i) => mote(`other${i}`, 'nodate', 'Other')),
    ...Array.from({ length: 5 }, (_, i) => mote(`data${i}`, 'nodate', 'Data Context')),
    mote('lone', 'nodate', 'A subject with no slice'),
  ];
  const at = placeMotes(items, stage);
  assert.equal(at.size, items.length, 'every one has a place');
  for (const [id, p] of at) {
    assert.ok(p.y < stage.cy, `${id} is above the horizon`);
    assert.ok(radiusOf(p) >= stage.outerR + 30, `${id} is past the last ring`);
  }
  // A subject's first stars stand over its own slice.
  assert.ok(angleOf(at.get('data0')!) > 118 && angleOf(at.get('other0')!) < 60);
  // Names run to the right of their lights: on one row two lights are a name apart, and rows are a name's height apart.
  const points = [...at.values()];
  for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) {
    const dx = Math.abs(points[i].x - points[j].x), dy = Math.abs(points[i].y - points[j].y);
    assert.ok(dy >= moteCell.row - 1e-6 || dx >= moteCell.width - 1e-6, `stars ${i} and ${j} would overlap`);
  }
  // The same tasks land in the same places.
  assert.deepEqual([...placeMotes(items, stage)], [...at]);
});

test('the rest of each section sits deeper under the sun, in its slice, in the order of the queue', () => {
  const items = [
    ...Array.from({ length: 100 }, (_, i) => mote(`up${i}`, 'want', 'Level Up')),
    ...Array.from({ length: 30 }, (_, i) => mote(`life${i}`, 'want', 'Life')),
  ];
  const at = placeMotes(items, stage);
  assert.equal(at.size, 130);
  const edge = rings[4] * stage.underK + stage.underPush;
  for (const [id, p] of at) {
    assert.ok(p.y > stage.cy, `${id} is under the horizon`);
    assert.ok(radiusOf(p) >= edge + 30, `${id} is deeper than the forms`);
  }
  // The top of the queue is nearest the forms; the bottom is furthest down.
  assert.ok(radiusOf(at.get('up0')!) < radiusOf(at.get('up99')!));
  const life = angleOf(at.get('life0')!, true);
  assert.ok(life < 50, `Life's first is in its slice (${life.toFixed(0)}°)`);
  const points = [...at.values()];
  for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) {
    const dx = Math.abs(points[i].x - points[j].x), dy = Math.abs(points[i].y - points[j].y);
    assert.ok(dy >= moteCell.row - 1e-6 || dx >= moteCell.width - 1e-6);
  }
});

test('a part of the sky that is not drawn holds no motes, and a dated task with no form keeps its distance', () => {
  const items = [mote('star', 'nodate', 'Other'), mote('want', 'want', 'Life'), mote('late', 'late', 'Other', -48), mote('soon', 'far', 'Regression', 5 * 24), mote('year', 'far', 'Regression', 200 * 24)];
  const bare = placeMotes(items, { ...stage, outerR: 0, outerRy: 0, underK: 0, underKy: 0 });
  assert.deepEqual([...bare.keys()], ['late']);
  const at = placeMotes(items, stage);
  assert.equal(at.size, 5);
  // Due this week: inside today's rings. Due in most of a year: out on the outer rings, short of the stars.
  assert.ok(radiusOf(at.get('soon')!) < rings[4] * stage.kx);
  assert.ok(radiusOf(at.get('year')!) > rings[4] * stage.kx + 40 && radiusOf(at.get('year')!) < stage.outerR);
  assert.ok(Math.abs(angleOf(at.get('soon')!) - 89) < 12, 'in its subject’s slice');
});

test('an undated task carries its subject, so its star has a slice to stand over', () => {
  const data = buildHorizon({
    haveToDo: [{ id: 'a', text: '[Data Context] Read the syllabus' }, { id: 'b', text: 'Call the bank' }],
    wantToDo: [], completed: [], currentHaveToDoIds: ['a'], dailies: [], now: new Date(2026, 10, 15, 12, 0),
  } as unknown as Parameters<typeof buildHorizon>[0]);
  assert.deepEqual(data.undated.map((u) => [u.id, u.group]), [['a', 'Data Context']]);
  assert.deepEqual(data.undatedRest.map((u) => [u.id, u.group]), [['b', 'Other']]);
});

test('a group of tasks has a run of cells to itself, so its name is clear of the next light even drawn large', () => {
  const items = [
    { ...mote('group', 'want', 'Level Up'), wide: true },
    ...Array.from({ length: 60 }, (_, i) => mote(`w${i}`, 'want', 'Level Up')),
  ];
  const at = placeMotes(items, stage);
  assert.equal(at.size, 61);
  const group = at.get('group')!;
  for (const [id, p] of at) {
    if (id === 'group' || Math.abs(p.y - group.y) > 1e-6) continue
    assert.ok(p.x < group.x - moteCell.width + 1e-6 || p.x >= group.x + wideCells * moteCell.width - 1e-6, `${id} sits in the group's name`);
  }
  // Two groups in one section do not run into each other: on one row they are a whole run apart, or rows apart.
  const two = placeMotes([{ ...mote('g1', 'want', 'Level Up'), wide: true }, { ...mote('g2', 'want', 'Level Up'), wide: true }, ...Array.from({ length: 30 }, (_, i) => mote(`w${i}`, 'want', 'Level Up'))], stage);
  const g1 = two.get('g1')!, g2 = two.get('g2')!;
  assert.ok(Math.abs(g1.y - g2.y) >= 2 * moteCell.row - 1e-6 || Math.abs(g1.x - g2.x) >= wideCells * moteCell.width - 1e-6, 'the two groups overlap');
  // It is where the section's first task would be: nearest the forms.
  assert.ok(radiusOf(group) <= Math.min(...[...at].filter(([id]) => id !== 'group').map(([, p]) => radiusOf(p))) + moteCell.width);
});

test('a want carries the project it is filed under, which is what a group is made from', () => {
  const data = buildHorizon({
    haveToDo: [], completed: [], currentHaveToDoIds: [], dailies: [], now: new Date(2026, 10, 15, 12, 0),
    wantToDo: [{ id: 'a', text: 'A1 tokenizer pass 1', projects: ['stanford-cs336-summer'] }, { id: 'b', text: 'Visit cursor cafe' }],
  } as unknown as Parameters<typeof buildHorizon>[0]);
  const all = Object.values(data.wantsBySection).flat();
  assert.equal(all.find((w) => w.id === 'a')?.project, 'stanford-cs336-summer');
  assert.equal('project' in all.find((w) => w.id === 'b')!, false);
});

// ---- The far side's lights (kind `ranked`): distance from the sun is the ranking.
const farStage: MoteStage = {
  cx: 700, cy: 800, kx: 1.1, ky: 1.1, core: 80,
  outerR: 470 * 1.1 + 30, outerRy: 470 * 1.1 + 30, underK: 0, underKy: 0, underPush: 64,
  sectors: [
    { name: 'career', a0: 174, a1: 150 }, { name: 'build', a0: 148, a1: 110 }, { name: 'level-up', a0: 108, a1: 40 },
    { name: 'life', a0: 38, a1: 6 },
  ],
  tracks: [],
};
const farSlices = ['career', 'build', 'level-up', 'life'];
const ranked = (id: string, group: string, rank: number, more: Partial<MoteItem> = {}): MoteItem => ({ id, kind: 'ranked', name: id, title: id, group, hours: 0, rank, ...more });
const farRadius = (p: { x: number; y: number }) => Math.hypot(p.x - farStage.cx, farStage.cy - p.y);
const noTwoTouch = (points: { x: number; y: number }[]) => {
  for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) {
    const dx = Math.abs(points[i].x - points[j].x), dy = Math.abs(points[i].y - points[j].y);
    assert.ok(dy >= moteCell.row - 1e-6 || dx >= moteCell.width - 1e-6, `lights ${i} and ${j} touch`);
  }
};

test('400 ranked lights all get a place past the fourth ring, no two names touch, and none is nearer than its rank allows', () => {
  // A skewed ranking: Level Up holds much of the head, the others are spread.
  const items = Array.from({ length: 400 }, (_, rank) => ranked(`t${rank}`, rank % 3 === 0 ? 'level-up' : farSlices[rank % 4], rank));
  const at = placeMotes(items, farStage);
  assert.equal(at.size, 400);
  for (const [id, p] of at) {
    assert.ok(p.y < farStage.cy, `${id} is above the horizon`);
    assert.ok(farRadius(p) >= farStage.outerR, `${id} is past the fourth ring`);
    assert.ok(p.floor !== undefined && farRadius(p) >= p.floor - 1e-6, `${id} is no nearer than its rank allows`);
  }
  noTwoTouch([...at.values()]);
  // Across slices too, a lower rank is further out: each hundred of the ranking lies further than the one before.
  const median = (from: number) => { const r = items.slice(from, from + 100).map((item) => farRadius(at.get(item.id)!)).sort((x, y) => x - y); return r[50]; };
  for (let from = 100; from < 400; from += 100) assert.ok(median(from) > median(from - 100) + 40, `ranks ${from}… lie further out`);
  assert.ok(farRadius(at.get('t399')!) > farRadius(at.get('t0')!) + 200);
  // Within one slice the order holds, give or take a few px of filling from the left.
  for (const slice of farSlices) {
    const mine = items.filter((item) => item.group === slice).map((item) => farRadius(at.get(item.id)!));
    for (let i = 0; i < mine.length; i++) for (let j = i + 1; j < mine.length; j++) {
      assert.ok(mine[i] <= mine[j] + 8, `${slice}: rank ${i} (${mine[i].toFixed(0)}) is beyond rank ${j} (${mine[j].toFixed(0)})`);
    }
  }
  assert.deepEqual([...placeMotes(items, farStage)], [...at], 'the same ranking lands in the same places');
});

test('the tasks OpenClaw has not placed yet are all beyond the last placed one', () => {
  const items = [
    ...Array.from({ length: 60 }, (_, rank) => ranked(`p${rank}`, farSlices[rank % 4], rank)),
    ...Array.from({ length: 30 }, (_, i) => ranked(`u${i}`, farSlices[i % 4], 60 + i, { unplaced: true })),
  ];
  const at = placeMotes(items, farStage);
  assert.equal(at.size, 90);
  const lastPlaced = Math.max(...items.filter((item) => !item.unplaced).map((item) => farRadius(at.get(item.id)!)));
  for (const item of items.filter((each) => each.unplaced)) assert.ok(farRadius(at.get(item.id)!) > lastPlaced, `${item.id} is past the placed ones`);
});

test('a ranked group keeps its run of cells, and its opened tasks follow it', () => {
  const items = [
    ranked('t0', 'level-up', 0),
    { ...ranked('bundle:far:level-up:cs336', 'level-up', 1), wide: true },
    ...Array.from({ length: 80 }, (_, i) => ranked(`t${i + 2}`, 'level-up', i + 2)),
  ];
  const at = placeMotes(items, farStage);
  assert.equal(at.size, items.length);
  const group = at.get('bundle:far:level-up:cs336')!;
  for (const [id, p] of at) {
    if (id.startsWith('bundle:') || Math.abs(p.y - group.y) > 1e-6) continue;
    assert.ok(p.x < group.x - moteCell.width + 1e-6 || p.x >= group.x + wideCells * moteCell.width - 1e-6, `${id} sits in the group's name`);
  }
  // Opened, its tasks come right after it, ahead of the rest of the ranking.
  const open = placeMotes([
    { ...ranked('g', 'level-up', 1), wide: true },
    ...Array.from({ length: 5 }, (_, i) => ranked(`m${i}`, 'level-up', 1, { member: true })),
    ...Array.from({ length: 40 }, (_, i) => ranked(`r${i}`, 'level-up', i + 2)),
  ], farStage);
  assert.ok(farRadius(open.get('m0')!) <= farRadius(open.get('r20')!));
});

test('with nothing drawn past the rings (outerR 0) the far side has no lights', () => {
  const items = Array.from({ length: 10 }, (_, rank) => ranked(`t${rank}`, 'build', rank));
  assert.equal(placeMotes(items, { ...farStage, outerR: 0, outerRy: 0 }).size, 0);
});

test('the far side\'s lights in a slice under the sun lie below the horizon, by rank, and the ones above stay above', () => {
  const stage: MoteStage = {
    ...farStage,
    sectors: [{ name: 'career', a0: 174, a1: 92 }, { name: 'build', a0: 88, a1: 6 }],
    underK: 1.1, underKy: 1.1, underPush: 64,
    tracks: [{ name: 'level-up', a0: 174, a1: 100 }, { name: 'recharge', a0: 98, a1: 60 }, { name: 'life', a0: 58, a1: 6 }],
  };
  const lower = ['level-up', 'recharge', 'life'];
  const items = [
    ...Array.from({ length: 60 }, (_, rank) => ranked(`a${rank}`, rank % 2 === 0 ? 'career' : 'build', rank)),
    ...Array.from({ length: 90 }, (_, rank) => ranked(`u${rank}`, lower[rank % 3], rank, { under: true })),
  ];
  const places = placeMotes(items, stage);
  assert.equal(places.size, items.length);
  const above = items.filter((item) => item.under !== true).map((item) => places.get(item.id)!);
  const under = items.filter((item) => item.under === true).map((item) => places.get(item.id)!);
  for (const point of above) assert.ok(point.y < stage.cy);
  // Under the sun, past the rings there (which are pushed down past the ground's strip).
  const edge = 470 * stage.underK + stage.underPush;
  for (const point of under) {
    assert.ok(point.y > stage.cy);
    assert.ok(Math.hypot(point.x - stage.cx, point.y - stage.cy) >= edge);
  }
  noTwoTouch(under);
  // The ranking is the distance there too: none is nearer than its rank allows.
  under.forEach((point) => assert.ok(Math.hypot(point.x - stage.cx, point.y - stage.cy) >= (point.floor ?? 0) - 1e-6));
  const out = under.map((point) => Math.hypot(point.x - stage.cx, point.y - stage.cy));
  assert.ok(out.slice(60).reduce((a, b) => a + b, 0) / 30 > out.slice(0, 30).reduce((a, b) => a + b, 0) / 30);
  // With no rings under the sun (today's side), nothing is placed there.
  assert.equal(placeMotes(items.filter((item) => item.under === true), { ...stage, underK: 0 }).size, 0);
});
