import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appendReading, lastReading, onGpu, readGpuHistory, weekSummary } from '../src/lib/experiments/gpu-history.ts';
import { experimentBrief, experimentRef } from '../src/lib/experiments/brief.ts';
import type { GpuQueueView, QueueNode } from '../src/lib/experiments/queue.ts';

let dir: string, previous: string | undefined;
beforeEach(() => {
  previous = process.env.BACKEND_DATA_DIR;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gpu-history-test-'));
  process.env.BACKEND_DATA_DIR = dir;
});
afterEach(() => {
  if (previous === undefined) delete process.env.BACKEND_DATA_DIR;
  else process.env.BACKEND_DATA_DIR = previous;
  fs.rmSync(dir, { recursive: true, force: true });
});

const NOW = Date.UTC(2026, 10, 29, 12, 0, 0);
const node = (experiment: string | null, running: boolean): QueueNode => ({
  key: `k-${experiment}`, project: null, experiment, name: 'zero shift', analysis: null, running, stages: [], stage: 0, jobs: { total: 1, done: 0, failed: 0 }, current: null, startedAt: null, leftSeconds: null, startsAt: null,
});
const reading = (minutesAgo: number, busy: number, on: string | null, memory = 2048): GpuQueueView => ({
  ok: true, error: '', host: 'win11', readAt: NOW - minutesAgo * 60_000,
  gpu: { name: 'RTX 3090', busy, memoryUsed: memory, memoryTotal: 24576, heat: 60, power: 200, fan: 50, powerLimit: 370 },
  machine: { cpu: 12, cores: 16, core: 97, ramUsed: 6144, ramTotal: 24031 },
  nodes: on === null ? [node('61', false)] : [node(on === '?' ? null : on, true), node('61', false)], jobsLeft: 3, freeAt: null,
});

test('what is on the GPU is the running experiment, or the queue\'s name for jobs not in the record', () => {
  assert.equal(onGpu(reading(0, 90, '60')), '60');
  assert.equal(onGpu(reading(0, 90, '?')), '~zero shift');
  assert.equal(onGpu(reading(0, 0, null)), null);
});

test('readings are kept by day and read back as evenly spaced means with what was on the GPU', () => {
  for (let m = 59; m >= 40; m -= 1) appendReading(reading(m, 80, '60'));        // 20 minutes of experiment 60
  for (let m = 39; m >= 30; m -= 1) appendReading(reading(m, 0, null, 300));    // 10 minutes idle
  for (let m = 9; m >= 0; m -= 1) appendReading(reading(m, 40, '61'));          // then nothing read for 20 minutes, then 61
  appendReading({ ...reading(0, 99, '61'), ok: false });                        // a failed read keeps nothing
  assert.deepEqual(fs.readdirSync(path.join(dir, 'experiments', 'gpu-history')), ['2026-11-29.jsonl']);

  const history = readGpuHistory(1, NOW, { memoryTotal: 24576, powerLimit: 370 }, 6);   // six ten-minute points
  assert.equal(history.readings, 40);
  assert.deepEqual(history.points.map((p) => (p === null ? null : Math.round(p.busy))), [80, 80, 8, 0, null, 40]);   // a reading on a boundary belongs to the later point
  assert.deepEqual(history.limits, { memory: 24576, heat: 93, power: 370, ram: 0, cores: null });
  // The machine's processors and memory ride along; a line from before they were read has none.
  assert.deepEqual([history.points[0]?.cpu, history.points[0]?.core, history.points[0]?.ram], [12, 97, 6144]);
  fs.appendFileSync(path.join(dir, 'experiments', 'gpu-history', '2026-11-28.jsonl'), `[${(NOW - 30 * 3_600_000) / 1000},50,1000,50,100,40,"59"]\n`);
  const older = readGpuHistory(48, NOW, null, 48, { ramTotal: 24031, cores: 16 });
  assert.deepEqual([older.points[18]?.busy, older.points[18]?.cpu, older.limits.ram, older.limits.cores], [50, null, 24031, 16]);
  assert.deepEqual(history.spans.map((s) => [s.on, (s.to - s.from) / 60_000]), [['60', 19], ['61', 9]]);
  assert.equal(history.since, NOW - 59 * 60_000);

  const week = weekSummary(NOW);
  assert.equal(Math.round(week.working * 60), 30);   // 20 + 10 minutes over 10 % busy
  assert.equal(Math.round(week.idle * 60), 10);
  assert.equal(week.mostMemory, 2048);
  assert.deepEqual([lastReading(NOW)?.busy, lastReading(NOW)?.on], [40, '61']);
});

test('days older than 30 are dropped when a new day starts', () => {
  const folder = path.join(dir, 'experiments', 'gpu-history');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, '2026-10-01.jsonl'), '[1,1,1,1,1,null,null]\n');
  fs.writeFileSync(path.join(folder, '2026-11-20.jsonl'), '[1,1,1,1,1,null,null]\n');
  appendReading(reading(0, 50, '60'));
  assert.deepEqual(fs.readdirSync(folder).sort(), ['2026-11-20.jsonl', '2026-11-29.jsonl']);
});

test('the GPU has a workspace: a ref and a brief under "exp-gpu" that tell a chat the newest reading', () => {
  appendReading(reading(1, 80, '60'));
  assert.equal(experimentRef('exp-gpu')?.task.id, 'exp-gpu');
  const brief = experimentBrief('exp-gpu', new Date(NOW));
  assert.match(brief?.notesMarkdown ?? '', /80 % busy, 2\.0 GB of memory in use, 60 °C/);
  assert.match(brief?.notesMarkdown ?? '', /On it: experiment 60\./);
  assert.match(brief?.notesMarkdown ?? '', /processors are 12 % busy all together \(the busiest one 97 %\), with 6\.0 GB/);
});
