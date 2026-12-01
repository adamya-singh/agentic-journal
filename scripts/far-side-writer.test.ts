import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Task } from '../src/lib/types';
import type { SliceNotifyDeps } from '../src/lib/far-side/writer';

// OpenClaw writes far-side tasks (src/lib/far-side/writer.ts): add / update / skip by key, withdraw, the digest, the
// slice-request message, and the approve and slice-request routes. Temp data dir only; nothing calls OpenClaw or
// Telegram (the message gets injected deps).
const root = mkdtempSync(path.join(tmpdir(), 'agentic-journal-far-writer-'));
const backend = path.join(root, 'backend');
const tasksDir = path.join(backend, 'tasks');
process.env.BACKEND_DATA_DIR = backend;
process.env.JOB_APPLICATION_JOBS_DIR = path.join(root, 'jobs');
process.env.OPENCLAW_CLI_PATH = path.join(root, 'missing-openclaw-cli.mjs');
process.env.OPENCLAW_COMPASS_DIR = path.join(root, 'no-compass');
process.env.BRIEF_AGENT_DISABLED = '1';
process.env.TASK_WORKER_DISABLED = '1';
process.env.FAR_RANK_DISABLED = '1';
delete process.env.FAR_SLICE_NOTIFY_DISABLED;

let writer: typeof import('../src/lib/far-side/writer');
let store: typeof import('../src/lib/far-side/store');
let cards: typeof import('../src/lib/action-cards/store');
let today: typeof import('../src/app/api/tasks/today/today-store-utils');
let current: typeof import('../src/app/api/tasks/current/current-store-utils');
let removeMod: typeof import('../src/app/api/tasks/remove/remove');

const noon = new Date(2026, 10, 30, 12, 0);
const later = new Date(2026, 10, 30, 13, 0);

const input = (key: string, over: Record<string, unknown> = {}) => ({
  key,
  source: 'jobs',
  title: 'Finish the Acme application',
  listType: 'have-to-do',
  what: 'The Acme SWE application stopped at a captcha.',
  why: 'A strong NY fit, and the form is half done.',
  next: 'Solve the captcha in the live viewer',
  estimate: '5 min',
  link: 'https://acme.example.com/jobs/123/apply',
  evidence: ['Nov 29: the worker paused on a captcha'],
  ...over,
});

const list = (listType: 'have-to-do' | 'want-to-do'): Task[] => today.readGeneralTasks(listType).tasks;
const taskById = (id: string) => [...list('have-to-do'), ...list('want-to-do')].find((t) => t.id === id);
const farFile = () => path.join(tasksDir, 'far-side.json');

function letGo(taskId: string, reason: string) {
  const task = taskById(taskId)!;
  const listType = list('have-to-do').some((t) => t.id === taskId) ? 'have-to-do' : 'want-to-do';
  removeMod.removeTask(taskId, listType);
  writeFileSync(path.join(tasksDir, 'let-go.json'), JSON.stringify({
    _comment: 'x', schemaVersion: 1,
    records: [{ id: taskId, listType, letGoAt: later.toISOString(), reason, task, subtasks: [], currentRank: null }],
  }));
}

function complete(taskId: string) {
  const task = taskById(taskId)!;
  const listType = list('have-to-do').some((t) => t.id === taskId) ? 'have-to-do' : 'want-to-do';
  removeMod.removeTask(taskId, listType);
  today.upsertCompletedTaskIndexSnapshot(taskId, { id: taskId, text: task.text, completed: true, completedAt: later.toISOString(), listType }, '2026-11-30');
}

before(async () => {
  writer = await import('../src/lib/far-side/writer');
  store = await import('../src/lib/far-side/store');
  cards = await import('../src/lib/action-cards/store');
  today = await import('../src/app/api/tasks/today/today-store-utils');
  current = await import('../src/app/api/tasks/current/current-store-utils');
  removeMod = await import('../src/app/api/tasks/remove/remove');
});

after(() => rmSync(root, { recursive: true, force: true }));

beforeEach(() => {
  rmSync(root, { recursive: true, force: true });
  mkdirSync(tasksDir, { recursive: true });
});

