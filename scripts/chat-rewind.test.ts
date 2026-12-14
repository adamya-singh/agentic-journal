// Rewinding a workspace chat: which changes since a message are this chat's and which are not, putting the chosen
// ones back (files, tabs, the Work tab's blocks, what was filled in on a page) and undoing that, the files a
// snapshot leaves out, the chat's own side through OpenClaw's gateway (faked here), and the routes' guards.
import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { chosenItems, doneWords, planWorkspace, restoredBlocks, restoredTabs, stateItems, type Point, type SnapState } from '../src/lib/chat-rewind.ts';
import type { WorkBlock } from '../src/lib/shapes/work.ts';
import { nextWorkRecord } from '../src/lib/hook-work.ts';
import { coveredFiles, lookNow, pointsSince, readSnaps, restoreItems, safeRel, takeSnapshot } from '../src/app/api/tasks/brief-chat/rewind-store.ts';
import { rewindChat, rewindGateway, rewindPlan, undoRewind } from '../src/app/api/tasks/brief-chat/rewind.ts';
import { mutateHookWorkRecords } from '../src/app/api/tasks/hook-work/store.ts';
import { changePastedTabs, readPastedTabs } from '../src/app/api/tasks/workspace-tabs/store.ts';
import { readPageStates, writePageState } from '../src/app/api/tasks/files/state/store.ts';
import { mutateChatThreads, readChatThreads } from '../src/app/api/tasks/brief-chat/store.ts';
import { readChatRunsFile, replaceChatRuns } from '../src/app/api/tasks/brief-chat/runs.ts';
import { POST } from '../src/app/api/tasks/brief-chat/route.ts';
import { newChatThread, type TaskChatThread } from '../src/lib/task-chat.ts';

const TASK = '7d1e0c55-6a0b-4f43-9b7e-1f2a3b4c5d6e';
let data: string, root: string;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const key of ['BACKEND_DATA_DIR', 'OPENCLAW_WORKSPACE_DIR']) saved[key] = process.env[key];
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-rewind-data-'));
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-rewind-root-'));
  process.env.BACKEND_DATA_DIR = data;
  process.env.OPENCLAW_WORKSPACE_DIR = root;
  fs.mkdirSync(path.join(data, 'tasks'), { recursive: true });
  fs.writeFileSync(path.join(data, 'tasks', 'have-to-do.json'), JSON.stringify({ _comment: '', tasks: [{ id: TASK, text: 'Study for the exam' }] }));
  fs.mkdirSync(path.join(root, 'exam'), { recursive: true });
});
afterEach(() => {
  for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  fs.rmSync(data, { recursive: true, force: true });
  fs.rmSync(root, { recursive: true, force: true });
});

const writeBlocks = (blocks: WorkBlock[], by: 'you' | 'openclaw' = 'openclaw') =>
  mutateHookWorkRecords((records) => { records[TASK] = nextWorkRecord(records[TASK], { taskId: TASK, blocks, baseHash: null, by }, new Date()); });
const notes: WorkBlock = { kind: 'doc', id: 'notes', label: 'Notes', body: 'my notes' };
const examPage: WorkBlock = { kind: 'file', id: 'exam-page', path: 'exam/practice.html', label: 'Practice exam' };
const put = (rel: string, text: string) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
const read = (rel: string) => (fs.existsSync(path.join(root, rel)) ? fs.readFileSync(path.join(root, rel), 'utf-8') : null);

// ---- What changed, and whose it was.

const state = (blocks: WorkBlock[], tabs: string[] = [], pages: SnapState['pages'] = {}): SnapState => ({ blocks, tabs, pages, progress: 0 });
const point = (at: string, threadId: string, kind: Point['kind'], turn: string, s: SnapState, files: Record<string, string> = {}): Point =>
  ({ at, threadId, kind, turn, items: stateItems(s, new Map(Object.entries(files))) });

