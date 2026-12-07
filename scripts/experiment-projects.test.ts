// The Experiments page serves several projects, one at a time. Each test is one result the page, the workspace, the
// GPU's line or the training machine's tools receive, through the routes they call.
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import type { ExperimentsView, ProjectNote, ProjectSummary, Writeup } from '../src/lib/experiments/types.ts';
import type { GpuQueueView } from '../src/lib/experiments/queue.ts';

let records: typeof import('../src/app/api/experiments/route');
let notes: typeof import('../src/app/api/experiments/notes/route');
let writeups: typeof import('../src/app/api/experiments/writeup/route');
let launches: typeof import('../src/app/api/experiments/launch/route');
let queue: typeof import('../src/app/api/experiments/queue/route');
let briefs: typeof import('../src/app/api/tasks/brief/route');
let queueRead: typeof import('../src/lib/experiments/queue-read');
let history: typeof import('../src/lib/experiments/gpu-history');

const saved = { ...process.env };
let dir: string, data: string;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'experiment-projects-test-'));
  Object.assign(process.env, { GPU_QUEUE_FIXTURE: path.join(dir, 'queue.txt'), GPU_QUEUE_HOST: 'win11', GPU_HISTORY_DISABLED: '1' });
  delete process.env.LAUNCH_ROOT;
  delete process.env.GPU_QUEUE_DISABLED;
  records = await import('../src/app/api/experiments/route');
  notes = await import('../src/app/api/experiments/notes/route');
  writeups = await import('../src/app/api/experiments/writeup/route');
  launches = await import('../src/app/api/experiments/launch/route');
  queue = await import('../src/app/api/experiments/queue/route');
  briefs = await import('../src/app/api/tasks/brief/route');
  queueRead = await import('../src/lib/experiments/queue-read');
  history = await import('../src/lib/experiments/gpu-history');
});
after(() => { process.env = saved; fs.rmSync(dir, { recursive: true, force: true }); });
beforeEach(() => {
  data = fs.mkdtempSync(path.join(dir, 'data-'));
  process.env.BACKEND_DATA_DIR = data;
  queueRead.forgetQueue();
});

