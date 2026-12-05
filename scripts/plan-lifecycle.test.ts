import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  applyPlanActionInJournal,
  type DayJournalWithRanges,
} from '../src/app/api/journal/plan-lifecycle-utils';

const date = '2026-11-12';
const now = '2026-11-12T15:00:00.000Z';
const plan = (over: Record<string, unknown> = {}) => ({
  taskId: 't1', listType: 'have-to-do' as const, entryMode: 'planned' as const, planId: 'p1', planStatus: 'active' as const, ...over,
});
const entries = (journal: DayJournalWithRanges, hour: string) => {
  const slot = (journal as Record<string, unknown>)[hour];
  return (Array.isArray(slot) ? slot : slot ? [slot] : []) as Array<Record<string, unknown>>;
};

test('acting on a task plan fulfils it and logs the task in the same hour', () => {
  for (const action of ['in-progress', 'complete'] as const) {
    const journal = { '2pm': plan() } as unknown as DayJournalWithRanges;
    const result = applyPlanActionInJournal(journal, date, 'p1', { kind: 'hour', hour: '2pm' }, action, now);
    assert.equal(result.status, 'applied');
    assert.equal(result.loggedCreated, true);
    const slot = entries(journal, '2pm');
    assert.equal(slot.find((entry) => entry.entryMode === 'planned')?.planStatus, 'completed');
    assert.deepEqual(slot.find((entry) => entry.entryMode === 'planned')?.completedByLogRef, { date, hour: '2pm' });
    assert.equal(slot.filter((entry) => entry.entryMode === 'logged' && entry.taskId === 't1').length, 1);
    // Pressing again adds no second log.
    assert.equal(applyPlanActionInJournal(journal, date, 'p1', { kind: 'hour', hour: '2pm' }, action, now).loggedCreated, false);
    assert.equal(entries(journal, '2pm').filter((entry) => entry.entryMode === 'logged').length, 1);
  }
});

test('a task range plan logs the same range', () => {
  const journal = { ranges: [plan({ start: '1pm', end: '3pm' })] } as unknown as DayJournalWithRanges;
  const result = applyPlanActionInJournal(journal, date, 'p1', { kind: 'range', start: '1pm', end: '3pm' }, 'complete', now);
  assert.equal(result.loggedCreated, true);
  const logged = (journal.ranges ?? []).filter((range) => range.entryMode === 'logged');
  assert.equal(logged.length, 1);
  assert.deepEqual([logged[0].start, logged[0].end], ['1pm', '3pm']);
});

test('a plan that was replanned or cancelled is not acted on', () => {
  for (const planStatus of ['rescheduled', 'canceled'] as const) {
    const journal = { '2pm': plan({ planStatus }) } as unknown as DayJournalWithRanges;
    const result = applyPlanActionInJournal(journal, date, 'p1', { kind: 'hour', hour: '2pm' }, 'complete', now);
    assert.equal(result.status, 'not-actionable');
    assert.equal(entries(journal, '2pm')[0].planStatus, planStatus);
    assert.equal(entries(journal, '2pm').length, 1);
  }
});

test('a missed plan can still be done late', () => {
  const journal = { '9am': plan({ planStatus: 'missed', missedAt: now }) } as unknown as DayJournalWithRanges;
  assert.equal(applyPlanActionInJournal(journal, date, 'p1', { kind: 'hour', hour: '9am' }, 'complete', now).status, 'applied');
});

test('In Progress fulfils a task plan and leaves the task open; Complete closes it', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'agentic-journal-plan-action-'));
  process.env.BACKEND_DATA_DIR = root;
  try {
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const writeJson = (file: string, data: unknown) => {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(data));
    };
    const general = path.join(root, 'tasks', 'have-to-do.json');
    writeJson(general, { _comment: '', tasks: [{ id: 't1', text: 'Stats HW 4' }] });
    writeJson(path.join(root, 'tasks', 'want-to-do.json'), { _comment: '', tasks: [] });
    writeJson(path.join(root, 'journal', `${today}.json`), { '2pm': plan() });
    const { POST } = await import('../src/app/api/journal/plan-action/route');
    const { NextRequest } = await import('next/server');
    const act = async (action: 'in-progress' | 'complete') => (await POST(new NextRequest('http://localhost/api/journal/plan-action', {
      method: 'POST',
      body: JSON.stringify({ date: today, planId: 'p1', source: { kind: 'hour', hour: '2pm' }, action }),
    }))).json();
    const openIds = () => (JSON.parse(readFileSync(general, 'utf8')) as { tasks: { id: string }[] }).tasks.map((task) => task.id);

    const started = await act('in-progress');
    assert.equal(started.success, true);
    assert.equal(started.planStatus, 'completed');
    assert.equal(started.taskCompletionChanged, false);
    assert.deepEqual(openIds(), ['t1']);

    const done = await act('complete');
    assert.equal(done.success, true);
    assert.equal(done.taskCompletionChanged, true);
    assert.deepEqual(openIds(), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
    delete process.env.BACKEND_DATA_DIR;
  }
});