describe('adding', () => {
  test('a new key makes a real task, marked as OpenClaw\'s, with the generated notes', () => {
    const [a, b] = writer.addOpenClawTasks([
      input('jobs:acme:swe:stuck'),
      input('x:42:1', {
        source: 'x', title: 'Read the thread on agent evals', listType: undefined, link: undefined, evidence: undefined, estimate: undefined,
        post: { author: 'Ann', handle: '@ann', text: 'Line one\nLine two', url: 'https://x.com/i/status/1' }, projects: ['Agent Evals'],
      }),
    ], noon);
    assert.equal(a.action, 'added');
    assert.equal(b.action, 'added');
    const task = list('have-to-do').find((t) => t.id === a.taskId)!;
    assert.equal(task.text, 'Finish the Acme application');
    assert.equal(task.dueDate, undefined);
    assert.equal(task.notesMarkdown, [
      'From OpenClaw · Jobs',
      '',
      '**What it is:** The Acme SWE application stopped at a captcha.',
      '',
      '**Why:** A strong NY fit, and the form is half done.',
      '',
      '**Next step:** Solve the captcha in the live viewer (5 min)',
      '',
      '**What it read:**',
      '- Nov 29: the worker paused on a captcha',
      '',
      '**Link:** https://acme.example.com/jobs/123/apply',
      '',
      writer.FAR_NOTES_MARKER,
    ].join('\n'));
    // listType defaults to want-to-do; the post is quoted with its author and URL; projects are slugs.
    const post = list('want-to-do').find((t) => t.id === b.taskId)!;
    assert.match(post.notesMarkdown!, /^From OpenClaw · Saved on X\n/);
    assert.match(post.notesMarkdown!, /\n> Line one\n> Line two\n> — Ann \(@ann\) · https:\/\/x\.com\/i\/status\/1\n/);
    assert.deepEqual(post.projects, ['agent-evals']);
    const d = store.readFarSide();
    assert.deepEqual(d.origin[a.taskId!], {
      by: 'openclaw', key: 'jobs:acme:swe:stuck', source: 'jobs', link: 'https://acme.example.com/jobs/123/apply', createdAt: noon.toISOString(),
    });
    assert.deepEqual(d.origin[b.taskId!].post, { author: 'Ann', handle: '@ann', text: 'Line one\nLine two', url: 'https://x.com/i/status/1' });
    assert.equal(d.origin[b.taskId!].approvedAt, undefined);
  });

  test('a real deadline it read becomes a due date', () => {
    const [r] = writer.addOpenClawTasks([input('inbox:acme:questionnaire', { source: 'inbox', dueDate: '2026-12-04' })], noon);
    assert.equal(taskById(r.taskId!)!.dueDate, '2026-12-04');
  });

  test('all-or-nothing: one invalid entry, or a key given twice, and nothing is written', () => {
    assert.throws(() => writer.addOpenClawTasks([input('jobs:a'), input('jobs:b', { title: '' })], noon), /Nothing written\. Invalid: jobs:b: title/);
    assert.throws(() => writer.addOpenClawTasks([input('jobs:a'), input('jobs:a')], noon), /twice/);
    assert.throws(() => writer.addOpenClawTasks([input('jobs:a', { status: 'approved' })], noon), /Unrecognized key/);
    assert.throws(() => writer.addOpenClawTasks([input('jobs:a', { dueDate: '2026-02-30' })], noon), /dueDate/);
    assert.throws(() => writer.addOpenClawTasks([input('jobs:a', { title: 'x'.repeat(141) })], noon), /title/);
    assert.throws(() => writer.addOpenClawTasks([], noon), /at least one/);
    assert.deepEqual(list('have-to-do'), []);
    assert.equal(existsSync(farFile()), false);
  });

  test('the same key again updates only the generated notes: his title and his notes below the marker stay', () => {
    const [a] = writer.addOpenClawTasks([input('jobs:acme')], noon);
    // He renames it and writes his own notes under the line.
    const data = today.readGeneralTasks('have-to-do');
    const t = data.tasks.find((x) => x.id === a.taskId)!;
    t.text = 'Acme: captcha (mine now)';
    t.notesMarkdown = `${t.notesMarkdown}\n\nCall Bo first.`;
    today.writeGeneralTasks(data, 'have-to-do');

    const [b] = writer.addOpenClawTasks([input('jobs:acme', { title: 'A new title', what: 'Still at the captcha, two days now.', link: 'https://acme.example.com/apply/2' })], later);
    assert.deepEqual([b.action, b.taskId, b.changed], ['updated', a.taskId, true]);
    const after = taskById(a.taskId!)!;
    assert.equal(after.text, 'Acme: captcha (mine now)');
    assert.match(after.notesMarkdown!, /\*\*What it is:\*\* Still at the captcha, two days now\./);
    assert.ok(after.notesMarkdown!.endsWith(`${writer.FAR_NOTES_MARKER}\n\nCall Bo first.`));
    assert.equal(after.notesMarkdown!.split(writer.FAR_NOTES_MARKER).length, 2, 'one marker');
    const origin = store.readFarSide().origin[a.taskId!];
    assert.equal(origin.link, 'https://acme.example.com/apply/2');
    assert.equal(origin.createdAt, noon.toISOString());
    assert.equal(list('have-to-do').length, 1);
    // Unchanged input: still reported, nothing changed.
    const [c] = writer.addOpenClawTasks([input('jobs:acme', { what: 'Still at the captcha, two days now.', link: 'https://acme.example.com/apply/2' })], later);
    assert.deepEqual([c.action, c.changed], ['updated', false]);
    // Notes he replaced wholesale (no marker) are kept below a fresh block.
    const d2 = today.readGeneralTasks('have-to-do');
    d2.tasks[0].notesMarkdown = 'All mine.';
    today.writeGeneralTasks(d2, 'have-to-do');
    writer.addOpenClawTasks([input('jobs:acme')], later);
    assert.ok(taskById(a.taskId!)!.notesMarkdown!.endsWith(`${writer.FAR_NOTES_MARKER}\n\nAll mine.`));
  });

  test('an approved task is still updated the same way, and stays approved', () => {
    const [a] = writer.addOpenClawTasks([input('jobs:acme')], noon);
    store.approveTask(a.taskId!, noon);
    const [b] = writer.addOpenClawTasks([input('jobs:acme', { why: 'New reason.' })], later);
    assert.equal(b.action, 'updated');
    assert.equal(store.readFarSide().origin[a.taskId!].approvedAt, noon.toISOString());
  });

  test('never brings back what he closed or OpenClaw withdrew', () => {
    const [done, gone, , removed] = writer.addOpenClawTasks([input('jobs:done'), input('jobs:gone'), input('jobs:dropped'), input('jobs:removed')], noon);
    complete(done.taskId!);
    letGo(gone.taskId!, 'Not applying there after all');
    writer.withdrawOpenClawTask('jobs:dropped', 'The application went through', noon);
    removeMod.removeTask(removed.taskId!, 'have-to-do');
    const results = writer.addOpenClawTasks([input('jobs:done'), input('jobs:gone'), input('jobs:dropped'), input('jobs:removed')], later);
    assert.deepEqual(results.map((r) => r.action), ['skipped', 'skipped', 'skipped', 'skipped']);
    assert.match(results[0].reason!, /He finished it on 2026-1[12]-\d\d/);
    assert.match(results[1].reason!, /He let it go on .*: Not applying there after all/);
    assert.match(results[2].reason!, /OpenClaw withdrew it on .*: The application went through/);
    assert.match(results[3].reason!, /He removed it/);
    assert.deepEqual(list('have-to-do'), []);
  });

  test('a key whose old action card he dismissed or agreed to is skipped; a withdrawn card does not block', () => {
    const card = (key: string) => ({
      key, source: 'jobs', evidence: [], kind: 'Follow up', short: key, title: `Card ${key}`, what: 'w', why: { tone: 'park', label: 'Life', text: 't' },
      next: 'n', estimate: '5 min', bet: 'life', betLabel: 'Life', when: 'now', weight: 0.5,
      reasons: { agree: ['yes'], dismiss: ['no'] }, outcomes: [{ kind: 'task', label: 'Make it a task' }],
    });
    const c1 = cards.upsertCard(card('jobs:dismissed'), noon);
    cards.decide({ id: c1.id, verdict: 'dismiss', reason: 'Not my area' }, noon);
    const c2 = cards.upsertCard(card('jobs:agreed'), noon);
    cards.decide({ id: c2.id, verdict: 'agree', reason: 'Yes', outcome: 'task', taskId: 't-1' }, noon);
    cards.upsertCard(card('jobs:withdrawn'), noon);
    cards.withdraw('jobs:withdrawn', 'resolved', noon);
    const r = writer.addOpenClawTasks([input('jobs:dismissed'), input('jobs:agreed'), input('jobs:withdrawn')], later);
    assert.deepEqual(r.map((x) => x.action), ['skipped', 'skipped', 'added']);
    assert.match(r[0].reason!, /dismissed its action card: Not my area/);
    assert.equal(r[1].taskId, 't-1');
  });
});

