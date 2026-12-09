// An experiment gets its number when it starts, not when it is planned (lib/experiments/types.ts's shownNumber).
// Until then it goes by its key, which everything is filed under. Each test is one result the page, the workspace, a
// chat with OpenClaw or the training machine's tools receive, through the routes they call.
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import type { ExperimentAnswer, ExperimentsView, ExperimentStore, Writeup } from '../src/lib/experiments/types.ts';
import type { GpuQueueView } from '../src/lib/experiments/queue.ts';
import type { LaunchPlan, MonitorView } from '../src/lib/experiments/launches.ts';
import type { TaskBrief } from '../src/lib/task-brief.ts';

let records: typeof import('../src/app/api/experiments/route');
let writeups: typeof import('../src/app/api/experiments/writeup/route');
let launches: typeof import('../src/app/api/experiments/launch/route');
let queue: typeof import('../src/app/api/experiments/queue/route');
let briefs: typeof import('../src/app/api/tasks/brief/route');
let queueRead: typeof import('../src/lib/experiments/queue-read');
let launchStore: typeof import('../src/lib/experiments/launches');
let launchPc: typeof import('../src/lib/experiments/launch-pc');
let taskChat: typeof import('../src/lib/task-chat');

const saved = { ...process.env };
let dir: string, data: string;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'experiment-numbers-test-'));
  Object.assign(process.env, { GPU_QUEUE_FIXTURE: path.join(dir, 'queue.txt'), GPU_QUEUE_HOST: 'win11', GPU_HISTORY_DISABLED: '1' });
  delete process.env.LAUNCH_ROOT;
  delete process.env.GPU_QUEUE_DISABLED;
  records = await import('../src/app/api/experiments/route');
  writeups = await import('../src/app/api/experiments/writeup/route');
  launches = await import('../src/app/api/experiments/launch/route');
  queue = await import('../src/app/api/experiments/queue/route');
  briefs = await import('../src/app/api/tasks/brief/route');
  queueRead = await import('../src/lib/experiments/queue-read');
  launchStore = await import('../src/lib/experiments/launches');
  launchPc = await import('../src/lib/experiments/launch-pc');
  taskChat = await import('../src/lib/task-chat');
});
after(() => { process.env = saved; fs.rmSync(dir, { recursive: true, force: true }); });
beforeEach(() => {
  data = fs.mkdtempSync(path.join(dir, 'data-'));
  process.env.BACKEND_DATA_DIR = data;
  queueRead.forgetQueue();
});

const BASE = 'http://localhost/api/experiments';
type Answer = { status: number; body: { success: boolean; error?: string; data: unknown; experiment?: ExperimentAnswer | { id: string; number: string | null } | null } };
const json = async (response: Response): Promise<Answer> => ({ status: response.status, body: await response.json() });
const send = (method: string, url: string, body: unknown) => new Request(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const page = async (project?: string) => json(await records.GET(new Request(project === undefined ? BASE : `${BASE}?project=${project}`)));
const change = async (body: unknown) => json(await records.POST(send('POST', BASE, body)));
const view = (answer: Answer) => answer.body.data as ExperimentsView;
const brief = async (taskId: string) => json(await briefs.GET(new NextRequest(`http://localhost/api/tasks/brief?id=${taskId}`)));
const record = (project = 'so-arm-101') => JSON.parse(fs.readFileSync(project === 'so-arm-101' ? path.join(data, 'experiments', 'experiments.json') : path.join(data, 'experiments', 'projects', project, 'experiments.json'), 'utf8')) as ExperimentStore;
const plan = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'experiment-launch', 'plan75.json'), 'utf8')) as LaunchPlan;

/**
 * SO-ARM-101's record as production had it on Dec 7 2026: 16 planned (64 to 81, but 70 and 77) and 77 ready to queue
 * with a rehearsed launch plan, all planned before numbers were given at the start.
 */
