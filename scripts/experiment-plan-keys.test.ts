// The one-time cleanup (scripts/migrate-experiment-plan-keys.ts): experiments planned before numbers were given at
// the start held a number as their key. After it, none does, and the next experiment to start gets the number after
// the last one that ran. Each test is one result the page, the workspace, a tool or he receives, on production-shaped
// data: SO-ARM-101's record of Dec 7 2026 (planned 64 to 81, 77 ready, 70 the last that ran) with a write-up, launch
// plans, charts, kept chart readings and workspace entries filed under the planned ones' old keys.
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import type { ExperimentAnswer, ExperimentsView, ExperimentStore, Writeup } from '../src/lib/experiments/types.ts';
import type { LaunchPlan, MonitorView } from '../src/lib/experiments/launches.ts';
import type { ChartsView } from '../src/lib/experiments/charts.ts';
import type { TaskBrief } from '../src/lib/task-brief.ts';

let records: typeof import('../src/app/api/experiments/route');
let writeups: typeof import('../src/app/api/experiments/writeup/route');
let launches: typeof import('../src/app/api/experiments/launch/route');
let charts: typeof import('../src/app/api/experiments/charts/route');
let briefs: typeof import('../src/app/api/tasks/brief/route');
let launchStore: typeof import('../src/lib/experiments/launches');

const ROOT = path.join(import.meta.dirname, '..');
const saved = { ...process.env };
let dir: string, data: string;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'experiment-plan-keys-test-'));
  Object.assign(process.env, { GPU_QUEUE_DISABLED: '1', GPU_HISTORY_DISABLED: '1', WANDB_DISABLED: '1' });
  delete process.env.LAUNCH_ROOT;
  records = await import('../src/app/api/experiments/route');
  writeups = await import('../src/app/api/experiments/writeup/route');
  launches = await import('../src/app/api/experiments/launch/route');
  charts = await import('../src/app/api/experiments/charts/route');
  briefs = await import('../src/app/api/tasks/brief/route');
  launchStore = await import('../src/lib/experiments/launches');
});
after(() => { process.env = saved; fs.rmSync(dir, { recursive: true, force: true }); });

