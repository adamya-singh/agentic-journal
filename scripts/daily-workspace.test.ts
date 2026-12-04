// A daily task opens to a workspace of its own, though it is no part of the open tasks: openTaskRefs leaves it out
// (nothing sorts, dates or hands it to OpenClaw's task work), dailyRefs has it, and the workspace's lookups
// (workspaceRef, loadTaskBrief) resolve it. On a data folder of its own.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agentic-journal-daily-workspace-'));
const backend = path.join(root, 'backend');
const tasksDir = path.join(backend, 'tasks');
const previous = process.env.BACKEND_DATA_DIR;
process.env.BACKEND_DATA_DIR = backend;
process.env.BRIEF_AGENT_DISABLED = '1';
process.env.TASK_WORKER_DISABLED = '1';

const write = (name: string, value: unknown) => fs.writeFileSync(path.join(tasksDir, name), JSON.stringify(value));
let build: typeof import('../src/app/api/tasks/brief/build');
before(async () => {
  fs.mkdirSync(tasksDir, { recursive: true });
  write('have-to-do.json', { _comment: '', tasks: [
    { id: 'essay', text: 'Write the essay draft', dueDate: '2026-12-05' },
    { id: 'leetcode', text: 'LeetCode problem of the day', isDaily: true },
  ] });
  write('want-to-do.json', { _comment: '', tasks: [] });
  build = await import('../src/app/api/tasks/brief/build');
});
after(() => {
  if (previous === undefined) delete process.env.BACKEND_DATA_DIR; else process.env.BACKEND_DATA_DIR = previous;
  fs.rmSync(root, { recursive: true, force: true });
});

test('the open tasks leave the daily out; dailyRefs has it', () => {
  assert.deepEqual(build.openTaskRefs().map((r) => r.task.id), ['essay']);
  assert.deepEqual(build.dailyRefs().map((r) => [r.task.id, r.listType]), [['leetcode', 'have-to-do']]);
});

test('a daily\'s workspace resolves: its ref and its brief', () => {
  const ref = build.workspaceRef('leetcode');
  assert.equal(ref?.task.id, 'leetcode');
  assert.equal(ref?.task.isDaily, true);
  assert.equal(build.workspaceRef('essay')?.task.id, 'essay');
  const brief = build.loadTaskBrief('leetcode', new Date(2026, 11, 3, 9));
  assert.ok(brief, 'the daily has a brief');
  assert.equal(brief.id, 'leetcode');
  assert.equal(brief.title, 'LeetCode problem of the day');
});

test('an unknown id still resolves to nothing', () => {
  assert.equal(build.workspaceRef('no-such-task'), null);
  assert.equal(build.loadTaskBrief('no-such-task', new Date(2026, 11, 3, 9)), null);
});