const BASE = 'http://localhost/api/experiments';
type Answer = { status: number; body: { success: boolean; error?: string; data: unknown; projects?: ProjectSummary[]; project?: string; experiment?: { id: string } } };
const json = async (response: Response): Promise<Answer> => ({ status: response.status, body: await response.json() });
const send = (method: string, url: string, body: unknown) => new Request(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const page = async (project?: string) => json(await records.GET(new Request(project === undefined ? BASE : `${BASE}?project=${project}`)));
const change = async (body: unknown) => json(await records.POST(send('POST', BASE, body)));
const view = (answer: Answer) => answer.body.data as ExperimentsView;
const noteList = async (project: string) => (await json(await notes.GET(new Request(`${BASE}/notes?project=${project}`)))).body.data as ProjectNote[];
const editNote = async (body: unknown) => json(await notes.POST(send('POST', `${BASE}/notes`, body)));
const writeupOf = async (id: string, project?: string) => (await json(await writeups.GET(new Request(`${BASE}/writeup?id=${id}${project ? `&project=${project}` : ''}`)))).body.data as Writeup | null;
const brief = async (taskId: string) => json(await briefs.GET(new NextRequest(`http://localhost/api/tasks/brief?id=${taskId}`)));
const files = () => {
  const out: string[] = [];
  const walk = (folder: string) => { for (const name of fs.existsSync(folder) ? fs.readdirSync(folder) : []) { const at = path.join(folder, name); if (fs.statSync(at).isDirectory()) walk(at); else out.push(path.relative(data, at)); } };
  walk(data);
  return out.sort();
};
const soArmFile = () => path.join(data, 'experiments', 'experiments.json');
const qwenFile = () => path.join(data, 'experiments', 'projects', 'qwen', 'experiments.json');

const HIS_NOTE = "By the way, it's not going to be like as small and tiny scope as the project is right now. Um, I don't know if this matters for the experiments page you're designing, so if it doesn't, then ignore it. But yeah, that LLM project is going to be where I work on LLMs in general, where I learn stuff. Basically, the end goal of my LLM project is personalization. Even I don't know exactly what that means so far, but like, I think that's obviously the direction of AI for the next decade or two. Is like, it won't be like, oh, do you use Claude or do you use ChatGPT? It'll be like, oh, who is your AI? Like, every person's AI will be so individualized and like personal and like perfect for them that like they won't want to use anything else. If nothing else, just add this whole message, like quote, to some notes box somewhere on the LLM experiments page. It could be at the bottom or something, like wherever.";

test('a request that names no project reads and changes SO-ARM-101 exactly as before, which is what the training PC\'s tools send', async () => {
  const first = await page();
  assert.equal(first.status, 200);
  assert.equal(view(first).id, 'so-arm-101');
  assert.equal(view(first).project, 'SO-ARM-101');
  assert.equal(view(first).experiments.length, 54);
  assert.ok(view(first).sunrise.forms['exp-51']);
  const changed = await change({ op: 'update', id: '36', patch: { notes: 'Check the step-180 chunk.' } });
  assert.equal(changed.status, 200);
  assert.equal(view(changed).id, 'so-arm-101');
  assert.equal(view(changed).experiments.find((e) => e.id === '36')?.notes, 'Check the step-180 chunk.');
  // Its record is where it always was, written as it always was (no project id in it), and nothing else moved.
  const kept = JSON.parse(fs.readFileSync(soArmFile(), 'utf8'));
  assert.equal(kept.id, undefined);
  assert.equal(kept.project, 'SO-ARM-101');
  assert.deepEqual(files(), ['experiments/experiments.json']);
  // Naming it gives the same record.
  assert.deepEqual(view(await page('so-arm-101')).experiments, view(await page()).experiments);
});

test('Qwen Feature Playground starts from its seed: experiment 00 on the sky, three planned, and his note whole', async () => {
  const qwen = await page('qwen');
  assert.equal(qwen.status, 200);
  const v = view(qwen);
  assert.equal(v.id, 'qwen');
  assert.equal(v.project, 'Qwen Feature Playground');
  assert.deepEqual(v.directions.map((d) => d.name), ['My chats through the SAE', 'An SAE of my own', 'Features by hand']);
  assert.deepEqual(v.experiments.map((e) => [e.id, e.status]), [['00', 'finding'], ['9001', 'planned'], ['9002', 'planned'], ['9003', 'planned']]);
  assert.deepEqual(v.planned.map((p) => p.id), ['9001', '9002', '9003']);   // planned: plan keys, no numbers
  assert.notEqual(v.sky['00'], undefined);
  assert.ok(v.sunrise.forms['exp-qwen-00']);
  assert.equal(v.sunrise.forms['exp-00'], undefined);
  assert.equal((await writeupOf('00', 'qwen'))?.post?.title, "00. Which of the SAE's 65,536 features do my chats fire?");
  const said = await noteList('qwen');
  assert.equal(said.length, 1);
  assert.equal(said[0]!.text, HIS_NOTE);
  assert.equal(said[0]!.at.slice(0, 10), '2026-12-07');
  // Reading wrote nothing.
  assert.deepEqual(files(), []);
});

test('an experiment added to Qwen is filed in Qwen\'s own record and leaves SO-ARM-101\'s untouched, and the other way round', async () => {
  const added = await change({ op: 'create', project: 'qwen', experiment: { question: 'Can I write a TopK SAE from scratch?', direction: 'own', status: 'planned' } });
  assert.equal(added.status, 200);
  assert.equal(added.body.experiment?.id, '9004');   // planned: a key after the seed's 9001 to 9003, and no number until it starts
  assert.equal(view(added).id, 'qwen');
  assert.equal(view(added).experiments.length, 5);
  assert.equal(fs.existsSync(soArmFile()), false);
  assert.equal(view(await page()).experiments.length, 54);
  const qwenBefore = fs.readFileSync(qwenFile(), 'utf8');

  const other = await change({ op: 'create', experiment: { question: 'Does a slower release fix the limiter frames?' } });
  assert.equal(other.body.experiment?.id, '54');
  assert.equal(view(other).id, 'so-arm-101');
  assert.equal(fs.readFileSync(qwenFile(), 'utf8'), qwenBefore);
  assert.equal(view(await page('qwen')).experiments.length, 5);
  // The switch counts each project's own.
  assert.deepEqual(other.body.projects?.map((p) => [p.id, p.count]), [['so-arm-101', 55], ['qwen', 5]]);
});

test('the first project\'s files are never moved or rewritten by reading any project', async () => {
  await change({ op: 'update', id: '36', patch: { flagged: true } });
  fs.writeFileSync(path.join(data, 'experiments', 'writeups.json'), '{"version":1,"writeups":{}}\n');
  fs.writeFileSync(path.join(data, 'experiments', 'launches.json'), '{"version":1,"launches":{}}\n');
  const before = files().map((name) => [name, fs.readFileSync(path.join(data, name), 'utf8'), fs.statSync(path.join(data, name)).mtimeMs]);
  for (const project of [undefined, 'so-arm-101', 'qwen']) {
    await page(project);
    await noteList(project ?? '');
    await writeupOf('00', project);
    await json(await launches.GET(new Request(`${BASE}/launch?id=00${project ? `&project=${project}` : ''}`)));
  }
  await brief('exp-36');
  await brief('exp-qwen-00');
  assert.deepEqual(files().map((name) => [name, fs.readFileSync(path.join(data, name), 'utf8'), fs.statSync(path.join(data, name)).mtimeMs]), before);
});

test('exp-62 opens SO-ARM-101\'s experiment 62 and exp-qwen-00 opens Qwen\'s 00 in the workspace\'s brief', async () => {
  for (let n = 54; n <= 62; n++) await change({ op: 'create', experiment: { question: `SO-ARM question ${n}` } });
  const soArm = await brief('exp-62');
  assert.equal(soArm.status, 200);
  const soArmBrief = soArm.body.data as { title: string; facts: { k: string; v: string }[] };
  assert.equal(soArmBrief.title, 'SO-ARM question 62');
  assert.match(soArmBrief.facts.find((f) => f.k === 'Project')?.v ?? '', /^SO-ARM-101 /);
  assert.equal(soArmBrief.facts.find((f) => f.k === 'Checkout')?.v, '/home/win10ubuntu/projects/SO-ARM-101 on the training machine (ssh win11)');

  const qwen = await brief('exp-qwen-00');
  assert.equal(qwen.status, 200);
  const qwenBrief = qwen.body.data as { title: string; facts: { k: string; v: string }[]; notesMarkdown: string; related: { taskId: string }[] };
  assert.equal(qwenBrief.title, "Which of the published SAE's 65,536 features do my ChatGPT conversations fire?");
  assert.match(qwenBrief.facts.find((f) => f.k === 'Project')?.v ?? '', /^Qwen Feature Playground /);
  assert.equal(qwenBrief.facts.find((f) => f.k === 'Checkout')?.v, '/home/win10ubuntu/projects/qwen-feature-playground on the training machine (ssh win11)');
  assert.match(qwenBrief.notesMarkdown, /writeup\?id=00&project=qwen/);
  // SO-ARM-101 has its own 00; Qwen's 99 and an unknown project's experiment open nothing.
  assert.equal(((await brief('exp-00')).body.data as { title: string }).title, view(await page()).experiments.find((e) => e.id === '00')?.question);
  assert.equal((await brief('exp-qwen-99')).status, 404);
  assert.equal((await brief('exp-nowhere-00')).status, 404);
  assert.equal(((await brief('exp-gpu')).body.data as { id: string }).id, 'exp-gpu');
});

test('a write-up saved for Qwen 00 does not appear under SO-ARM-101\'s 00', async () => {
  const saved = await json(await writeups.PUT(send('PUT', `${BASE}/writeup`, { project: 'qwen', id: '00', writeup: { question: 'Which features fire?', outcome: '28,968 of 65,536.' } })));
  assert.equal(saved.status, 200);
  assert.equal((await writeupOf('00', 'qwen'))?.outcome, '28,968 of 65,536.');
  assert.equal(await writeupOf('00'), null);
  assert.equal(await writeupOf('00', 'so-arm-101'), null);
  assert.equal(fs.existsSync(path.join(data, 'experiments', 'writeups.json')), false);
  assert.equal(fs.existsSync(path.join(data, 'experiments', 'projects', 'qwen', 'writeups.json')), true);
});

test('a Qwen experiment has no launch plan: the panel gets none and sending is refused in plain words', async () => {
  const got = await json(await launches.GET(new Request(`${BASE}/launch?id=9001&project=qwen`)));
  assert.deepEqual([got.status, got.body.data], [200, null]);
  const plan = await json(await launches.PUT(send('PUT', `${BASE}/launch`, { project: 'qwen', id: '9001', plan: { script: 'x.sh', jobs: 1 } })));
  assert.equal(plan.status, 409);
  assert.match(plan.body.error ?? '', /^Qwen Feature Playground's checkout on the training machine has no launch tools yet/);
  const sent = await json(await launches.POST(send('POST', `${BASE}/launch`, { project: 'qwen', id: '9001', action: 'send', planSha: 'x', position: 'end' })));
  assert.equal(sent.status, 409);
  assert.match(sent.body.error ?? '', /no launch tools/);
});

test('a GPU job run from the Qwen checkout is named as Qwen\'s on the line, and an SO-ARM-101 job as SO-ARM-101\'s', async () => {
  await change({ op: 'create', experiment: { question: 'Does zero shift hold?', status: 'planned', details: 'bash simulation_code/queue_zero_shift_20261129.sh' } });
  fs.writeFileSync(process.env.GPU_QUEUE_FIXTURE!, `@@gpu
NVIDIA GeForce RTX 3090, 97, 21914, 24576, 71, 338.20
@@now 1000000
@@list
ID   State      Output               E-Level  Times(r/u/s)   Command [run=1/1]
30   running    /tmp/ts-out.a                                [sae-train-a]cd /home/win10ubuntu/projects/qwen-feature-playground && python train_sae.py
31   queued     (file)                                       [analysis]bash /home/win10ubuntu/projects/qwen-feature-playground/tools/queue_analysis.sh --experiment 9001 --jobs 30-30
40   queued     (file)                                       [zs-eval-a]bash /home/win10ubuntu/projects/SO-ARM-101/simulation_code/queue_zero_shift_20261129.sh --stage eval a
41   queued     (file)                                       [analysis]bash /home/win10ubuntu/projects/SO-ARM-101/simulation_code/queue_zero_shift_20261129.sh --stage analysis 40-40
50   queued     (file)                                       [cap-run-a]cd /home/win10ubuntu/projects/qwen-feature-playground && python capture.py
51   queued     (file)                                       [analysis]bash /home/win10ubuntu/projects/qwen-feature-playground/tools/queue_analysis.sh --experiment 51 --jobs 50-50
@@end
`);
  const line = (await json(await queue.GET())).body.data as GpuQueueView;
  // The third names SO-ARM-101's 51 (running), but it runs in the Qwen checkout, so only Qwen's record is searched: Qwen's, no experiment.
  assert.deepEqual(line.nodes.map((n) => [n.project, n.experiment, n.running]), [['qwen', '9001', true], ['so-arm-101', '9001', false], ['qwen', null, false]]);
  // The GPU's history says what was on it the same way: a bare number is SO-ARM-101's, another project's carries its id.
  assert.equal(history.onGpu(line), 'qwen:9001');
  assert.equal(history.onGpu({ ...line, nodes: [{ ...line.nodes[1]!, running: true }] }), '9001');
});

test('adding a project shows it in the switch, empty, and a first experiment waits for a direction', async () => {
  const added = await change({ op: 'add-project', name: 'Robot Hand', root: '/home/win10ubuntu/projects/robot-hand' });
  assert.equal(added.status, 200);
  assert.equal(added.body.project, 'robot-hand');
  assert.deepEqual([view(added).id, view(added).project, view(added).experiments.length, view(added).directions.length], ['robot-hand', 'Robot Hand', 0, 0]);
  assert.deepEqual(added.body.projects?.map((p) => [p.id, p.name, p.count]), [['so-arm-101', 'SO-ARM-101', 54], ['qwen', 'Qwen Feature Playground', 4], ['robot-hand', 'Robot Hand', 0]]);
  assert.deepEqual((await page()).body.projects?.map((p) => p.id), ['so-arm-101', 'qwen', 'robot-hand']);
  // The list is kept; SO-ARM-101's files are not touched.
  assert.deepEqual(files(), ['experiments/projects.json']);

  const refused = await change({ op: 'create', project: 'robot-hand' });
  assert.equal(refused.status, 400);
  assert.match(refused.body.error ?? '', /no direction yet: add one/);
  await change({ op: 'add-direction', project: 'robot-hand', name: 'Grasping' });
  assert.equal((await change({ op: 'create', project: 'robot-hand' })).body.experiment?.id, '00');

  assert.match((await change({ op: 'add-project', name: 'robot hand' })).body.error ?? '', /already a project called "robot hand"/);
  assert.equal((await change({ op: 'add-project', name: 'GPU' })).body.project, 'gpu-2');
  const missing = await page('nowhere');
  assert.deepEqual([missing.status, missing.body.error], [404, 'There is no project "nowhere".']);
  assert.equal((await change({ op: 'create', project: 'nowhere' })).status, 404);
});

test('a note added, edited and emptied comes back as the page shows it, newest first', async () => {
  const one = await editNote({ project: 'qwen', text: '  Try a 131k-wide SAE next.  ' });
  assert.equal(one.status, 200);
  const list = one.body.data as ProjectNote[];
  assert.deepEqual(list.map((n) => n.text), ['Try a 131k-wide SAE next.', HIS_NOTE]);
  const mine = list[0]!;
  const edited = (await editNote({ project: 'qwen', id: mine.id, text: 'Try a 131,072-wide SAE next.' })).body.data as ProjectNote[];
  assert.deepEqual(edited[0], { ...mine, text: 'Try a 131,072-wide SAE next.' });
  const emptied = (await editNote({ project: 'qwen', id: mine.id, text: '' })).body.data as ProjectNote[];
  assert.deepEqual(emptied.map((n) => n.text), [HIS_NOTE]);
  assert.deepEqual(await noteList('qwen'), emptied);
  // Each project has its own; SO-ARM-101's are kept where its files always were.
  assert.deepEqual(await noteList('so-arm-101'), []);
  await editNote({ text: 'SO-ARM note' });
  assert.deepEqual((await noteList('so-arm-101')).map((n) => n.text), ['SO-ARM note']);
  assert.equal(fs.existsSync(path.join(data, 'experiments', 'notes.json')), true);
  // What can't be kept is refused.
  assert.equal((await editNote({ project: 'qwen', text: '   ' })).status, 400);
  assert.equal((await editNote({ project: 'qwen', text: 'x'.repeat(20_001) })).status, 400);
  assert.equal((await editNote({ project: 'qwen', id: 'gone', text: 'x' })).status, 404);
  assert.equal((await editNote({ project: 'nowhere', text: 'x' })).status, 404);
});