const BASE = 'http://localhost/api/experiments';
type Answer = { status: number; body: { success: boolean; error?: string; data: unknown; experiment?: ExperimentAnswer | { id: string; number: string | null } | null } };
const json = async (response: Response): Promise<Answer> => ({ status: response.status, body: await response.json() });
const send = (method: string, url: string, body: unknown) => new Request(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const page = async () => (await json(await records.GET(new Request(BASE)))).body.data as ExperimentsView;
const change = async (body: unknown) => json(await records.POST(send('POST', BASE, body)));
const exp = (...parts: string[]) => path.join(data, 'experiments', ...parts);
const tasks = (name: string) => path.join(data, 'tasks', name);
const readJson = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8'));
const plan = readJson(path.join(import.meta.dirname, 'fixtures', 'experiment-launch', 'plan75.json')) as LaunchPlan;
const store = readJson(path.join(import.meta.dirname, 'fixtures', 'experiment-numbers', 'production.json')) as ExperimentStore;
const question = (id: string) => store.experiments.find((e) => e.id === id)!.question;

const WRITEUP = { question: 'Is generalization inherited?', measure: '', outcome: 'Not run yet: the plan.', setup: '', parts: [], trust: [], meaning: '', lesson: '', next: [], log: '', run: { state: '', line: '', watch: [], command: '', stages: [], housekeeping: [], files: [] }, post: null, updated: '2026-11-28T00:00:00.000Z' };
const SPEC = { results: 'artifacts/experiments/x', wandb: { entity: 'me', project: 'so-arm101', group: 'x' }, charts: [{ key: 'loss', title: 'Loss', caption: '', metrics: ['03_training/loss'], x: '03_training/step', runs: '', lineBy: 'run', log: true, good: 'down', marks: [] }], at: '2026-11-28T00:00:00.000Z' };
const launch = (state: string) => ({ plan, state, launchId: '', position: 'end', sentAt: null, jobs: null, error: '', retry: false, audit: [] });

/** Production's files, as they were on Dec 7 2026 in shape: what is filed under the planned ones' old keys, and the workspace's stores. */
beforeEach(() => {
  data = fs.mkdtempSync(path.join(dir, 'data-'));
  process.env.BACKEND_DATA_DIR = data;
  fs.mkdirSync(exp('monitor'), { recursive: true });
  fs.mkdirSync(path.join(data, 'tasks'), { recursive: true });
  fs.writeFileSync(exp('experiments.json'), `${JSON.stringify(store, null, 2)}\n`);
  fs.writeFileSync(exp('writeups.json'), `${JSON.stringify({ version: 1, writeups: { 64: WRITEUP, 70: { ...WRITEUP, outcome: 'Seventy ran.' } } }, null, 2)}\n`);
  fs.writeFileSync(exp('launches.json'), `${JSON.stringify({ version: 1, launches: { 75: launch('ready'), 77: launch('ready') } }, null, 2)}\n`);
  fs.writeFileSync(exp('charts.json'), `${JSON.stringify({ version: 1, charts: { 64: SPEC, 70: SPEC } }, null, 2)}\n`);
  fs.writeFileSync(exp('monitor', '64.json'), JSON.stringify({ readAt: 1, runs: [], series: [] }));
  fs.writeFileSync(exp('monitor', '70.json'), JSON.stringify({ readAt: 2, runs: [], series: [] }));
  fs.writeFileSync(tasks('hook-work.json'), `${JSON.stringify({ _comment: 'work', schemaVersion: 1, records: {
    'exp-64': { taskId: 'exp-64', body: null, baseHash: null, startedAt: '2026-11-28T06:48:05.282Z', updatedAt: '2026-11-28T06:48:05.282Z' },
    'exp-70': { taskId: 'exp-70', body: null, baseHash: null, startedAt: '2026-11-28T06:48:05.282Z', updatedAt: '2026-11-28T06:48:05.282Z' },
  } }, null, 2)}\n`);
  fs.writeFileSync(tasks('brief-chats.json'), `${JSON.stringify({ _comment: 'chats', schemaVersion: 3, threads: {
    'exp-65': [{ id: 't1', taskId: 'exp-65', title: 'Plan it', sessionKey: 'agent:main:journal-chat-exp-65-1795938001211', messages: [], pendingSince: null, error: null, createdAt: '2026-11-29T07:40:01.211Z', updatedAt: '2026-11-29T07:40:01.211Z' }],
  } }, null, 2)}\n`);
  fs.writeFileSync(tasks('chat-models.json'), `${JSON.stringify({ _comment: 'models', schemaVersion: 1, models: { 'exp-65': 'opus' }, thinking: {} }, null, 2)}\n`);
});

/** Runs the cleanup on this test's data dir, as he would on the Journal's. */
function cleanup(...args: string[]): { status: number | null; out: string } {
  const ran = spawnSync(process.execPath, ['--no-warnings', '--import', './scripts/test-register.mjs', 'scripts/migrate-experiment-plan-keys.ts', '--data-dir', data, ...args], { cwd: ROOT, encoding: 'utf8', env: { ...process.env } });
  return { status: ran.status, out: `${ran.stdout}${ran.stderr}` };
}
/** Every file under the data dir with its bytes and when it was written. */
function snapshot(): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (folder: string) => { for (const name of fs.readdirSync(folder)) { const at = path.join(folder, name); if (fs.statSync(at).isDirectory()) walk(at); else out[path.relative(data, at)] = `${fs.statSync(at).mtimeMs} ${fs.readFileSync(at, 'base64')}`; } };
  walk(data);
  return out;
}

