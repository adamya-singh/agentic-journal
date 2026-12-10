// A project's own chats with OpenClaw ("Ask OpenClaw about this project" on the Experiments page, ProjectChat.tsx),
// kept under "exp-project" (SO-ARM-101) and "exp-<project>-project" (types.ts's projectChatId) like the Planned box's.
// Each test is what the page or a chat receives through the routes they call: the brief route, and the chat route
// with a stand-in for the `openclaw` CLI that records what it was asked.
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import type { TaskBrief } from '../src/lib/task-brief.ts';
import { experimentOfWorkspace, plannedWorkspaceOf, projectChatId, projectChatOf } from '../src/lib/experiments/types.ts';

let briefs: typeof import('../src/app/api/tasks/brief/route');
let chat: typeof import('../src/app/api/tasks/brief-chat/route');
let records: typeof import('../src/app/api/experiments/route');
let notes: typeof import('../src/app/api/experiments/notes/route');
let queueRead: typeof import('../src/lib/experiments/queue-read');
let taskChat: typeof import('../src/lib/task-chat');

const saved = { ...process.env };
let dir: string, data: string;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'experiment-project-chat-test-'));
  // The stand-in CLI: `agent` writes its arguments to calls.jsonl and answers "Done."; anything else answers {}.
  const stub = path.join(dir, 'openclaw-stub.js');
  fs.writeFileSync(stub, `
    const fs = require('fs'), path = require('path');
    const args = process.argv.slice(2);
    if (args[0] !== 'agent') { process.stdout.write('{}'); process.exit(0); }
    fs.appendFileSync(path.join(${JSON.stringify(dir)}, 'calls.jsonl'), JSON.stringify(args) + '\\n');
    process.stdout.write(JSON.stringify({ status: 'ok', result: { payloads: [{ text: 'Done.' }] } }));
  `);
  Object.assign(process.env, { OPENCLAW_CLI_PATH: stub, GPU_QUEUE_FIXTURE: path.join(dir, 'queue.txt'), GPU_QUEUE_HOST: 'win11', GPU_HISTORY_DISABLED: '1' });
  delete process.env.LAUNCH_ROOT;
  delete process.env.GPU_QUEUE_DISABLED;
  briefs = await import('../src/app/api/tasks/brief/route');
  chat = await import('../src/app/api/tasks/brief-chat/route');
  records = await import('../src/app/api/experiments/route');
  notes = await import('../src/app/api/experiments/notes/route');
  queueRead = await import('../src/lib/experiments/queue-read');
  taskChat = await import('../src/lib/task-chat');
});
after(() => { process.env = saved; fs.rmSync(dir, { recursive: true, force: true }); });
beforeEach(() => {
  data = fs.mkdtempSync(path.join(dir, 'data-'));
  process.env.BACKEND_DATA_DIR = data;
  queueRead.forgetQueue();
  fs.rmSync(path.join(dir, 'calls.jsonl'), { force: true });
});

