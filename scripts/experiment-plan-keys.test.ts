// The numbers cleanup (scripts/migrate-experiment-plan-keys.ts): experiments planned before numbers were given at
// the start held a number as their key, and the timeline had a gap (00 to 63, then 70). After it, no unstarted one
// holds a number, the started ones run 00 to 64 with no gap (70 becomes 64), and the next experiment to start gets
// 65. Each test is one result the page, the workspace, a tool or he receives, on production-shaped data:
// SO-ARM-101's record of Dec 7 2026 (planned 64 to 81, 77 ready, 70 the last that ran) with a write-up, launch plans,
// charts, kept chart readings, GPU history and workspace entries filed under the old keys.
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
let gpu: typeof import('../src/app/api/experiments/gpu/route');
let launchStore: typeof import('../src/lib/experiments/launches');

const ROOT = path.join(import.meta.dirname, '..');
const saved = { ...process.env };
let dir: string, data: string;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'experiment-plan-keys-test-'));
  Object.assign(process.env, { GPU_QUEUE_DISABLED: '1', GPU_HISTORY_DISABLED: '1', WANDB_DISABLED: '1' });
  delete process.env.GPU_QUEUE_FIXTURE;
  delete process.env.LAUNCH_ROOT;
  records = await import('../src/app/api/experiments/route');
  writeups = await import('../src/app/api/experiments/writeup/route');
  launches = await import('../src/app/api/experiments/launch/route');
  charts = await import('../src/app/api/experiments/charts/route');
  briefs = await import('../src/app/api/tasks/brief/route');
  gpu = await import('../src/app/api/experiments/gpu/route');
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
    'exp-70': { taskId: 'exp-70', body: null, baseHash: null, startedAt: '2026-12-01T09:00:00.000Z', updatedAt: '2026-12-01T09:00:00.000Z' },
  } }, null, 2)}\n`);
  fs.writeFileSync(tasks('brief-chats.json'), `${JSON.stringify({ _comment: 'chats', schemaVersion: 3, threads: {
    'exp-65': [{ id: 't1', taskId: 'exp-65', title: 'Plan it', sessionKey: 'agent:main:journal-chat-exp-65-1795938001211', messages: [], pendingSince: null, error: null, createdAt: '2026-11-29T07:40:01.211Z', updatedAt: '2026-11-29T07:40:01.211Z' }],
  } }, null, 2)}\n`);
  fs.writeFileSync(tasks('chat-models.json'), `${JSON.stringify({ _comment: 'models', schemaVersion: 1, models: { 'exp-65': 'opus' }, thinking: {} }, null, 2)}\n`);
});

/** The experiment that was 70: the last that ran before the cleanup. */
const JOINT_ZEROS = "Are the real arm's joint-zero errors inside the 3 degrees";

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

test('a dry run says what it would move and renumber, and changes nothing', () => {
  const before = snapshot();
  const ran = cleanup();
  assert.equal(ran.status, 0, ran.out);
  assert.match(ran.out, /so-arm-101 {2}64 -> 9001 {2}\(planned\)/);
  assert.match(ran.out, /so-arm-101 {2}77 -> 9013 {2}\(ready\)/);
  assert.match(ran.out, /so-arm-101 {2}70 -> 64 {2}\(finding; key 70 -> 64\) {2}Are the real arm's joint-zero errors/);
  // Its last lines: what the next experiment to start is given, per project.
  assert.match(ran.out, /SO-ARM-101: the next experiment to start is given 65\.\nQwen Feature Playground: the next experiment to start is given 01\.\n$/);
  // Qwen's seed has plan keys already and no gap: nothing of Qwen's is moved.
  assert.doesNotMatch(ran.out, /^ {2}qwen {2}/m);
  // Text that names an experiment by an old number is listed.
  assert.match(ran.out, /so-arm-101 experiments\.json 77 details: The bubble-level check \(experiment 70\) found .*\(70 is 64 now\)/);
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
  // On the sky it is named by its planned number, P1, made from its plan key.
  assert.equal(shown.sunrise.forms['exp-9001']!.name.startsWith(`P1 · ${question('64').slice(0, 30)}`), true);
  // What builds on a moved one now names its key; what it builds on that ran keeps its number.
  assert.deepEqual(shown.experiments.find((e) => e.id === '9017')?.buildsOn, ['63', '31', '57', '9008']);
  // Its write-up, launch plan, charts and kept readings moved with it.
  const writeup = (await json(await writeups.GET(new Request(`${BASE}/writeup?id=9001`)))).body.data as Writeup;
  assert.equal(writeup.outcome, 'Not run yet: the plan.');
  const monitor = (await json(await launches.GET(new Request(`${BASE}/launch?id=9011`)))).body.data as MonitorView;
  assert.equal(monitor.launch.plan.script, plan.script);
  assert.equal(((await json(await launches.GET(new Request(`${BASE}/launch?id=9013`)))).body.data as MonitorView).launch.state, 'ready');
  assert.equal(shown.sky['9013'], 1);   // 77, ready to queue, still on the sky
  assert.equal(((await json(await charts.GET(new Request(`${BASE}/charts?id=9001`)))).body.data as ChartsView).source, 'charts');
  assert.equal(readJson(exp('monitor', '9001.json')).readAt, 1);
  // The workspace: its work, its chats and its chat's model are under the new workspace id; the chat keeps its OpenClaw session.
  const work = readJson(tasks('hook-work.json')).records;
  assert.deepEqual([work['exp-9001'].taskId, work['exp-9001'].startedAt], ['exp-9001', '2026-11-28T06:48:05.282Z']);
  const chats = readJson(tasks('brief-chats.json')).threads;
  assert.deepEqual(Object.keys(chats), ['exp-9002']);
  assert.deepEqual([chats['exp-9002'][0].taskId, chats['exp-9002'][0].sessionKey], ['exp-9002', 'agent:main:journal-chat-exp-65-1795938001211']);
  assert.deepEqual(readJson(tasks('chat-models.json')).models, { 'exp-9002': 'opus' });
  assert.match(ran.out, /keeps its OpenClaw session agent:main:journal-chat-exp-65-1795938001211/);
  // His brief there says it has no number yet.
  const facts = ((await json(await briefs.GET(new NextRequest('http://localhost/api/tasks/brief?id=exp-9001')))).body.data as TaskBrief).facts;
  assert.match(facts.find((f) => f.k === 'Experiment')?.v ?? '', /^P1, planned, no number yet/);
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

test('after the cleanup the timeline runs 00 to 64 with no gap, and the last that ran is 64 with its write-up, charts, readings and work', async () => {
  const ran = cleanup('--write');
  assert.equal(ran.status, 0, ran.out);
  const shown = await page();
  const numbers = shown.experiments.filter((e) => e.status !== 'planned' && e.status !== 'ready').map((e) => e.number ?? e.id).sort();
  assert.deepEqual(numbers, Array.from({ length: 65 }, (_, i) => String(i).padStart(2, '0')));
  const last = shown.experiments.find((e) => e.question.startsWith(JOINT_ZEROS))!;
  assert.deepEqual([last.id, last.number], ['64', undefined]);   // a key under 9001 is its number
  assert.match(shown.sunrise.forms['exp-64']!.name, /^64 · Are the real arm's joint-zero errors/);
  // Its write-up, charts, kept readings and work went with it.
  const read = await json(await writeups.GET(new Request(`${BASE}/writeup?id=64`)));
  assert.equal((read.body.data as Writeup).outcome, 'Seventy ran.');
  assert.deepEqual(read.body.experiment, { id: '64', number: '64', plan: null });
  assert.deepEqual(fs.readdirSync(exp('monitor')).sort(), ['64.json', '9001.json']);
  assert.equal(readJson(exp('monitor', '64.json')).readAt, 2);
  assert.equal(((await json(await charts.GET(new Request(`${BASE}/charts?id=64`)))).body.data as ChartsView).source, 'charts');
  const work = readJson(tasks('hook-work.json')).records;
  assert.deepEqual(Object.keys(work).sort(), ['exp-64', 'exp-9001']);
  assert.deepEqual([work['exp-64'].taskId, work['exp-64'].startedAt], ['exp-64', '2026-12-01T09:00:00.000Z']);
  // What builds on it still points at it: 60, and the planned 77 and 78 by their new keys.
  const buildOn = shown.experiments.filter((e) => e.buildsOn.includes('64')).map((e) => e.question);
  assert.deepEqual(buildOn, ['60', '77', '78'].map(question));
  assert.equal(shown.experiments.some((e) => e.buildsOn.includes('70')), false);
  // A tool naming 70 finds no experiment now; one naming 64 reaches it.
  assert.equal((await change({ op: 'update', id: '70', patch: { notes: 'x' } })).status, 404);
  const noted = await change({ op: 'update', id: '64', patch: { notes: 'Was 70.' } });
  assert.deepEqual([noted.status, noted.body.experiment?.id, noted.body.experiment?.number], [200, '64', '64']);
  // The record of what moved says so.
  const mapping = fs.readdirSync(exp()).find((name) => /^plan-keys-\d{4}-\d{2}-\d{2}\.json$/.test(name))!;
  assert.deepEqual(readJson(exp(mapping)).renumbered.map((r: { old: string; new: string; oldKey: string; newKey: string }) => [r.old, r.new, r.oldKey, r.newKey]), [['70', '64', '70', '64']]);
});

test('after the cleanup the next experiment sent to the queue gets 65', async () => {
  assert.equal(cleanup('--write').status, 0);
  const { launchId } = launchStore.beginSend('9013', 'send', launchStore.readLaunch('9013')!.planSha);
  launchStore.finishSend('9013', launchId, 'send', { receipt: { ok: true, experiment: '9013', launchId, queued: { first: 60, last: 62, analysis: 63 }, jobs: 3, at: '2026-12-08T14:10:00Z', already: false } });
  const read = await json(await launches.GET(new Request(`${BASE}/launch?id=65`)));
  assert.deepEqual(read.body.experiment, { id: '9013', number: '65', plan: null });
  assert.equal((await page()).sunrise.forms['exp-9013']!.name.startsWith('65 · '), true);
  // The next one to start after it is 66.
  assert.equal((await change({ op: 'update', id: '9001', patch: { status: 'running' } })).body.experiment?.number, '66');
});

test('after the cleanup the GPU\'s history still names the experiment that ran in a stretch', async () => {
  // Readings over the last ten minutes: experiment 70 on the GPU.
  const now = Math.floor(Date.now() / 1000);
  const lines = Array.from({ length: 10 }, (_, i) => JSON.stringify([now - 600 + i * 30, 95, 7000, 80, 300, 60, '70', 12, 8000, 70]));
  fs.mkdirSync(exp('gpu-history'), { recursive: true });
  fs.writeFileSync(exp('gpu-history', `${new Date((now - 600) * 1000).toISOString().slice(0, 10)}.jsonl`), `${lines.join('\n')}\n`);
  assert.equal(cleanup('--write').status, 0);
  const history = ((await json(await gpu.GET(new Request(`${BASE}/gpu?hours=1`)))).body.data as { history: { spans: { on: string }[] } }).history;
  assert.deepEqual(history.spans.map((s) => s.on), ['64']);
  assert.ok((await page()).experiments.find((e) => e.id === '64')!.question.startsWith(JOINT_ZEROS));
});

test('text that named an experiment by its old number says the new one after the cleanup with his rewrites, and what no rewrite covers is listed', async () => {
  const rewrites = path.join(data, '..', `rewrites-${path.basename(data)}.json`);
  fs.writeFileSync(rewrites, JSON.stringify([
    { file: 'experiments.json', key: '77', from: 'The bubble-level check (experiment 70) found', to: 'The bubble-level check (experiment 64) found', count: 1 },
  ]));
  const ran = cleanup('--write', '--rewrites', rewrites);
  assert.equal(ran.status, 0, ran.out);
  assert.match((await page()).experiments.find((e) => e.id === '9013')!.details, /^The bubble-level check \(experiment 64\) found the joint zeros/);
  // The mention it covered is no longer listed; the ones it did not are.
  assert.doesNotMatch(ran.out, /experiments\.json 77 details/);
  assert.match(ran.out, /experiments\.json 65 details: .*with experiment 64's test policy.*\(64 is planned, with no number \(key 9001\)\)/);
  const mapping = fs.readdirSync(exp()).find((name) => /^plan-keys-\d{4}-\d{2}-\d{2}\.json$/.test(name))!;
  assert.deepEqual(readJson(exp(mapping)).rewrites.map((r: { key: string; newKey: string }) => [r.key, r.newKey]), [['77', '9013']]);
});

test('a rewrite that does not apply exactly as stated refuses the cleanup and changes nothing', () => {
  const rewrites = path.join(data, '..', `rewrites-${path.basename(data)}.json`);
  fs.writeFileSync(rewrites, JSON.stringify([
    { file: 'experiments.json', key: '77', from: 'The bubble-level check (experiment 70) found', to: 'The bubble-level check (experiment 64) found', count: 2 },
  ]));
  const before = snapshot();
  const ran = cleanup('--write', '--rewrites', rewrites);
  assert.equal(ran.status, 1, ran.out);
  assert.match(ran.out, /experiments\.json 77: "The bubble-level check \(experiment 70\) found" occurs 1 time there, not 2\./);
  assert.match(ran.out, /Not written: .*did not apply as stated/);
  assert.deepEqual(snapshot(), before);
});

test('the cleanup will not renumber a started experiment that has chats, and says which', () => {
  fs.writeFileSync(tasks('brief-chats.json'), `${JSON.stringify({ _comment: 'chats', schemaVersion: 3, threads: {
    'exp-70': [{ id: 't2', taskId: 'exp-70', title: 'Where is the level?', sessionKey: 'agent:main:journal-chat-exp-70-1796000000000', messages: [], pendingSince: null, error: null, createdAt: '2026-12-01T07:40:01.211Z', updatedAt: '2026-12-01T07:40:01.211Z' }],
  } }, null, 2)}\n`);
  const before = snapshot();
  const dry = cleanup();
  assert.match(dry.out, /exp-70 -> exp-64 \(experiment 70, 64 now\): 1 chat in tasks\/brief-chats\.json \("Where is the level\?"\)/);
  const ran = cleanup('--write');
  assert.equal(ran.status, 1, ran.out);
  assert.match(ran.out, /Not written: .*experiment 70 would become 64 and has chats \(1 chat in tasks\/brief-chats\.json/);
  assert.deepEqual(snapshot(), before);
});

test('a second run of the cleanup finds nothing to do and changes nothing', () => {
  assert.equal(cleanup('--write').status, 0);
  const before = snapshot();
  const again = cleanup('--write');
  assert.equal(again.status, 0, again.out);
  assert.match(again.out, /^Nothing to do: no planned or ready experiment holds a number, and the numbers run without gaps\./m);
  assert.match(again.out, /SO-ARM-101: the next experiment to start is given 65\./);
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