test('a dry run says what it would move and changes nothing', () => {
  const before = snapshot();
  const ran = cleanup();
  assert.equal(ran.status, 0, ran.out);
  assert.match(ran.out, /so-arm-101 {2}64 -> 9001 {2}\(planned\)/);
  assert.match(ran.out, /so-arm-101 {2}77 -> 9013 {2}\(ready\)/);
  assert.match(ran.out, /SO-ARM-101: the next experiment to start is given 71\./);
  // Qwen's seed has plan keys already: nothing of Qwen's is listed.
  assert.doesNotMatch(ran.out, /qwen|Qwen/);
  assert.deepEqual(snapshot(), before);
});

test('after the cleanup no planned experiment holds a number, and each one\'s write-up, launch plan, charts and work are still there under it', async () => {
  const ran = cleanup('--write');
  assert.equal(ran.status, 0, ran.out);
  const shown = await page();
  const unstarted = shown.experiments.filter((e) => e.status === 'planned' || e.status === 'ready');
  assert.equal(unstarted.length, 17);
  for (const e of unstarted) assert.ok(Number(e.id) >= 9001, e.id);
  // In the Planned box's order: 64 was the first planned, 81 the last.
  assert.equal(shown.experiments.find((e) => e.id === '9001')?.question, question('64'));
  assert.equal(shown.experiments.find((e) => e.id === '9017')?.question, question('81'));
  assert.deepEqual(shown.planned.slice(0, 3).map((p) => p.id), ['9001', '9002', '9003']);
  assert.equal(shown.sunrise.forms['exp-9001']!.name.startsWith(question('64').slice(0, 30)), true);
  // What builds on a moved one now names its key; what it builds on that ran keeps its number.
  assert.deepEqual(shown.experiments.find((e) => e.id === '9017')?.buildsOn, ['63', '31', '57', '9008']);
  // Its write-up, launch plan, charts and kept readings moved with it; experiment 70's stayed.
  const writeup = (await json(await writeups.GET(new Request(`${BASE}/writeup?id=9001`)))).body.data as Writeup;
  assert.equal(writeup.outcome, 'Not run yet: the plan.');
  assert.equal(((await json(await writeups.GET(new Request(`${BASE}/writeup?id=70`)))).body.data as Writeup).outcome, 'Seventy ran.');
  const monitor = (await json(await launches.GET(new Request(`${BASE}/launch?id=9011`)))).body.data as MonitorView;
  assert.equal(monitor.launch.plan.script, plan.script);
  assert.equal(((await json(await launches.GET(new Request(`${BASE}/launch?id=9013`)))).body.data as MonitorView).launch.state, 'ready');
  assert.equal(shown.sky['9013'], 1);   // 77, ready to queue, still on the sky
  assert.equal(((await json(await charts.GET(new Request(`${BASE}/charts?id=9001`)))).body.data as ChartsView).source, 'charts');
  assert.deepEqual(fs.readdirSync(exp('monitor')).sort(), ['70.json', '9001.json']);
  // The workspace: its work, its chats and its chat's model are under the new workspace id; the chat keeps its OpenClaw session.
  const work = readJson(tasks('hook-work.json')).records;
  assert.deepEqual(Object.keys(work).sort(), ['exp-70', 'exp-9001']);
  assert.equal(work['exp-9001'].taskId, 'exp-9001');
  const chats = readJson(tasks('brief-chats.json')).threads;
  assert.deepEqual(Object.keys(chats), ['exp-9002']);
  assert.deepEqual([chats['exp-9002'][0].taskId, chats['exp-9002'][0].sessionKey], ['exp-9002', 'agent:main:journal-chat-exp-65-1795938001211']);
  assert.deepEqual(readJson(tasks('chat-models.json')).models, { 'exp-9002': 'opus' });
  assert.match(ran.out, /keeps its OpenClaw session agent:main:journal-chat-exp-65-1795938001211/);
  // His brief there says it has no number yet.
  const facts = ((await json(await briefs.GET(new NextRequest('http://localhost/api/tasks/brief?id=exp-9001')))).body.data as TaskBrief).facts;
  assert.match(facts.find((f) => f.k === 'Experiment')?.v ?? '', /^Planned, no number yet/);
  // The mapping is kept, and the files as they were.
  const mapping = fs.readdirSync(exp()).find((name) => /^plan-keys-\d{4}-\d{2}-\d{2}\.json$/.test(name))!;
  const moves = readJson(exp(mapping)).moves as { project: string; old: string; new: string; question: string }[];
  assert.deepEqual(moves.filter((m) => m.project === 'so-arm-101').map((m) => [m.old, m.new]).slice(0, 2), [['64', '9001'], ['65', '9002']]);
  assert.equal(moves.find((m) => m.old === '81')?.question, question('81'));
  const backup = fs.readdirSync(exp()).find((name) => name.startsWith('backup-plan-keys-'))!;
  assert.deepEqual(readJson(exp(backup, 'experiments', 'experiments.json')), store);
  assert.ok(fs.existsSync(exp(backup, 'tasks', 'hook-work.json')));
  // On the training machine nothing was done; what is named there by an old key is said.
  assert.match(ran.out, /SO-ARM-101\/notes\/journal-writeups\/: .* for 64 -> 9001, 65 -> 9002/);
});

