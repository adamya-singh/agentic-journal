import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { buildHorizon, dailyMark, fmtMinutes, shortenDaily } from '../src/lib/horizon';
import type { Task } from '../src/lib/types';

describe('Horizon dailies', () => {
  test('daily tasks ride the sun ring, not the zones, with today and the week checked off', () => {
    const now = new Date(2026, 9, 13, 10, 0);
    const haveToDo: Task[] = [
      { id: 'jobs', text: 'apply to jobs (5 apps or 30 minutes)', isDaily: true },
      { id: 'hw', text: '[Regression] Homework 3', dueDate: '2026-10-14' },
      { id: 'gym', text: 'work out for 10 minutes', isDaily: true },
    ];
    const wantToDo: Task[] = [{ id: 'cs336', text: 'do 30 minutes of karpathy videos or Stanford CS336', isDaily: true }];
    const week = [[], ['gym'], [], [], [], ['jobs', 'gym', 'cs336'], ['gym']];

    const data = buildHorizon({ haveToDo, wantToDo, currentHaveToDoIds: [], completed: [], dailyDoneByDay: week, now });

    assert.deepEqual(data.items.map((i) => i.id), ['hw']);
    assert.deepEqual(
      data.dailies.map((d) => [d.id, d.listType, d.short, d.minutes, d.done]),
      [
        ['jobs', 'have-to-do', 'Apply to jobs', 30, false],
        ['gym', 'have-to-do', 'Work out', 10, true],
        ['cs336', 'want-to-do', 'Karpathy videos…', 30, false],
      ],
    );
    assert.deepEqual(data.dailyWeek, [0, 1, 0, 0, 0, 3, 1]);
  });

  test('later tasks past the outer ring wait further out, soonest on the ring', () => {
    const now = new Date(2026, 9, 18, 10, 0);
    const haveToDo: Task[] = Array.from({ length: 9 }, (_, i) => ({ id: `t${i}`, text: `Later task ${i}`, dueDate: `2026-11-${String(10 + i * 4).padStart(2, '0')}` }));
    haveToDo[8] = { id: 't8', text: 'Submit Online Diploma Application', dueDate: '2027-01-15' };

    const data = buildHorizon({ haveToDo, wantToDo: [], currentHaveToDoIds: [], completed: [], now });

    assert.deepEqual(data.items.map((i) => i.id), ['t0', 't1', 't2', 't3', 't4', 't5']);
    assert.deepEqual(data.further.map((i) => [i.id, i.zone]), [['t6', 'orbit'], ['t7', 'orbit'], ['t8', 'orbit']]);
  });

  test('shortens daily task text and reads its length', () => {
    assert.deepEqual(shortenDaily('do 1 leetcode problem (1 hour)'), { short: '1 leetcode problem', minutes: 60 });
    assert.deepEqual(shortenDaily('work on aviro for 30 minutes'), { short: 'Work on aviro', minutes: 30 });
    assert.deepEqual(shortenDaily('stretch'), { short: 'Stretch', minutes: null });
    assert.equal(fmtMinutes(120), '2h');
    assert.equal(fmtMinutes(90), '1h 30m');
    assert.equal(fmtMinutes(40), '40m');
  });

  test('marks a daily with two letters for its bead on the sun', () => {
    assert.equal(dailyMark('do 1 leetcode problem (1 hour)'), 'LC');
    assert.equal(dailyMark('apply to jobs (5 apps or 30 minutes)'), 'AJ');
    assert.equal(dailyMark('work out for 10 minutes'), 'WO');
    assert.equal(dailyMark('do 30 minutes of karpathy videos or Stanford CS336'), 'KV');
    assert.equal(dailyMark('Start doing TensorTonic like LeetCode'), 'TT');
    assert.equal(dailyMark('stretch'), 'ST');
    assert.equal(dailyMark('1'), '·');
  });
});

test('no open task is dropped: old overdue ones and unqueued undated ones are still listed', async () => {
  const { buildHorizon } = await import('../src/lib/horizon');
  const now = new Date(2026, 10, 14, 12, 0);
  const haveToDo = [
    { id: 'recent', text: 'Essay', dueDate: '2026-11-12' },
    { id: 'old', text: 'Old reading', dueDate: '2026-09-01' },
    { id: 'queued', text: 'Queued, no date' },
    ...Array.from({ length: 12 }, (_, i) => ({ id: `loose${i}`, text: `Loose ${i}` })),
    { id: 'done', text: 'Done', completed: true },
  ];
  const data = buildHorizon({ haveToDo, wantToDo: [], currentHaveToDoIds: ['queued'], completed: [], now });
  assert.deepEqual(data.holds.map((h) => h.id), ['recent']);
  assert.deepEqual(data.stale.map((h) => [h.id, h.zone]), [['old', 'hold']]);
  assert.equal(data.hiddenStale, 1);
  assert.deepEqual(data.undated.map((u) => u.id), ['queued']);
  assert.deepEqual(data.undatedRest.map((u) => u.id), Array.from({ length: 12 }, (_, i) => `loose${i}`));
  const listed = [...data.items, ...data.further, ...data.holds, ...data.stale, ...data.undated, ...data.undatedRest].map((t) => t.id);
  assert.equal(new Set(listed).size, 15);
});