test('a change made while only this chat was working is its own; one made between turns, or by another chat, is not', () => {
  const s0 = state([notes]);
  const s1 = state([notes, examPage], ['https://example.edu/a']);
  const points = [
    point('2026-12-10T10:00:00Z', 'A', 'send', 't1', s0, { 'exam/old.md': 'o1' }),
    point('2026-12-10T10:05:00Z', 'A', 'after', 't1', s1, { 'exam/old.md': 'o1', 'exam/practice.html': 'p1' }),
    // Between turns: the old file changed (him, a job, anything).
    point('2026-12-10T11:00:00Z', 'B', 'send', 't2', s1, { 'exam/old.md': 'o2', 'exam/practice.html': 'p1' }),
    // Chat B's turn: it adds a tab.
    point('2026-12-10T11:03:00Z', 'B', 'after', 't2', state([notes, examPage], ['https://example.edu/a', 'https://b.example/x']), { 'exam/old.md': 'o2', 'exam/practice.html': 'p1' }),
    point('2026-12-10T12:00:00Z', '', 'now', '', state([notes, examPage], ['https://example.edu/a', 'https://b.example/x']), { 'exam/old.md': 'o2', 'exam/practice.html': 'p1' }),
  ];
  const plan = planWorkspace({ threadId: 'A', points, then: s0, now: points[4] ? state([notes, examPage], ['https://example.edu/a', 'https://b.example/x']) : s0, thenSkipped: [], nowSkipped: [] });
  const by = Object.fromEntries(plan.items.map((i) => [i.key, i]));
  // The page's tab and its file are one entry, this chat's.
  assert.equal(by['block:exam-page'].owner, 'chat');
  assert.deepEqual(by['block:exam-page'].keys.sort(), ['block:exam-page', 'file:exam/practice.html']);
  assert.equal(by['block:exam-page'].change, 'out');
  assert.equal(by['tab:https://example.edu/a'].owner, 'chat');
  assert.equal(by['tab:https://b.example/x'].owner, 'outside');
  assert.match(by['tab:https://b.example/x'].why!, /another chat on this card/);
  assert.equal(by['file:exam/old.md'].owner, 'outside');
  assert.equal(by['file:exam/old.md'].change, 'changed');
  // Only this chat's changes go back unless he picks Put back.
  assert.deepEqual(chosenItems(plan, []).map((i) => i.key).sort(), ['block:exam-page', 'tab:https://example.edu/a']);
  assert.deepEqual(chosenItems(plan, ['file:exam/old.md']).map((i) => i.key).sort(), ['block:exam-page', 'file:exam/old.md', 'tab:https://example.edu/a']);
});

test('a page this chat made that he filled in since is his to keep, with why', () => {
  const s0 = state([notes]);
  const made = state([notes, examPage]);
  const filled = state([notes, examPage], [], { 'exam-page': { value: { q1: 'b' }, by: 'you', at: '2026-12-12T21:12:00Z' } });
  const points = [
    point('2026-12-10T10:00:00Z', 'A', 'send', 't1', s0),
    point('2026-12-10T10:05:00Z', 'A', 'after', 't1', made),
    point('2026-12-12T21:30:00Z', '', 'now', '', filled),
  ];
  const plan = planWorkspace({ threadId: 'A', points, then: s0, now: filled, thenSkipped: [], nowSkipped: [] });
  assert.equal(plan.items.length, 1);
  assert.equal(plan.items[0].owner, 'you');
  assert.match(plan.items[0].why!, /^Made by this chat, but you filled it in since/);
  assert.deepEqual(chosenItems(plan, []), []);
});