const PRODUCTION = path.join(import.meta.dirname, 'fixtures', 'experiment-numbers', 'production.json');
function production(): string {
  const file = path.join(data, 'experiments', 'experiments.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.copyFileSync(PRODUCTION, file);
  const launch = { plan, state: 'ready', launchId: '', position: 'end', sentAt: null, jobs: null, error: '', retry: false, audit: [] };
  fs.writeFileSync(path.join(data, 'experiments', 'launches.json'), JSON.stringify({ version: 1, launches: { 77: launch } }));
  return file;
}
const plannedNow = async (question: string, extra: Record<string, unknown> = {}) =>
  (await change({ op: 'create', experiment: { question, status: 'planned', direction: 'main', when: '2026-12-07', ...extra } })).body.experiment as ExperimentAnswer;

test('a planned experiment shows no number on its sky card, in the Planned box or in its brief: only its planned number, P1', async () => {
  const planned = await plannedNow('Does a slower release fix the limiter frames?');
  assert.deepEqual([planned.id, planned.number], ['9001', null]);
  const shown = view(await page());
  assert.deepEqual(shown.planned.at(-1), { id: '9001', hint: '' });
  const form = shown.sunrise.forms['exp-9001']!;
  assert.equal(form.name, 'P1 · Does a slower release fix the limiter frames?');
  assert.doesNotMatch(`${form.name} ${form.kind} ${form.next} ${form.say.join(' ')}`, /9001|\b54\b/);
  // A started one still leads with its number.
  assert.match(shown.sunrise.forms['exp-51']!.name, /^51 · /);
  // Ready to queue, it is on the sky, and still has no number.
  await change({ op: 'update', id: '9001', patch: { status: 'ready' } });
  assert.equal(view(await page()).sunrise.forms['exp-9001']!.name, 'P1 · Does a slower release fix the limiter frames?');
  // A chat on it is told it has no number yet, that he calls it P1, and the key its files and the training machine's tools go by.
  const facts = ((await brief('exp-9001')).body.data as TaskBrief).facts;
  assert.equal(facts.find((f) => f.k === 'Experiment')?.v, 'P1, planned, no number yet (it is given one when it starts), Dec 7');
  assert.match(facts.find((f) => f.k === 'Key')?.v ?? '', /^9001, not a number: what its write-up, launch plan, charts and chats are filed under, and what the training machine's tools are given\. He calls it P1, its planned number .*; in API calls send its key, 9001 \(the routes take "P1" too\)\.$/);
});

test('an experiment planned today gets the next number when it starts, and keeps it when put back to planned and started again', async () => {
  await plannedNow('First planned?');
  const second = await plannedNow('Second planned?');
  assert.equal(second.id, '9002');
  const started = await change({ op: 'update', id: '9002', patch: { status: 'running' } });
  assert.deepEqual([started.body.experiment?.id, started.body.experiment?.number], ['9002', '54']);   // the seed ends at 53
  assert.equal(view(started).sunrise.forms['exp-9002']!.name, '54 · Second planned?');
  assert.equal(record().experiments.find((e) => e.id === '9002')?.number, '54');
  // Back to planned: no number shown, but it keeps the one it was given.
  const back = await change({ op: 'update', id: '9002', patch: { status: 'planned' } });
  assert.equal(back.body.experiment?.number, null);
  assert.equal(view(back).sunrise.forms['exp-9002']!.name, 'P2 · Second planned?');
  // Meanwhile another starts: it gets 55, not 54.
  const other = await change({ op: 'create', experiment: { question: 'Run now?', direction: 'main' } });
  assert.deepEqual([other.body.experiment?.id, other.body.experiment?.number], ['55', '55']);
  const again = await change({ op: 'update', id: '9002', patch: { status: 'worked', answer: 'Yes.' } });
  assert.equal(again.body.experiment?.number, '54');
  // The first one planned is still waiting, with no number.
  assert.equal(record().experiments.find((e) => e.id === '9001')?.number, undefined);
  assert.equal((await change({ op: 'update', id: '9001', patch: { status: 'running' } })).body.experiment?.number, '56');
});

test('one planned before this change keeps its old number when it starts', async () => {
  production();
  const started = await change({ op: 'update', id: '64', patch: { status: 'running' } });
  assert.deepEqual([started.body.experiment?.id, started.body.experiment?.number], ['64', '64']);
  assert.match(view(started).sunrise.forms['exp-64']!.name, /^64 · Is generalization inherited/);
  assert.equal('number' in record().experiments.find((e) => e.id === '64')!, false);   // nothing is kept: its key is its number
  // Planned again, it shows none; started again, 64 again.
  assert.equal((await change({ op: 'update', id: '64', patch: { status: 'planned' } })).body.experiment?.number, null);
  assert.equal((await change({ op: 'update', id: '64', patch: { status: 'mixed' } })).body.experiment?.number, '64');
});

test('the next number never reuses a number held by an older planned experiment', async () => {
  production();
  // 81 is planned and has no number shown; the next one to start after it is 82 all the same.
  const run = await change({ op: 'create', experiment: { question: 'Run now?', direction: 'main' } });
  assert.deepEqual([run.body.experiment?.id, run.body.experiment?.number], ['82', '82']);
  const planned = await plannedNow('Planned today?');
  assert.equal(planned.id, '9001');
  assert.equal((await change({ op: 'update', id: '9001', patch: { status: 'running' } })).body.experiment?.number, '83');
  // And the old planned ones still start as themselves.
  assert.equal((await change({ op: 'update', id: '81', patch: { status: 'running' } })).body.experiment?.number, '81');
});

test('a tool that names an experiment by its number reaches it, and its files stay under the key', async () => {
  await plannedNow('Planned, then run?');
  await change({ op: 'update', id: '9001', patch: { status: 'running' } });   // number 54
  const noted = await change({ op: 'update', id: '54', patch: { notes: 'Sent by number.' } });
  assert.equal(noted.status, 200);
  assert.deepEqual([noted.body.experiment?.id, noted.body.experiment?.number], ['9001', '54']);
  assert.equal(record().experiments.find((e) => e.id === '9001')?.notes, 'Sent by number.');
  // A write-up saved by number is read back by key and by number, and kept under the key.
  const put = await json(await writeups.PUT(send('PUT', `${BASE}/writeup`, { id: '54', writeup: { question: 'Did it?', outcome: 'It did.' } })));
  assert.equal(put.status, 200);
  assert.deepEqual(put.body.experiment, { id: '9001', number: '54', plan: null });
  for (const asked of ['9001', '54']) {
    const read = await json(await writeups.GET(new Request(`${BASE}/writeup?id=${asked}`)));
    assert.equal((read.body.data as Writeup).outcome, 'It did.');
    assert.deepEqual(read.body.experiment, { id: '9001', number: '54', plan: null });
  }
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(data, 'experiments', 'writeups.json'), 'utf8')).writeups), ['9001']);
  // A new experiment that builds on it by number is kept building on its key.
  const next = await change({ op: 'create', experiment: { question: 'Builds on 54?', direction: 'main', buildsOn: ['54', '53'] } });
  assert.deepEqual(record().experiments.find((e) => e.id === next.body.experiment?.id)?.buildsOn, ['9001', '53']);
  // A number nobody holds is no experiment.
  assert.equal((await change({ op: 'update', id: '77', patch: { notes: 'x' } })).status, 404);
});