test('after the cleanup the next experiment sent to the queue gets 71', async () => {
  assert.equal(cleanup('--write').status, 0);
  const { launchId } = launchStore.beginSend('9013', 'send', launchStore.readLaunch('9013')!.planSha);
  launchStore.finishSend('9013', launchId, 'send', { receipt: { ok: true, experiment: '9013', launchId, queued: { first: 60, last: 62, analysis: 63 }, jobs: 3, at: '2026-12-08T14:10:00Z', already: false } });
  const read = await json(await launches.GET(new Request(`${BASE}/launch?id=71`)));
  assert.deepEqual(read.body.experiment, { id: '9013', number: '71' });
  assert.equal((await page()).sunrise.forms['exp-9013']!.name.startsWith('71 · '), true);
  // The next one to start after it is 72.
  assert.equal((await change({ op: 'update', id: '9001', patch: { status: 'running' } })).body.experiment?.number, '72');
});

test('after the cleanup a tool naming 70 still reaches experiment 70', async () => {
  assert.equal(cleanup('--write').status, 0);
  const noted = await change({ op: 'update', id: '70', patch: { notes: 'Still 70.' } });
  assert.deepEqual([noted.status, noted.body.experiment?.id, noted.body.experiment?.number], [200, '70', '70']);
  assert.equal((await page()).experiments.find((e) => e.id === '70')?.notes, 'Still 70.');
  // A number a planned one held before is no experiment now.
  assert.equal((await change({ op: 'update', id: '64', patch: { notes: 'x' } })).status, 404);
});

test('a second run of the cleanup finds nothing to do and changes nothing', () => {
  assert.equal(cleanup('--write').status, 0);
  const before = snapshot();
  const again = cleanup('--write');
  assert.equal(again.status, 0, again.out);
  assert.match(again.out, /^Nothing to do: no planned or ready experiment holds a number\./m);
  assert.deepEqual(snapshot(), before);
});

test('the cleanup will not write while an experiment is running, and says why', () => {
  const running = { ...store, experiments: store.experiments.map((e) => (e.id === '70' ? { ...e, status: 'running' as const } : e)) };
  fs.writeFileSync(exp('experiments.json'), `${JSON.stringify(running, null, 2)}\n`);
  const before = snapshot();
  const ran = cleanup('--write');
  assert.equal(ran.status, 1);
  assert.match(ran.out, /Not written: SO-ARM-101: experiment 70 is running\./);
  assert.deepEqual(snapshot(), before);
});