test('a file left out of the snapshots that changed is listed as not covered, never as put back', () => {
  const s = state([notes]);
  const points = [point('2026-12-10T10:00:00Z', 'A', 'send', 't1', s), point('2026-12-10T10:05:00Z', 'A', 'after', 't1', s), point('2026-12-10T11:00:00Z', '', 'now', '', s)];
  const plan = planWorkspace({ threadId: 'A', points, then: s, now: s, thenSkipped: [{ path: 'exam/video.mp4', size: 30e6, mtime: 1, why: 'big' }], nowSkipped: [{ path: 'exam/video.mp4', size: 31e6, mtime: 2, why: 'big' }, { path: 'exam/new.mp4', size: 40e6, mtime: 3, why: 'big' }] });
  assert.deepEqual(plan.notCovered, ['exam/new.mp4', 'exam/video.mp4']);
  assert.deepEqual(plan.items, []);
});

test('blocks and tabs that go back go where they were; everything else stays as it is now', () => {
  const a: WorkBlock = { kind: 'doc', id: 'a', body: 'A' };
  const b: WorkBlock = { kind: 'doc', id: 'b', body: 'B' };
  const c: WorkBlock = { kind: 'doc', id: 'c', body: 'C' };
  const b2: WorkBlock = { kind: 'doc', id: 'b', body: 'B, rewritten' };
  const x: WorkBlock = { kind: 'doc', id: 'x', body: 'made since' };
  assert.deepEqual(restoredBlocks([a, x, c], [a, b, c], ['block:b', 'block:x']), [a, b, c]);
  assert.deepEqual(restoredBlocks([a, b2, x], [a, b], ['block:b']), [a, b, x]);
  assert.deepEqual(restoredTabs(['u1', 'u3'], ['u1', 'u2'], ['tab:u3', 'tab:u2']), ['u1', 'u2']);
  assert.equal(doneWords('both', 'Dec 10, 6:22 PM', 14, [{ change: 'out' }, { change: 'out' }, { change: 'back' }]), 'Rewound to Dec 10, 6:22 PM. 14 messages left the chat; 2 things came out and 1 came back.');
  assert.equal(doneWords('chat', 'Dec 10, 6:22 PM', 1, []), 'Rewound the chat to Dec 10, 6:22 PM. 1 message left it; the workspace stayed as it was.');
});

// ---- The store: snapshots, putting back, Undo.

test('the workspace goes back to the message, only where this chat changed it, and Undo brings it all back', async () => {
  const oldFile: WorkBlock = { kind: 'file', id: 'old', path: 'exam/old.md', label: 'Old notes' };
  put('exam/old.md', 'old notes');
  writeBlocks([notes, oldFile], 'you');
  const send = await takeSnapshot(TASK, { threadId: 'A', kind: 'send', turn: 't1' });
  assert.ok(send?.tree);
  // OpenClaw's turn: a page and its file, a web tab, and a change to the old file.
  put('exam/practice.html', '<p>exam</p>');
  put('exam/old.md', 'old notes, rewritten by OpenClaw');
  writeBlocks([notes, oldFile, examPage]);
  changePastedTabs(TASK, 'add', 'https://example.edu/syllabus');
  await takeSnapshot(TASK, { threadId: 'A', kind: 'after', turn: 't1' });
  // Since: he writes in his notes file, outside any turn.
  put('exam/mine.md', 'mine');

  const now = (await lookNow(TASK))!;
  const plan = planWorkspace({ threadId: 'A', points: await pointsSince(TASK, send!, now), then: send!.state, now: now.state, thenSkipped: send!.skipped, nowSkipped: now.skipped });
  const owners = Object.fromEntries(plan.items.map((i) => [i.key, i.owner]));
  assert.deepEqual(owners, { 'block:exam-page': 'chat', 'tab:https://example.edu/syllabus': 'chat', 'file:exam/old.md': 'chat' });
  // exam/mine.md is not a block's file and not in a card's folder: it is not covered by this task's snapshots at all.

  const before = await restoreItems(TASK, { threadId: 'A', rewindId: 'r1', to: send!, keys: chosenItems(plan, []).flatMap((i) => i.keys) });
  assert.equal(read('exam/practice.html'), null, 'the page OpenClaw made is gone');
  assert.equal(read('exam/old.md'), 'old notes');
  assert.equal(read('exam/mine.md'), 'mine', 'what he wrote is untouched');
  assert.deepEqual(readPastedTabs(TASK), []);
  const blocksNow = (await lookNow(TASK))!.state.blocks.map((b) => b.id);
  assert.deepEqual(blocksNow, ['notes', 'old']);

  // Undo: back to the snapshot taken just before.
  await restoreItems(TASK, { threadId: 'A', rewindId: 'r1u', to: before, keys: chosenItems(plan, []).flatMap((i) => i.keys) });
  assert.equal(read('exam/practice.html'), '<p>exam</p>');
  assert.equal(read('exam/old.md'), 'old notes, rewritten by OpenClaw');
  assert.deepEqual(readPastedTabs(TASK), ['https://example.edu/syllabus']);
  assert.deepEqual((await lookNow(TASK))!.state.blocks.map((b) => b.id), ['notes', 'old', 'exam-page']);
  assert.deepEqual(readSnaps(TASK).map((s) => s.kind), ['send', 'after', 'restore', 'restored', 'restore', 'restored']);
});