test('a launch plan saved for a planned experiment is still there after it is sent, starts and gets its number', async () => {
  await plannedNow('Does the launch keep?');
  const saved = await json(await launches.PUT(send('PUT', `${BASE}/launch`, { id: '9001', plan })));
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.experiment, { id: '9001', number: null, plan: 'P1' });
  // The training machine is told the key: its files are named by it.
  const { launchId } = launchStore.beginSend('9001', 'send', launchStore.readLaunch('9001')!.planSha);
  assert.match(launchPc.launchCommand('send', '9001', launchId), /tools\/journal_launch\.sh send 9001 [0-9a-f-]{36} end$/);
  launchStore.finishSend('9001', launchId, 'send', { receipt: { ok: true, experiment: '9001', launchId, queued: { first: 60, last: 62, analysis: 63 }, jobs: 3, at: '2026-12-07T14:10:00Z', already: false } });
  assert.equal(record().experiments.find((e) => e.id === '9001')?.status, 'running');
  for (const asked of ['54', '9001']) {
    const read = await json(await launches.GET(new Request(`${BASE}/launch?id=${asked}`)));
    const monitor = read.body.data as MonitorView;
    assert.equal(monitor.launch.state, 'queued');
    assert.equal(monitor.launch.plan.script, plan.script);
    assert.deepEqual(read.body.experiment, { id: '9001', number: '54', plan: null });
  }
});