const PRODUCTION = path.join(import.meta.dirname, 'fixtures', 'experiment-numbers', 'production.json');
/** SO-ARM-101's record as production had it on Dec 7 2026: 65 run (00 to 70, three new results), 17 planned (keys 64 to 81). */
function production(): void {
  fs.mkdirSync(path.join(data, 'experiments'), { recursive: true });
  fs.copyFileSync(PRODUCTION, path.join(data, 'experiments', 'experiments.json'));
}
const json = async (response: Response) => ({ status: response.status, body: await response.json() as { success: boolean; error?: string; data: unknown } });
const brief = async (taskId: string) => json(await briefs.GET(new NextRequest(`http://localhost/api/tasks/brief?id=${taskId}`)));
const post = (url: string, body: unknown) => new NextRequest(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const facts = (b: TaskBrief, from: string) => { const at = b.facts.findIndex((f) => f.k === from); return at < 0 ? [] : [b.facts[at]!, ...b.facts.slice(at + 1).filter((_, i, rest) => rest.slice(0, i + 1).every((f) => f.k === ''))]; };

test('a project\'s chats have an id of their own, which is no experiment\'s and no Planned box\'s', () => {
  assert.equal(projectChatId('so-arm-101'), 'exp-project');
  assert.equal(projectChatId(undefined), 'exp-project');
  assert.equal(projectChatId('qwen'), 'exp-qwen-project');
  assert.equal(projectChatId('robot-arm-2'), 'exp-robot-arm-2-project');
  for (const project of ['so-arm-101', 'qwen', 'robot-arm-2']) assert.equal(projectChatOf(projectChatId(project)), project);
  for (const other of ['exp-planned', 'exp-qwen-planned', 'exp-gpu', 'exp-62', 'exp-qwen-00', 'exp-9001', 'a1b2c3', 'exp-', 'exp-Project', 'exp-project-']) assert.equal(projectChatOf(other), null, other);
  for (const id of ['exp-project', 'exp-qwen-project']) {
    assert.equal(experimentOfWorkspace(id), null);
    assert.equal(plannedWorkspaceOf(id), null);
  }
});

test('a project called "Project" is given another id: "exp-project" is the first project\'s own chats', async () => {
  const added = await json(await records.POST(new Request('http://localhost/api/experiments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'add-project', name: 'Project' }) })));
  assert.equal(added.status, 200);
  assert.equal((added.body as unknown as { project: string }).project, 'project-2');
});

test('SO-ARM-101\'s chat is told the whole project: directions, every experiment by number, the planned ones, the GPU and his notes', async () => {
  production();
  await notes.POST(new Request('http://localhost/api/experiments/notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ project: 'so-arm-101', text: 'Keep the arm runs to the evening: the lab is loud before six.' }) }));
  const answered = await brief('exp-project');
  assert.equal(answered.status, 200);
  const b = answered.body.data as TaskBrief;
  assert.equal(b.id, 'exp-project');
  assert.equal(b.title, 'SO-ARM-101: the whole project');
  assert.match(b.facts.find((f) => f.k === 'Project')!.v, /^SO-ARM-101 \(id "so-arm-101"; the whole record: GET \/api\/experiments\?project=so-arm-101\)$/);
  assert.match(b.facts.find((f) => f.k === 'Checkout')!.v, /^\/home\/win10ubuntu\/projects\/SO-ARM-101 on the training machine/);
  // Every direction with its counts.
  const directions = facts(b, 'Directions').map((f) => f.v);
  assert.equal(directions.length, 8);
  assert.ok(directions.includes('Main policy (id "main"): 18 run, 7 planned, on the sky'), directions.join('\n'));
  assert.ok(directions.includes('Patching the clone (id "repairs"): 4 run'));
  // The experiments that ran, by number: the new results he has not reviewed first, then the newest, then the oldest counted.
  assert.match(b.facts.find((f) => f.k === 'Experiments')!.v, /^65 have run \(numbers 00 to 70\), 0 running, 3 new results he has not reviewed/);
  const run = facts(b, 'Run').map((f) => f.v);
  assert.deepEqual(run.slice(0, 4).map((v) => v.split(' · ')[0]), ['63', '62', '61', '70']);
  assert.match(run[0]!, /^63 · Nov 28 · Robust to the real arm · Finding, a new result he has not reviewed: Which ACT settings .* → Today's ACT settings stay/);
  assert.ok(run.length >= 15, `${run.length}`);
  const listed = new Set(run.map((v) => v.split(' · ')[0]));
  const notListed = b.facts.find((f) => f.k === 'Not listed')!.v;
  assert.match(notListed, new RegExp(`^${65 - run.length} older ones \\(00 to \\d\\d\\): read one with GET /api/experiments/writeup\\?id=<number>&project=so-arm-101`));
  assert.ok(!listed.has('00') && listed.has('47'));
  // A planned one has no number in it: its key (and its P number, when it has one).
  const planned = facts(b, 'Planned ones').map((f) => f.v);
  assert.match(planned[0]!, /^key 64: Is generalization inherited .*\(What did it learn\?; key 64\)$/);
  assert.equal(planned.length, 17);
  assert.match(b.facts.find((f) => f.k === 'Planned')!.v, /^17 in the Planned box, the oldest first; none has a number yet/);
  // The GPU and where to read more.
  assert.match(b.facts.find((f) => f.k === 'GPU')!.v, /GET \/api\/experiments\/queue/);
  assert.match(b.facts.find((f) => f.k === 'Read more')!.v, /notes\?project=so-arm-101/);
  // His notes, in what the first turn carries of notes.
  assert.match(b.notesMarkdown ?? '', /All of them in full: GET \/api\/experiments\/notes\?project=so-arm-101\n\n\d{4}-\d\d-\d\d:\nKeep the arm runs to the evening/);
  assert.ok((b.notesMarkdown ?? '').length <= 1500);
  // What the chat's first turn says, whole: the notes are not cut, and the turn stays a few thousand characters.
  const told = taskChat.briefContext(b);
  assert.ok(told.includes(`Notes:\n${b.notesMarkdown!.trim()}\n`));
  assert.match(told, /Journal task id: exp-project/);
  assert.ok(told.length < 10_000, `${told.length}`);
});

test('Qwen\'s chat is told its own record, its planned ones as P1 to P3, and nothing from its ChatGPT export', async () => {
  const b = (await brief('exp-qwen-project')).body.data as TaskBrief;
  assert.equal(b.title, 'Qwen Feature Playground: the whole project');
  assert.match(b.facts.find((f) => f.k === 'Checkout')!.v, /^\/home\/win10ubuntu\/projects\/qwen-feature-playground /);
  assert.deepEqual(facts(b, 'Run').map((f) => f.v.split(' · ')[0]), ['00']);
  assert.match(b.facts.find((f) => f.k === 'Experiments')!.v, /^1 has run \(number 00\)/);
  assert.deepEqual(facts(b, 'Planned ones').map((f) => /^(P\d+): .*; key (\d+)\)$/.exec(f.v)?.slice(1).join(' ')), ['P1 9001', 'P2 9002', 'P3 9003']);
  assert.match(b.notesMarkdown ?? '', /^His own notes on the project .*notes\?project=qwen\n\n2026-12-07:\n/);
  const told = taskChat.briefContext(b);
  assert.doesNotMatch(told, /chatgpt-export|sae-runs/i);
  assert.equal((await brief('exp-nowhere-project')).status, 404);
});

test('the chat is told what is on the GPU and what of the project waits in line', async () => {
  production();
  fs.writeFileSync(process.env.GPU_QUEUE_FIXTURE!, `@@gpu
NVIDIA GeForce RTX 3090, 97, 21914, 24576, 71, 338.20
@@now 1000000
@@list
ID   State      Output               E-Level  Times(r/u/s)   Command [run=1/1]
30   running    /tmp/ts-out.a                                [gen-train-a]cd /home/win10ubuntu/projects/SO-ARM-101 && python train.py
31   queued     (file)                                       [analysis]bash /home/win10ubuntu/projects/SO-ARM-101/tools/queue_analysis.sh --experiment 64 --jobs 30-30
@@end
`);
  await queueRead.readGpuQueue();
  const gpu = ((await brief('exp-project')).body.data as TaskBrief).facts.find((f) => f.k === 'GPU')!.v;
  assert.match(gpu, /^Read \d{4}-\d\d-\d\d \d\d:\d\d UTC\. On it: the planned experiment "Is generalization inherited[^"]*" \(key 64\), train stage, 0 of 2 jobs done/);
});

test('the chat route takes the project\'s id: the first turn carries the whole project and no workspace', async () => {
  production();
  const sent = await json(await chat.POST(post('http://127.0.0.1:3000/api/tasks/brief-chat', { action: 'send', taskId: 'exp-project', text: 'What should I run next?' })));
  assert.equal(sent.status, 200);
  const thread = (sent.body.data as { id: string }).id;
  let args: string[] = [];
  for (let i = 0; i < 200 && args.length === 0; i++) {
    if (fs.existsSync(path.join(dir, 'calls.jsonl'))) args = JSON.parse(fs.readFileSync(path.join(dir, 'calls.jsonl'), 'utf8').trim().split('\n')[0]!);
    else await new Promise((r) => setTimeout(r, 25));
  }
  const message = args[args.indexOf('--message') + 1]!;
  assert.match(message, /Task: SO-ARM-101: the whole project/);
  assert.match(message, /- Run: 63 · Nov 28 · /);
  assert.match(message, /Journal task id: exp-project/);
  assert.doesNotMatch(message, /\[Workspace of this task/);
  // The chats are kept under the id, with their own model pick.
  const listed = await json(await chat.GET(new NextRequest(`http://127.0.0.1:3000/api/tasks/brief-chat?id=exp-project&list=1&thread=${thread}`)));
  assert.deepEqual((listed.body.data as { threads: { id: string }[] }).threads.map((t) => t.id), [thread]);
  const picked = await json(await chat.POST(post('http://127.0.0.1:3000/api/tasks/brief-chat', { action: 'model', taskId: 'exp-qwen-project', model: null })));
  assert.equal(picked.status, 200);
});
