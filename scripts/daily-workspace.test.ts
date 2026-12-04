// A daily task opens to a workspace of its own, though it is no part of the open tasks: openTaskRefs leaves it out
// (nothing sorts, dates or hands it to OpenClaw's task work), dailyRefs has it, and the workspace's lookups
// (workspaceRef, loadTaskBrief) resolve it. The practice dailies (LeetCode, TensorTonic) are told apart by their
// titles. On a data folder of its own.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { dailyMark } from '../src/lib/horizon.ts';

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

// DailyWorkspace.tsx is a client component: its imports are stubbed, so only the rule is tried.
function loadDailyKind(): (title: string) => string | null {
  const exports: Record<string, unknown> = {};
  const code = ts.transpileModule(fs.readFileSync(new URL('../src/components/sunrise/DailyWorkspace.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText;
  new Function('require', 'exports', code)(() => ({}), exports);
  return exports.dailyKind as (title: string) => string | null;
}

test('a practice daily is told by its title; TensorTonic first, since its daily names LeetCode too', () => {
  const dailyKind = loadDailyKind();
  assert.equal(dailyKind('Start doing TensorTonic like LeetCode'), 'tensortonic');
  assert.equal(dailyKind('one tensor tonic problem'), 'tensortonic');
  assert.equal(dailyKind('TENSORTONIC'), 'tensortonic');
  assert.equal(dailyKind('LeetCode problem of the day'), 'leetcode');
  assert.equal(dailyKind('do 1 leet code problem (1 hour)'), 'leetcode');
  assert.equal(dailyKind('work out for 10 minutes'), null);
  assert.equal(dailyKind('Tensor flow notes'), null);
});

test('the TensorTonic daily\'s bead reads TT, the LeetCode one LC', () => {
  assert.equal(dailyMark('Start doing TensorTonic like LeetCode'), 'TT');
  assert.equal(dailyMark('LeetCode problem of the day'), 'LC');
});