describe('validate', () => {
  test('says what add would do, with warnings, and writes nothing', () => {
    const [a] = writer.addOpenClawTasks([input('jobs:open'), input('jobs:closed')], noon);
    writer.withdrawOpenClawTask('jobs:closed', 'resolved', noon);
    const before = readFileSync(farFile(), 'utf8');
    const listBefore = JSON.stringify(list('have-to-do'));
    const r = writer.validateOpenClawTasks([
      input('jobs:open'),
      input('jobs:closed'),
      input('jobs:new', { link: 'https://rutgers.instructure.com/courses/408919', dueDate: '2026-12-04' }),
      input('jobs:new'),
      input('jobs:bad', { why: '' }),
    ]);
    assert.deepEqual(r.map((x) => [x.key, x.action]), [['jobs:open', 'update'], ['jobs:closed', 'skip'], ['jobs:new', 'add'], ['jobs:new', 'invalid'], ['jobs:bad', 'invalid']]);
    assert.equal(r[0].taskId, a.taskId);
    assert.equal(r[2].warnings?.length, 2);
    assert.match(r[2].warnings![0], /home or list page/);
    assert.match(r[2].warnings![1], /today's side/);
    assert.match(r[3].error!, /twice/);
    assert.equal(readFileSync(farFile(), 'utf8'), before);
    assert.equal(JSON.stringify(list('have-to-do')), listBefore);
  });
});

describe('withdrawing', () => {
  test('its own unapproved open task leaves the list and Current; its place goes; the key is remembered', () => {
    const [a, b] = writer.addOpenClawTasks([input('jobs:a'), input('jobs:b')], noon);
    current.addTaskToCurrent('have-to-do', a.taskId!);
    store.mutateFarSide((d) => {
      d.places[a.taskId!] = { score: 70, slice: 'career', why: 'w', fingerprint: 'f', at: noon.toISOString() };
      d.head = [a.taskId!, b.taskId!];
      d.rankFailures[a.taskId!] = 1;
    });
    assert.ok(current.readCurrentTaskIds('have-to-do').includes(a.taskId!));
    const out = writer.withdrawOpenClawTask('jobs:a', '  The application   went through ', later);
    assert.deepEqual(out, { key: 'jobs:a', taskId: a.taskId, title: 'Finish the Acme application' });
    assert.equal(taskById(a.taskId!), undefined);
    assert.ok(taskById(b.taskId!));
    assert.ok(!current.readCurrentTaskIds('have-to-do').includes(a.taskId!));
    const d = store.readFarSide();
    assert.equal(d.origin[a.taskId!], undefined);
    assert.equal(d.places[a.taskId!], undefined);
    assert.equal(d.rankFailures[a.taskId!], undefined);
    assert.deepEqual(d.head, [b.taskId]);
    assert.deepEqual(d.withdrawn['jobs:a'], { at: later.toISOString(), why: 'The application went through', title: 'Finish the Acme application' });
    assert.throws(() => writer.withdrawOpenClawTask('jobs:a', 'again', later), /already withdrawn/);
  });

  test('refused for a task he approved, closed or gave subtasks, for an unknown key, and without a why', () => {
    const [a, b, c] = writer.addOpenClawTasks([input('jobs:a'), input('jobs:b'), input('jobs:c')], noon);
    store.approveTask(a.taskId!, noon);
    assert.throws(() => writer.withdrawOpenClawTask('jobs:a', 'x', later), (e: unknown) => e instanceof store.FarSideError && e.status === 409 && /approved/.test(e.message));
    letGo(b.taskId!, 'Nah');
    assert.throws(() => writer.withdrawOpenClawTask('jobs:b', 'x', later), /already let it go/);
    const data = today.readGeneralTasks('have-to-do');
    data.tasks.push({ id: 'kid', text: 'His subtask', parentTaskId: c.taskId });
    today.writeGeneralTasks(data, 'have-to-do');
    assert.throws(() => writer.withdrawOpenClawTask('jobs:c', 'x', later), /subtasks/);
    assert.ok(taskById(c.taskId!));
    assert.throws(() => writer.withdrawOpenClawTask('jobs:none', 'x', later), (e: unknown) => e instanceof store.FarSideError && e.status === 404);
    assert.throws(() => writer.withdrawOpenClawTask('jobs:c', '   ', later), /why/);
    assert.ok(taskById(a.taskId!));
    assert.ok(store.readFarSide().origin[a.taskId!]);
  });
});

describe('the digest', () => {
  test('slices with counts, its tasks with their status and his reasons, posts with their task, the request and the limits', () => {
    const b = path.join(backend, 'bookmarks');
    mkdirSync(b, { recursive: true });
    const src = (id: string, publishedAt: string) => ({ id, accountId: '42', text: `post ${id}`, url: `https://x.com/i/status/${id}`, importedAt: publishedAt, publishedAt, author: { id: '7', name: 'A', username: 'a' }, media: [], links: [] });
    writeFileSync(path.join(b, 'sources.json'), JSON.stringify({ '42:1': src('1', '2026-11-20T00:00:00Z'), '42:2': src('2', '2026-11-22T00:00:00Z'), '42:3': src('3', '2026-11-21T00:00:00Z') }));
    writeFileSync(path.join(b, 'folders.json'), JSON.stringify({ accountId: '42', syncedAt: '2026-11-29T00:00:00Z', folders: [{ id: '100', name: 'Openclaw' }], membership: { 1: ['100'], 2: ['100'], 3: ['100'] } }));
    writeFileSync(path.join(b, 'state.json'), JSON.stringify({ version: 1, accountId: '42', usage: {}, history: [] }));

    const [open, approved, gone, , post] = writer.addOpenClawTasks([
      input('jobs:open'), input('jobs:approved'), input('jobs:gone'), input('jobs:dropped'),
      input('x:42:1', { source: 'x', listType: 'want-to-do', post: { author: 'A', handle: 'a', text: 'post 1', url: 'https://x.com/i/status/1' } }),
    ], noon);
    store.approveTask(approved.taskId!, noon);
    letGo(gone.taskId!, 'Already applied elsewhere');
    writer.withdrawOpenClawTask('jobs:dropped', 'It went through', noon);
    writer.addOpenClawTasks([input('x:42:3', { source: 'x' })], noon);
    writer.withdrawOpenClawTask('x:42:3', 'Not worth it', noon);
    store.setFluidSlice('fluidB', 'Robotics', 'The SO-ARM build.', noon);
    store.addSliceRequest({ sliceKey: 'life', name: 'Home', about: 'The new flat.', why: 'He moved.' }, noon);

    const d = writer.farDigest(later);
    assert.equal(d.now, later.toISOString());
    assert.deepEqual(d.slices.map((s) => [s.key, s.fluid, s.tasks]).find((s) => s[0] === 'fluidB'), ['fluidB', true, 0]);
    assert.equal(d.slices.reduce((n, s) => n + s.tasks, 0), 3);
    assert.deepEqual(d.counts, { farSide: 3, placed: 0, theirs: 2, perSlice: d.counts.perSlice });
    assert.equal(d.request?.sliceKey, 'life');
    const byKey = Object.fromEntries(d.tasks.map((t) => [t.key, t]));
    assert.equal(byKey['jobs:open'].status, 'unapproved');
    assert.equal(byKey['jobs:open'].taskId, open.taskId);
    assert.equal(byKey['jobs:approved'].status, 'approved');
    assert.equal(byKey['jobs:gone'].status, 'let-go');
    assert.equal((byKey['jobs:gone'] as { letGoReason?: string }).letGoReason, 'Already applied elsewhere');
    assert.equal(byKey['jobs:dropped'].status, 'withdrawn');
    assert.equal((byKey['jobs:dropped'] as { why?: string }).why, 'It went through');
    assert.equal(byKey['jobs:dropped'].title, 'Finish the Acme application');
    assert.deepEqual(d.letGoReasons.map((r) => [r.reason, r.openclawsTask]), [['Already applied elsewhere', true]]);
    assert.deepEqual(d.openclawFolder?.posts.map((p) => [p.key, p.task?.status ?? null]), [['42:2', null], ['42:3', 'withdrawn'], ['42:1', 'unapproved']]);
    assert.equal(d.openclawFolder?.posts[2].task?.taskId, post.taskId);
    assert.equal(d.xRefresh.everyDays, 3);
    assert.deepEqual(d.limits, { newNoticedPerPass: 3 });
  });
});

describe('the slice request message', () => {
  const deps = (over: Partial<SliceNotifyDeps> = {}, sent: string[][] = []): SliceNotifyDeps => ({
    available: () => true,
    target: async () => '12345',
    send: async (args) => { sent.push(args); return 'sent'; },
    origin: () => 'https://journal.example',
    ...over,
  });

  test('one plain message for an open request, never twice, never in quiet hours, off by switch', async () => {
    assert.equal((await writer.notifySliceRequest(noon, deps())).decision, 'nothing');
    const r = store.addSliceRequest({ sliceKey: 'life', name: 'Home', about: 'The *new* flat.', why: 'He moved.' }, noon);
    process.env.FAR_SLICE_NOTIFY_DISABLED = '1';
    assert.equal((await writer.notifySliceRequest(noon, deps())).decision, 'disabled');
    delete process.env.FAR_SLICE_NOTIFY_DISABLED;
    assert.equal((await writer.notifySliceRequest(new Date(2026, 10, 30, 23, 30), deps())).decision, 'quiet');
    assert.equal((await writer.notifySliceRequest(new Date(2026, 10, 30, 7, 59), deps())).decision, 'quiet');
    assert.equal((await writer.notifySliceRequest(noon, deps({ target: async () => null }))).decision, 'no-target');
    assert.equal((await writer.notifySliceRequest(noon, deps({ available: () => false }))).decision, 'no-cli');

    const sent: string[][] = [];
    const res = await writer.notifySliceRequest(noon, deps({}, sent));
    assert.equal(res.decision, 'sent');
    assert.equal(sent.length, 1);
    const args = sent[0];
    assert.equal(args[args.indexOf('--target') + 1], '12345');
    assert.equal(args[args.indexOf('--message') + 1], [
      'OpenClaw asks to turn your far-side slice "Life" into "Home".',
      'It would hold: The new flat.',
      'Why: He moved.',
      "Accept or decline it on the far side of the Journal's home page (press the sun): https://journal.example/",
    ].join('\n'));
    assert.equal(store.readFarSide().requests.find((x) => x.id === r.id)!.notifiedAt, noon.toISOString());
    assert.equal((await writer.notifySliceRequest(later, deps({}, sent))).decision, 'nothing');
    assert.equal(sent.length, 1);
  });

  test('a failed send is tried again, three tries in all; it never throws', async () => {
    store.addSliceRequest({ sliceKey: 'build', name: 'Ship', about: 'Shipping.', why: 'Launch week.' }, noon);
    const failing = deps({ send: async () => { throw new Error('Telegram refused the message: 400'); } });
    for (let i = 0; i < 3; i++) assert.equal((await writer.notifySliceRequest(noon, failing)).decision, 'failed');
    assert.equal((await writer.notifySliceRequest(noon, deps())).decision, 'nothing');
    assert.equal(store.readFarSide().requests[0].notifyTries, 3);
    assert.equal(store.readFarSide().requests[0].notifiedAt, undefined);
    const broken = deps({ target: async () => { throw new Error('boom'); } });
    store.mutateFarSide((d) => { d.requests[0].notifyTries = 0; });
    assert.equal((await writer.notifySliceRequest(noon, broken)).decision, 'failed');
  });
});

describe('the routes', () => {
  const post = async (route: { POST: (req: import('next/server').NextRequest) => Promise<Response> }, url: string, body: unknown, origin: string | null = 'http://127.0.0.1:3000') => {
    const { NextRequest } = await import('next/server');
    const res = await route.POST(new NextRequest(`http://127.0.0.1:3000${url}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', host: '127.0.0.1:3000', ...(origin ? { origin } : {}) },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }));
    return { status: res.status, json: await res.json() as { success: boolean; error?: string } };
  };

  test('approve: same-origin only; 404 for a task OpenClaw did not add; sets approvedAt', async () => {
    const route = await import('../src/app/api/tasks/far/approve/route');
    const [a] = writer.addOpenClawTasks([input('jobs:a')], noon);
    assert.equal((await post(route, '/api/tasks/far/approve', { taskId: a.taskId }, null)).status, 403);
    assert.equal((await post(route, '/api/tasks/far/approve', {})).status, 400);
    assert.equal((await post(route, '/api/tasks/far/approve', '{oops')).status, 400);
    const missing = await post(route, '/api/tasks/far/approve', { taskId: 'not-theirs' });
    assert.deepEqual([missing.status, missing.json.success], [404, false]);
    const ok = await post(route, '/api/tasks/far/approve', { taskId: a.taskId });
    assert.deepEqual([ok.status, ok.json], [200, { success: true }]);
    assert.ok(store.readFarSide().origin[a.taskId!].approvedAt);
    assert.throws(() => writer.withdrawOpenClawTask('jobs:a', 'x', later), /approved/);
  });

  test('slice-request: accept or decline once; 404 unknown, 409 answered, 400 malformed', async () => {
    const route = await import('../src/app/api/tasks/far/slice-request/route');
    const r = store.addSliceRequest({ sliceKey: 'life', name: 'Home', about: 'The new flat.', why: 'He moved.' }, noon);
    assert.equal((await post(route, '/api/tasks/far/slice-request', { id: r.id, accept: true }, null)).status, 403);
    assert.equal((await post(route, '/api/tasks/far/slice-request', { id: r.id, accept: 'yes' })).status, 400);
    assert.equal((await post(route, '/api/tasks/far/slice-request', { id: 'fr_none', accept: true })).status, 404);
    const ok = await post(route, '/api/tasks/far/slice-request', { id: r.id, accept: true });
    assert.deepEqual([ok.status, ok.json], [200, { success: true }]);
    assert.equal(store.readFarSide().slices.find((s) => s.key === 'life')!.name, 'Home');
    assert.equal((await post(route, '/api/tasks/far/slice-request', { id: r.id, accept: false })).status, 409);
    const r2 = store.addSliceRequest({ sliceKey: 'build', name: 'Ship', about: 'Shipping.', why: 'w' }, noon);
    assert.equal((await post(route, '/api/tasks/far/slice-request', { id: r2.id, accept: false })).status, 200);
    assert.equal(store.readFarSide().slices.find((s) => s.key === 'build')!.name, 'Build');
  });
});

describe('the add and remove routes, through the shared helpers', () => {
  const call = async (handler: (req: import('next/server').NextRequest) => Promise<Response>, url: string, body: unknown) => {
    const { NextRequest } = await import('next/server');
    const res = await handler(new NextRequest(`http://127.0.0.1:3000${url}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
    return { status: res.status, json: await res.json() as Record<string, unknown> };
  };

  test('add: checks, appends, puts a subtask after its parent; remove: not found, subtasks need recursive', async () => {
    const add = (await import('../src/app/api/tasks/add/route')).POST;
    const remove = (await import('../src/app/api/tasks/remove/route')).POST;
    assert.equal((await call(add, '/api/tasks/add', { task: 'x', listType: 'someday' })).status, 400);
    assert.equal((await call(add, '/api/tasks/add', { task: '   ' })).json.error, 'Task cannot be empty');
    assert.equal((await call(add, '/api/tasks/add', { task: 'x', dueTimeStart: '09:00' })).json.error, 'dueTimeStart/dueTimeEnd require dueDate');
    assert.equal((await call(add, '/api/tasks/add', { task: 'x', parentTaskId: 'nope' })).status, 400);
    const p = await call(add, '/api/tasks/add', { task: ' Parent ', projects: ['My Project'], notesMarkdown: ' n ' });
    assert.equal(p.status, 200);
    assert.deepEqual(p.json.task, { id: p.json.taskId, text: 'Parent', projects: ['my-project'], notesMarkdown: 'n' });
    const other = await call(add, '/api/tasks/add', { task: 'Other', dueDate: '2026-12-04' });
    assert.equal((other.json.task as Task).dueDate, '2026-12-04');
    const kid = await call(add, '/api/tasks/add', { task: 'Kid', parentTaskId: p.json.taskId });
    assert.equal(kid.json.taskCount, 3);
    assert.deepEqual(list('have-to-do').map((t) => t.text), ['Parent', 'Kid', 'Other']);

    assert.deepEqual((await call(remove, '/api/tasks/remove', { taskId: 'nope' })).json, { success: true, removed: false, message: 'Task not found in list' });
    const blocked = await call(remove, '/api/tasks/remove', { taskId: p.json.taskId });
    assert.deepEqual([blocked.status, blocked.json.requiresRecursiveDelete, blocked.json.descendantCount], [400, true, 1]);
    const gone = await call(remove, '/api/tasks/remove', { taskId: p.json.taskId, recursive: true });
    assert.deepEqual([gone.status, gone.json.removed, gone.json.removedTaskIds, gone.json.taskCount], [200, true, [p.json.taskId, kid.json.taskId], 1]);
    assert.equal(gone.json.message, 'Task and subtasks removed successfully');
  });
});