test('a GPU job given an experiment\'s number is placed as that experiment, by its key', async () => {
  await plannedNow('On the GPU?', { details: 'Its own script.' });
  await change({ op: 'update', id: '9001', patch: { status: 'running' } });   // number 54
  fs.writeFileSync(process.env.GPU_QUEUE_FIXTURE!, `@@gpu
NVIDIA GeForce RTX 3090, 97, 21914, 24576, 71, 338.20
@@now 1000000
@@list
ID   State      Output               E-Level  Times(r/u/s)   Command [run=1/1]
30   running    /tmp/ts-out.a                                [own-train-a]cd /home/win10ubuntu/projects/SO-ARM-101 && python train.py
31   queued     (file)                                       [analysis]bash /home/win10ubuntu/projects/SO-ARM-101/tools/queue_analysis.sh --experiment 54 --jobs 30-30
@@end
`);
  const line = (await json(await queue.GET())).body.data as GpuQueueView;
  assert.deepEqual(line.nodes.map((n) => [n.project, n.experiment]), [['so-arm-101', '9001']]);
});

test('the Planned workspace\'s brief lists the project\'s planned experiments without numbers, for SO-ARM-101 and for Qwen', async () => {
  production();
  const answered = await brief('exp-planned');
  assert.equal(answered.status, 200);
  const soArm = answered.body.data as TaskBrief;
  assert.equal(soArm.id, 'exp-planned');
  assert.equal(soArm.title, 'SO-ARM-101: planned experiments');
  assert.equal(soArm.facts.find((f) => f.k === 'Planned')?.v, '16 in the box, the oldest first, each by its planned number and key, none with a number yet');
  const store = JSON.parse(fs.readFileSync(PRODUCTION, 'utf8')) as ExperimentStore;
  const box = soArm.facts.slice(soArm.facts.findIndex((f) => f.k === 'In the box'), soArm.facts.findIndex((f) => f.k === 'Ready to queue (on the sky)'));
  // In the box's order (the order they were planned), each by its question, direction and key, never a number.
  assert.deepEqual(box.map((f) => /; key (\d+)/.exec(f.v)?.[1]), ['64', '65', '66', '67', '68', '69', '71', '72', '73', '74', '75', '76', '78', '79', '80', '81']);
  for (const fact of box) {
    const key = /; key (\d+)/.exec(fact.v)![1]!, e = store.experiments.find((x) => x.id === key)!;
    assert.ok(fact.v.startsWith(e.question.slice(0, 40)), fact.v);
    assert.doesNotMatch(fact.v, new RegExp(`^${key} · `));
    assert.match(fact.v, /; (no launch plan|launch plan, rehearsal (passed|not passed))\)$/);
  }
  // What it builds on: a number for one that ran, a key for one still planned.
  assert.match(box.find((f) => f.v.includes('key 81'))!.v, /; key 81; builds on 63, 31, 57, key 72; no launch plan\)$/);
  assert.match(soArm.facts.find((f) => f.k === 'Ready to queue (on the sky)')?.v ?? '', /; key 77; builds on 70, 63, 60; launch plan, rehearsal passed\)$/);
  // What a chat there is told first: the rule, how to change one, and their details, within the notes a first turn carries.
  assert.match(soArm.notesMarkdown ?? '', /^A planned experiment has no number: it is given the next number when it starts/);
  assert.ok((soArm.notesMarkdown ?? '').length <= 1500, `${soArm.notesMarkdown?.length}`);
  assert.match(soArm.notesMarkdown ?? '', /- key 64: /);
  const firstTurn = taskChat.briefContext(soArm);
  assert.match(firstTurn, /Journal task id: exp-planned/);
  assert.ok(firstTurn.includes(`Notes:\n${soArm.notesMarkdown!.trim()}\n`));   // the notes are not cut

  const qwen = (await brief('exp-qwen-planned')).body.data as TaskBrief;
  assert.equal(qwen.title, 'Qwen Feature Playground: planned experiments');
  assert.equal(qwen.facts.find((f) => f.k === 'Planned')?.v, '3 in the box, the oldest first, each by its planned number and key, none with a number yet');
  assert.deepEqual(qwen.facts.filter((f) => f.k === 'In the box' || (f.k === '' && /; key /.test(f.v))).map((f) => /; key (\d+)/.exec(f.v)?.[1]), ['9001', '9002', '9003']);
  assert.match(qwen.facts.find((f) => f.k === 'Checkout')?.v ?? '', /^\/home\/win10ubuntu\/projects\/qwen-feature-playground /);
  assert.match(qwen.notesMarkdown ?? '', /"project": "qwen"/);
  // A project there is none of has no Planned workspace.
  assert.equal((await brief('exp-nowhere-planned')).status, 404);
});