test('what he filled in on a page goes back only when he says so', async () => {
  writeBlocks([examPage]);
  put('exam/practice.html', '<p>exam</p>');
  writePageState(TASK, 'exam-page', { q1: 'a' }, 'you');
  const send = await takeSnapshot(TASK, { threadId: 'A', kind: 'send', turn: 't1' });
  await takeSnapshot(TASK, { threadId: 'A', kind: 'after', turn: 't1' });
  writePageState(TASK, 'exam-page', { q1: 'c', q2: 'd' }, 'you');
  const now = (await lookNow(TASK))!;
  const plan = planWorkspace({ threadId: 'A', points: await pointsSince(TASK, send!, now), then: send!.state, now: now.state, thenSkipped: [], nowSkipped: [] });
  assert.equal(plan.items.length, 1);
  assert.equal(plan.items[0].owner, 'you');
  assert.deepEqual(chosenItems(plan, []), []);
  await restoreItems(TASK, { threadId: 'A', rewindId: 'r1', to: send!, keys: chosenItems(plan, ['page:exam-page']).flatMap((i) => i.keys) });
  assert.deepEqual(readPageStates(TASK)['exam-page'].value, { q1: 'a' });
});

test('a learning card keeps its whole folder, but not a file over 25 MB, a link, or a .git folder', async () => {
  const card = 'learn/deep-exam';
  put(`${card}/sources/notes.md`, 'n');
  fs.mkdirSync(path.join(root, card, '.git'));
  fs.writeFileSync(path.join(root, card, '.git', 'HEAD'), 'ref');
  const big = path.join(root, card, 'sources', 'video.mp4');
  fs.writeFileSync(big, '');
  fs.truncateSync(big, 26 * 1024 * 1024);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-rewind-outside-'));
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'secret');
  fs.symlinkSync(outside, path.join(root, card, 'linked'));
  fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(root, card, 'secret.txt'));
  try {
    const { files, skipped } = coveredFiles('learn-deep-exam', []);
    assert.deepEqual(files, [`${card}/sources/notes.md`]);
    assert.deepEqual(skipped.map((s) => [s.path, s.why]), [[`${card}/sources/video.mp4`, 'big']]);
  } finally {
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('paths are only ever inside the workspace folder, with no link on the way', () => {
  assert.equal(safeRel('exam/a.md'), 'exam/a.md');
  assert.equal(safeRel(path.join(root, 'exam', 'a.md')), 'exam/a.md');
  assert.equal(safeRel('../escape.md'), null);
  assert.equal(safeRel('/etc/passwd'), null);
  assert.equal(safeRel('exam/.git/config'), null);
  assert.equal(safeRel('exam/\0x'), null);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-rewind-outside-'));
  try {
    fs.symlinkSync(outside, path.join(root, 'exam', 'away'));
    assert.equal(safeRel('exam/away/file.md'), null, 'a folder that is a link is refused');
    fs.writeFileSync(path.join(outside, 'f'), 'x');
    fs.symlinkSync(path.join(outside, 'f'), path.join(root, 'exam', 'f-link'));
    assert.equal(safeRel('exam/f-link'), null, 'a file that is a link is refused');
  } finally {
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('a file block that names a path outside the folder is never kept nor written', async () => {
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-rewind-outside-'));
  try {
    fs.writeFileSync(path.join(outside, 'x.md'), 'x');
    writeBlocks([{ kind: 'file', id: 'away', path: path.join(outside, 'x.md') }, { kind: 'file', id: 'up', path: '../x.md' }]);
    const { files } = coveredFiles(TASK, (await lookNow(TASK))!.state.blocks);
    assert.deepEqual(files, []);
  } finally {
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

// ---- The chat's side, with OpenClaw's gateway faked.

function seedThread(extra: Partial<TaskChatThread> = {}): TaskChatThread {
  const t = newChatThread(TASK, new Date('2026-12-10T22:00:00Z'));
  Object.assign(t, {
    title: 'Exam prep',
    messages: [
      { role: 'you', text: 'start with the practice exam', at: '2026-12-10T23:01:44.000Z' },
      { role: 'openclaw', text: 'Here it is.', at: '2026-12-10T23:06:58.000Z' },
      { role: 'you', text: 'make them one tab', at: '2026-12-10T23:22:22.000Z' },
      { role: 'openclaw', text: 'Done.', at: '2026-12-10T23:24:45.000Z' },
    ],
    ...extra,
  });
  mutateChatThreads((all) => { all[TASK] = [t]; });
  replaceChatRuns(t.sessionKey, [
    { askedMs: Date.parse('2026-12-10T23:01:44.000Z'), asked: 'start with the practice exam', steps: [], said: 'Here it is.', endMs: null, live: false },
    { askedMs: Date.parse('2026-12-10T23:22:22.000Z'), asked: 'make them one tab', steps: [], said: 'Done.', endMs: null, live: false },
  ]);
  return t;
}

function fakeGateway() {
  const calls: { method: string; params: Record<string, unknown> }[] = [];
  const history = {
    messages: [
      { role: 'user', content: 'Adamya is asking about one of the tasks in the Agentic Journal…\nAdamya’s message:\nstart with the practice exam', timestamp: Date.parse('2026-12-10T23:01:44.100Z'), __openclaw: { id: 'u1' } },
      { role: 'assistant', content: [{ type: 'text', text: 'Here it is.' }], timestamp: Date.parse('2026-12-10T23:06:58.000Z'), __openclaw: { id: 'a1' } },
      { role: 'user', content: '[Workspace of this task: nothing in it changed since your last turn.]\n[Budget]\n\nAdamya’s message:\nmake them one tab', timestamp: Date.parse('2026-12-10T23:22:22.100Z'), __openclaw: { id: 'u2' } },
      { role: 'assistant', content: [{ type: 'text', text: 'Done.' }], timestamp: Date.parse('2026-12-10T23:24:45.000Z'), __openclaw: { id: 'a2' } },
    ],
  };
  const original = rewindGateway.call;
  rewindGateway.call = async (method, params) => {
    calls.push({ method, params });
    if (method === 'chat.history') return history;
    if (method === 'sessions.branches.list') return { branches: [{ leafEntryId: 'a2', active: true }] };
    if (method === 'sessions.rewind') return { editorText: history.messages[2].content };
    if (method === 'sessions.branches.switch') return {};
    throw new Error(`unexpected ${method}`);
  };
  return { calls, restore: () => { rewindGateway.call = original; } };
}

test('rewinding the chat cuts OpenClaw’s session at his message and the Journal’s copy with it; Undo switches back', async () => {
  const t = seedThread();
  const gateway = fakeGateway();
  try {
    const done = await rewindChat(TASK, { threadId: t.id, index: 2, choice: 'chat', putBack: [] });
    assert.equal(done.text, 'make them one tab', 'his words only, not the turn the Journal wrapped them in');
    assert.deepEqual(gateway.calls.find((c) => c.method === 'sessions.rewind')?.params, { sessionKey: t.sessionKey, entryId: 'u2' });
    const after = readChatThreads(TASK)[0];
    assert.deepEqual(after.messages.map((m) => m.text), ['start with the practice exam', 'Here it is.']);
    assert.equal(after.rewound?.id, done.id);
    assert.match(after.rewound!.words, /^Rewound the chat to Dec 10, .* 2 messages left it/);
    assert.equal(after.workSeen, 'rewound', 'the next turn is told the workspace again');
    assert.deepEqual(readChatRunsFile(t.sessionKey).map((r) => r.asked), ['start with the practice exam']);

    await undoRewind(TASK, { threadId: t.id, id: done.id });
    assert.deepEqual(gateway.calls.find((c) => c.method === 'sessions.branches.switch')?.params, { sessionKey: t.sessionKey, leafEntryId: 'a2' });
    const back = readChatThreads(TASK)[0];
    assert.deepEqual(back.messages.map((m) => m.text), t.messages.map((m) => m.text));
    assert.equal(back.rewound, undefined);
    assert.equal(readChatRunsFile(t.sessionKey).length, 2);
    await assert.rejects(undoRewind(TASK, { threadId: t.id, id: done.id }), /can no longer be undone/);
  } finally {
    gateway.restore();
  }
});

test('a chat that is working is not rewound, and OpenClaw is not asked', async () => {
  const t = seedThread({ pendingSince: new Date().toISOString() });
  const gateway = fakeGateway();
  try {
    await assert.rejects(rewindChat(TASK, { threadId: t.id, index: 2, choice: 'chat', putBack: [] }), /unavailable while OpenClaw is working/);
    assert.equal(gateway.calls.length, 0);
  } finally {
    gateway.restore();
  }
});

test('a message sent before snapshots were kept offers the chat only, and says why', async () => {
  const t = seedThread();
  const plan = await rewindPlan(TASK, t.id, 2);
  assert.equal(plan.workspace.available, false);
  assert.match(plan.workspace.available ? '' : plan.workspace.reason, /not saved when you sent this message|kept for 30 days/);
  assert.equal(plan.messages, 2);
  assert.equal(plan.outward, 'Nothing OpenClaw did since reached outside the Journal.');
  await assert.rejects(rewindChat(TASK, { threadId: t.id, index: 2, choice: 'both', putBack: [] }), /only the chat can go back/);
  await assert.rejects(rewindPlan(TASK, t.id, 1), /not one of your messages/);
});

// ---- The routes: managing chats, and who may ask.

const ask = (body: object, headers: Record<string, string> = { 'sec-fetch-site': 'same-origin' }) =>
  POST(new NextRequest('http://127.0.0.1:3000/api/tasks/brief-chat', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }));

test('another site cannot rewind, rename, pin or delete a chat', async () => {
  const t = seedThread();
  for (const body of [
    { action: 'rename', taskId: TASK, threadId: t.id, title: 'x' },
    { action: 'pin', taskId: TASK, threadId: t.id, pinned: true },
    { action: 'delete', taskId: TASK, threadId: t.id },
    { action: 'rewind', taskId: TASK, threadId: t.id, index: 2, choice: 'chat' },
    { action: 'rewind-plan', taskId: TASK, threadId: t.id, index: 2 },
  ]) {
    const res = await ask(body, { 'sec-fetch-site': 'cross-site' });
    assert.equal(res.status, 403, body.action);
  }
  assert.equal(readChatThreads(TASK)[0].title, 'Exam prep');
});

test('a chat he renames keeps its name, even when it starts over', async () => {
  const t = seedThread();
  const res = await ask({ action: 'rename', taskId: TASK, threadId: t.id, title: '  Final exam   drill ' });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).data.title, 'Final exam drill');
  const stored = readChatThreads(TASK)[0];
  assert.equal(stored.title, 'Final exam drill');
  assert.equal(stored.titleSet, true);
  assert.equal((await ask({ action: 'rename', taskId: TASK, threadId: t.id, title: '   ' })).status, 400);
});

test('pinned chats keep the order he pinned them in; unpinning takes one off', async () => {
  mutateChatThreads((all) => {
    all[TASK] = ['a', 'b', 'c'].map((id, i) => ({ ...newChatThread(TASK, new Date(Date.UTC(2026, 11, 10, 10 + i))), id, messages: [{ role: 'you' as const, text: id, at: new Date(Date.UTC(2026, 11, 10, 10 + i)).toISOString() }] }));
  });
  await ask({ action: 'pin', taskId: TASK, threadId: 'c', pinned: true });
  await new Promise((r) => setTimeout(r, 5));
  await ask({ action: 'pin', taskId: TASK, threadId: 'a', pinned: true });
  const { pickerGroups } = await import('../src/lib/chat-picker.ts');
  const rows = readChatThreads(TASK).map((t) => ({ id: t.id, at: t.updatedAt, pinnedAt: t.pinnedAt }));
  const groups = pickerGroups(rows, new Date(Date.UTC(2026, 11, 10, 20)));
  assert.equal(groups[0].label, 'Pinned');
  assert.deepEqual(groups[0].rows.map((r) => r.id), ['c', 'a']);
  assert.deepEqual(groups[1].rows.map((r) => r.id), ['b']);
  await ask({ action: 'pin', taskId: TASK, threadId: 'c', pinned: false });
  assert.equal(readChatThreads(TASK).find((t) => t.id === 'c')!.pinnedAt, undefined);
});

test('a deleted chat leaves the list at once, comes back with Undo, and its records go once Undo has passed', async () => {
  const t = seedThread();
  const res = await ask({ action: 'delete', taskId: TASK, threadId: t.id });
  assert.equal(res.status, 200);
  const { GET } = await import('../src/app/api/tasks/brief-chat/route.ts');
  const list = async () => (await (await GET(new NextRequest(`http://127.0.0.1:3000/api/tasks/brief-chat?id=${TASK}&list=1`))).json()).data.threads.map((x: { id: string }) => x.id);
  assert.deepEqual(await list(), []);
  assert.equal((await ask({ action: 'undelete', taskId: TASK, threadId: t.id })).status, 200);
  assert.deepEqual(await list(), [t.id]);
  // Deleted again, and the Undo has passed: the record and the turns' steps are removed; OpenClaw's session is not asked.
  await ask({ action: 'delete', taskId: TASK, threadId: t.id });
  mutateChatThreads((all) => { all[TASK][0].deletedAt = new Date(Date.now() - 60_000).toISOString(); });
  assert.deepEqual(await list(), []);
  assert.deepEqual(readChatThreads(TASK), []);
  assert.deepEqual(readChatRunsFile(t.sessionKey), []);
  assert.equal((await ask({ action: 'undelete', taskId: TASK, threadId: t.id })).status, 404);
});

test('a chat that is working cannot be deleted', async () => {
  const t = seedThread({ pendingSince: new Date().toISOString() });
  const res = await ask({ action: 'delete', taskId: TASK, threadId: t.id });
  assert.equal(res.status, 409);
  assert.match((await res.json()).error, /working/);
  assert.equal(readChatThreads(TASK)[0].deletedAt, undefined);
});
