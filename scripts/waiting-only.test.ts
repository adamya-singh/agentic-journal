import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildHorizon } from '../src/lib/horizon';
import { buildTaskBrief, type BriefTaskRef } from '../src/lib/task-brief';
import type { Task } from '../src/lib/types';

// A task whose own part is done and that only waits on someone outside (task-work `waiting.partDone`) is not
// something to do, whatever its date: the Horizon lists it apart, the brief calls it waiting, the late check skips it.
const root = mkdtempSync(path.join(tmpdir(), 'agentic-journal-waiting-only-'));
const backend = path.join(root, 'backend');
const tasksDir = path.join(backend, 'tasks');
process.env.BACKEND_DATA_DIR = backend;
process.env.JOB_APPLICATION_JOBS_DIR = path.join(root, 'jobs');
process.env.OPENCLAW_CLI_PATH = path.join(root, 'missing-openclaw-cli.mjs');
process.env.BRIEF_AGENT_DISABLED = '1';
process.env.TASK_WORKER_DISABLED = '1';

const now = new Date(2026, 11, 1, 12, 0);
const tasks: Task[] = [
  { id: 'sent', text: 'Send the signed offer letter back', dueDate: '2026-11-29' },
  { id: 'late', text: '[Stats] Homework 4', dueDate: '2026-11-29' },
  { id: 'ahead', text: 'Reference form from Prof. Lee', dueDate: '2026-12-03' },
];

describe('the Horizon', () => {
  const data = buildHorizon({ haveToDo: tasks, wantToDo: [], currentHaveToDoIds: [], completed: [], waitingOnly: new Set(['sent', 'ahead']), now });

  test('a past-due task that only waits is listed under waiting, not as overdue', () => {
    assert.deepEqual(data.waiting.filter((i) => i.id === 'sent').map((i) => [i.id, i.left]), [['sent', 'waiting']]);
    assert.notEqual(data.waiting[0].zone, 'hold');
    assert.ok(!data.holds.some((i) => i.id === 'sent'));
    assert.ok(!data.stale.some((i) => i.id === 'sent'));
    assert.ok(!data.items.some((i) => i.id === 'sent'));
  });

  test('a past-due task without the flag is overdue as before', () => {
    assert.deepEqual(data.holds.map((i) => [i.id, i.zone, i.left]), [['late', 'hold', '2d over']]);
  });

  test('a flagged task still to come waits too: it is not something to do before its date either', () => {
    assert.ok(data.waiting.some((i) => i.id === 'ahead'));
    assert.ok(!data.items.some((i) => i.id === 'ahead'));
  });

  test('with who and since when, the waiting item says so', () => {
    const waits = buildHorizon({ haveToDo: tasks, wantToDo: [], currentHaveToDoIds: [], completed: [], waitingOnly: new Map([['sent', { on: 'Edsel Tan (SpaceX recruiting)', since: '2026-11-28T15:00:00.000Z' }]]), now });
    const sent = waits.waiting.find((i) => i.id === 'sent');
    assert.equal(sent?.waitingOn, 'Edsel Tan (SpaceX recruiting)');
    assert.equal(sent?.waitingSince, '2026-11-28T15:00:00.000Z');
  });

  test('without the set nothing changes, and the list is always there', () => {
    const plain = buildHorizon({ haveToDo: tasks, wantToDo: [], currentHaveToDoIds: [], completed: [], now });
    assert.deepEqual(plain.waiting, []);
    assert.deepEqual(plain.holds.map((i) => i.id).sort(), ['late', 'sent']);
  });
});

describe('the brief', () => {
  const refs: BriefTaskRef[] = tasks.map((task) => ({ task, listType: 'have-to-do' }));
  const brief = (taskId: string, waitingOnly?: Set<string>) =>
    buildTaskBrief({ taskId, tasks: refs, completed: [], journal: [], waitingOnly, now })!;

  test('a past-due task that only waits says waiting, with no "over" and not in the hold', () => {
    const w = brief('sent', new Set(['sent'])).when;
    assert.equal(w.waiting, true);
    assert.equal(w.left, null);
    assert.equal(w.zone, 'orbit');
  });

  test('without the flag, or before its date, the brief is as before', () => {
    const late = brief('late', new Set(['sent'])).when;
    assert.equal(late.waiting, undefined);
    assert.equal(late.left, '2d over');
    assert.equal(late.zone, 'hold');
    const ahead = brief('ahead').when;
    assert.equal(ahead.waiting, undefined);
    assert.equal(ahead.zone, 'climb');
    assert.equal(brief('sent').when.zone, 'hold');
  });

  test('a flagged task still to come says waiting as well', () => {
    assert.equal(brief('ahead', new Set(['ahead'])).when.waiting, true);
  });
});

describe('the late check and the task-work file', () => {
  let run: typeof import('../src/app/api/tasks/late-check/run');
  let partDone: typeof import('../src/app/api/tasks/work/part-done');
  const writeJson = (name: string, value: unknown) => writeFileSync(path.join(tasksDir, name), JSON.stringify(value, null, 2));
  const record = (status: string, partDoneFlag?: boolean) => ({
    taskId: 'x', status, history: [],
    ...(status === 'waiting' ? { waiting: { on: 'Acme recruiting', since: '2026-11-28T12:00:00.000Z', checkAfter: '2026-12-02T12:00:00.000Z', checks: 0, ...(partDoneFlag ? { partDone: true } : {}) } } : {}),
  });

  before(async () => {
    rmSync(backend, { recursive: true, force: true });
    mkdirSync(tasksDir, { recursive: true });
    writeJson('have-to-do.json', { _comment: '', tasks });
    writeJson('want-to-do.json', { _comment: '', tasks: [] });
    writeJson('task-work.json', { _comment: '', version: 1, meta: {}, records: {
      sent: record('waiting', true), late: record('waiting'), ahead: record('queued'),
    } });
    run = await import('../src/app/api/tasks/late-check/run');
    partDone = await import('../src/app/api/tasks/work/part-done');
  });

  test('only a waiting record with partDone counts', () => {
    assert.deepEqual([...partDone.waitingOnlyIds()], ['sent']);
  });

  test('an unreadable file gives an empty set', () => {
    writeFileSync(path.join(tasksDir, 'task-work.json'), '{ not json');
    try {
      assert.deepEqual([...partDone.waitingOnlyIds()], []);
    } finally {
      writeJson('task-work.json', { _comment: '', version: 1, meta: {}, records: { sent: record('waiting', true) } });
    }
  });

  test('the overdue list skips it and a check on it is refused as not overdue', () => {
    assert.deepEqual(run.overdueTasks(now).map((t) => t.task.id), ['late']);
    const started = run.startLateCheck('sent', { auto: false }, now);
    assert.equal(!started.ok && started.code, 'not-overdue');
  });
});