test('production-shaped data (planned before this change, ids 64 to 81) reads without being rewritten', async () => {
  const file = production();
  const before = fs.readFileSync(file, 'utf8'), at = fs.statSync(file).mtimeMs;
  const shown = view(await page());
  assert.deepEqual(shown.planned.map((p) => p.id), ['64', '65', '66', '67', '68', '69', '71', '72', '73', '74', '75', '76', '78', '79', '80', '81']);
  for (const p of shown.planned) assert.doesNotMatch(shown.sunrise.forms[`exp-${p.id}`]!.name, /^\d+ · /);
  assert.match(shown.sunrise.forms['exp-63']!.name, /^63 · /);
  assert.equal(shown.experiments.length, 82);
  // Its brief, its write-up, the Planned brief and the GPU's line read it too, and write nothing.
  assert.equal((await brief('exp-81')).status, 200);
  assert.equal((await brief('exp-planned')).status, 200);
  assert.equal((await json(await writeups.GET(new Request(`${BASE}/writeup?id=81`)))).status, 200);
  fs.writeFileSync(process.env.GPU_QUEUE_FIXTURE!, '@@gpu\n@@now 1000000\n@@list\nID   State      Output               E-Level  Times(r/u/s)   Command [run=1/1]\n@@end\n');
  await queue.GET();
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  assert.equal(fs.statSync(file).mtimeMs, at);
  assert.deepEqual(fs.readdirSync(path.join(data, 'experiments')).sort(), ['experiments.json', 'launches.json']);
});

test('a project called "Planned" is given another id: "exp-planned" is the first project\'s Planned box', async () => {
  const added = await json(await records.POST(send('POST', BASE, { op: 'add-project', name: 'Planned' })));
  assert.equal(added.status, 200);
  assert.equal((added.body as unknown as { project: string }).project, 'planned-2');
});

test('Qwen starts with its three planned experiments unnumbered, and the first of them to start becomes 01', async () => {
  const qwen = view(await page('qwen'));
  assert.deepEqual(qwen.planned.map((p) => p.id), ['9001', '9002', '9003']);
  for (const p of qwen.planned) assert.doesNotMatch(qwen.sunrise.forms[`exp-qwen-${p.id}`]!.name, /^\d+ · /);
  const started = await change({ op: 'update', project: 'qwen', id: '9003', patch: { status: 'running' } });
  assert.deepEqual([started.body.experiment?.id, started.body.experiment?.number], ['9003', '01']);
  assert.match(view(started).sunrise.forms['exp-qwen-9003']!.name, /^01 · Can I find a feature by hand/);
});
