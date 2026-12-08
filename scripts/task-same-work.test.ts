// Two tasks that are one piece of work become one task, by the Journal itself. The Canvas sync made one task per
// Canvas assignment ("[Data Context] Plus 1", "[Data Context] Our final discussion board for the course"), both due
// Dec 11 23:59, and both briefs begin with the same 86-minute talk: he saw two cards with the same next step. These
// check what he sees after the brief worker's pass: one task, with both Canvas lines, the other's id leading to it,
// a fold he can take back, and a pair he took apart never folded again.
import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agentic-journal-same-work-'));
const backend = path.join(root, 'backend');
const tasksDir = path.join(backend, 'tasks');
const log = path.join(root, 'calls.jsonl');
process.env.BACKEND_DATA_DIR = backend;
process.env.TASK_WORKER_DISABLED = '1';
delete process.env.BRIEF_AGENT_DISABLED;
// A stand-in for OpenClaw, there only while `stub` exists: asked to make one task of two, it answers with the JSON
// in answer.json; anything else (a brief fill) gets an answer that is not a fill.
const stub = path.join(root, 'openclaw-stub.js');
const STUB = `
  const fs = require('fs'), path = require('path');
  const args = process.argv.slice(2);
  if (args[0] !== 'agent') process.exit(1);
  const message = args[args.indexOf('--message') + 1];
  if (!message.startsWith('[Journal: make one task of two.')) { process.stdout.write(JSON.stringify({ status: 'ok', result: { payloads: [{ text: '{}' }] } })); process.exit(0); }
  fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ key: args[args.indexOf('--session-key') + 1], message }) + '\\n');
  const answer = fs.readFileSync(path.join(${JSON.stringify(root)}, 'answer.json'), 'utf8');
  process.stdout.write(JSON.stringify({ status: 'ok', result: { payloads: [{ text: answer }] } }));
`;
process.env.OPENCLAW_CLI_PATH = stub;

// The real pair, as they are in his lists and in the stored fills.
const PLUS = {
  id: 'd26bf12a-8582-4404-b5ef-cb00107150e3', text: '[Data Context] Plus 1', dueDate: '2026-12-11', dueTimeStart: '23:59',
  notesMarkdown: '- **Canvas:** [Plus 1](https://rutgers.instructure.com/courses/409081/assignments/4637141)',
};
const BOARD = {
  id: 'fecc3337-0e07-4432-87b9-509215d0f3d3', text: '[Data Context] Our final discussion board for the course', dueDate: '2026-12-11', dueTimeStart: '23:59',
  notesMarkdown: '- **Canvas:** [Our final discussion board for the course](https://rutgers.instructure.com/courses/409081/assignments/4637664)',
};
const PLUS_LINE = PLUS.notesMarkdown, BOARD_LINE = BOARD.notesMarkdown;
const TALK = 'https://youtu.be/26EburMu1QQ?si=eRTGa3HTtpVMcOLZ';
const MONDAY = 'https://rutgers.instructure.com/courses/409081/pages/what-you-need-to-do-on-monday?module_item_id=15200768';
const PLUS_LAYER = {
  summary: 'Read Canvas assignment and Dec 7 module: watch danah boyd’s 86-minute book talk and complete a 1-point online text reflection due Dec 11.',
  stakes: null, where: null,
  next: { label: 'Watch danah boyd book talk', detail: '86-minute talk', href: TALK, src: 'canvas' },
  steps: [
    { text: 'Read Prof. Natarajan’s Monday instructions page on Canvas', href: MONDAY, src: 'canvas' },
    { text: 'Watch danah boyd’s 86-min book talk ‘Data are made not found’ (Georgetown University)', href: TALK, src: 'canvas' },
    { text: 'Check unlocked assignment page after Dec 7 12:00 AM for specific reflection questions', href: 'https://rutgers.instructure.com/courses/409081/assignments/4637141', src: 'canvas' },
    { text: 'Submit online text entry response before Friday Dec 11 at 11:59 PM', href: 'https://rutgers.instructure.com/courses/409081/assignments/4637141', src: 'canvas' },
  ],
  facts: [], flags: [], related: [], sections: [],
  links: [
    { label: 'danah boyd Book Talk (YouTube)', href: TALK, kind: 'start', src: 'canvas' },
    { label: 'Canvas Module: What you need to do on Monday', href: MONDAY, kind: 'canvas', src: 'canvas' },
  ],
};
const BOARD_LAYER = {
  summary: 'Read Canvas discussion board prompt and Dec 7 module instructions; requires watching an 86-minute YouTube book talk by danah boyd.',
  stakes: null, where: null,
  next: { label: 'Open discussion board', detail: 'Post response before seeing classmates’ replies', href: 'https://rutgers.instructure.com/courses/409081/discussion_topics/5056858', src: 'canvas' },
  steps: [
    { text: 'Watch danah boyd’s 86-min talk: ‘Data are Made, Not Found’', href: TALK, src: 'canvas' },
    { text: 'Select one moment where numbers alone are incomplete and note its timestamp', src: 'canvas' },
    { text: 'Draft your response explaining why numbers fall short and the takeaway for data science', src: 'canvas' },
    { text: 'Post reply on Canvas discussion board (due Fri Dec 11, 11:59 PM)', href: 'https://rutgers.instructure.com/courses/409081/discussion_topics/5056858', src: 'canvas' },
  ],
  facts: [], flags: [], related: [], sections: [],
  links: [{ label: 'What you need to do on Monday (Canvas Page)', href: MONDAY, kind: 'canvas', src: 'canvas' }],
};
type Layer = Omit<typeof PLUS_LAYER, 'next' | 'steps' | 'links'> & { next: typeof PLUS_LAYER.next | null; steps: { text: string; href?: string; src: string }[]; links: unknown[] };

let worker: typeof import('../src/app/api/tasks/brief-agent/worker');
let mergeRoute: typeof import('../src/app/api/tasks/merge/route');
let workspace: typeof import('../src/app/api/tasks/workspace/route');
let briefRoute: typeof import('../src/app/api/tasks/brief/route');
let chats: typeof import('../src/app/api/tasks/brief-chat/store');
before(async () => {
  worker = await import('../src/app/api/tasks/brief-agent/worker');
  mergeRoute = await import('../src/app/api/tasks/merge/route');
  workspace = await import('../src/app/api/tasks/workspace/route');
  briefRoute = await import('../src/app/api/tasks/brief/route');
  chats = await import('../src/app/api/tasks/brief-chat/store');
});

const read = (name: string) => JSON.parse(fs.readFileSync(path.join(tasksDir, name), 'utf8'));
const write = (name: string, value: unknown) => fs.writeFileSync(path.join(tasksDir, name), JSON.stringify(value));
type T = { id: string; text: string; notesMarkdown?: string; dueDate?: string; dueTimeStart?: string };
const open = (): T[] => read('have-to-do.json').tasks;
const record = (taskId: string, layer: Layer) => ({
  taskId, fingerprint: 'x', status: 'done', queuedAt: '2026-12-07T13:00:00.000Z', startedAt: '2026-12-07T13:00:00.000Z',
  finishedAt: '2026-12-07T13:15:58.086Z', error: null, failures: 0, layer, doneActions: [], promptVersion: 3, rank: 0,
});
const post = (route: { POST: (request: NextRequest) => Promise<Response> }, body: unknown) =>
  route.POST(new NextRequest('http://127.0.0.1/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
const get = async (route: { GET: (request: NextRequest) => Promise<Response> }, url: string) => (await route.GET(new NextRequest(`http://127.0.0.1${url}`))).json();

function seed(opts: { board?: Partial<T>; boardLayer?: Layer; plusLayer?: Layer; openclaw?: boolean } = {}): void {
  fs.rmSync(backend, { recursive: true, force: true });
  fs.rmSync(log, { force: true });
  fs.rmSync(stub, { force: true });
  if (opts.openclaw) fs.writeFileSync(stub, STUB);
  fs.mkdirSync(tasksDir, { recursive: true });
  write('have-to-do.json', { _comment: '', tasks: [{ id: 'other', text: '[Data Context] Final paper', dueDate: '2026-12-15' }, PLUS, { ...BOARD, ...opts.board }] });
  write('want-to-do.json', { _comment: '', tasks: [] });
  write('brief-agent.json', { _comment: '', schemaVersion: 1, records: {
    [PLUS.id]: record(PLUS.id, opts.plusLayer ?? PLUS_LAYER),
    [BOARD.id]: record(BOARD.id, opts.boardLayer ?? BOARD_LAYER),
  } });
}

test('the two Data Context tasks become one, with both Canvas lines, and it can be taken back for good', async () => {
  seed();
  const now = new Date();
  const made = await worker.foldSameWork({ now });
  assert.ok(made, 'the pair was folded');

  // One open task left: the older one, as neither has work of his own. Its notes start with both Canvas lines.
  const left = open();
  assert.deepEqual(left.map((t) => t.id), ['other', PLUS.id]);
  const merged = left[1]!;
  assert.deepEqual(merged.notesMarkdown!.split('\n').slice(0, 2), [PLUS_LINE, BOARD_LINE]);
  assert.deepEqual([merged.dueDate, merged.dueTimeStart], ['2026-12-11', '23:59']);
  // The other's id leads to it, in the merges and in the workspace he opens.
  assert.equal(read('merges.json').aliases[BOARD.id], PLUS.id);
  const seen = await get(workspace, `/api/tasks/workspace?id=${BOARD.id}`);
  assert.deepEqual([seen.success, seen.data.taskId], [true, PLUS.id]);
  // It is the Journal's fold, with the step that made the two one, and it is let go as merged (not lost).
  const kept = read('merges.json').records[0];
  assert.deepEqual([kept.by, kept.shared.href, kept.fromId, kept.intoId], ['rule', TALK, BOARD.id, PLUS.id]);
  assert.match(kept.note, /The Journal folded these two tasks into one by itself/);
  assert.match(kept.note, /Watch danah boyd/);
  assert.match(read('let-go.json').records[0].reason, /^Merged into “\[Data Context\] Plus 1” by the Journal/);

  // The merged task says first that the Journal folded the other in and why, and offers to take it back.
  const brief = await get(briefRoute, `/api/tasks/brief?id=${PLUS.id}`);
  const flag = brief.data.flags[0];
  assert.match(flag.text, /The Journal folded “\[Data Context\] Our final discussion board for the course” into this task by itself/);
  assert.deepEqual([flag.action.kind, flag.action.label, flag.action.mergeId], ['unmerge', 'Take it back', made.id]);
  // OpenClaw is not on this machine: nothing asked it, and the fold stands as the rule made it.
  assert.equal(fs.existsSync(log), false);

  // Taken back, as the flag does it: both tasks as they were.
  const undone = await (await post(mergeRoute, { action: 'undo', mergeId: flag.action.mergeId })).json();
  assert.equal(undone.success, true, JSON.stringify(undone));
  const back = Object.fromEntries(open().map((t) => [t.id, t]));
  assert.deepEqual([back[PLUS.id]!.text, back[PLUS.id]!.notesMarkdown], [PLUS.text, PLUS.notesMarkdown]);
  assert.deepEqual([back[BOARD.id]!.text, back[BOARD.id]!.notesMarkdown, back[BOARD.id]!.dueDate], [BOARD.text, BOARD.notesMarkdown, '2026-12-11']);
  assert.equal(read('merges.json').aliases[BOARD.id], undefined);
  assert.equal((await get(briefRoute, `/api/tasks/brief?id=${PLUS.id}`)).data.flags.some((f: { action?: { kind: string } }) => f.action?.kind === 'unmerge'), false);

  // Both are filled again with the same steps; the next pass leaves the pair he took apart as two.
  const fills = read('brief-agent.json');
  fills.records[PLUS.id] = record(PLUS.id, PLUS_LAYER);
  fills.records[BOARD.id] = record(BOARD.id, BOARD_LAYER);
  write('brief-agent.json', fills);
  assert.equal(await worker.foldSameWork(), null);
  assert.equal(await worker.foldSameWork({ only: BOARD.id }), null);
  assert.equal(open().length, 3);
});

test('tasks due at different times stay two', async () => {
  seed({ board: { dueDate: '2026-12-12' } });
  assert.equal(await worker.foldSameWork(), null);
  seed({ board: { dueTimeStart: '12:00' } });
  assert.equal(await worker.foldSameWork(), null);
  assert.equal(open().length, 3);
});

test('a course home or the module’s page in common is not the same work', async () => {
  const home = 'https://rutgers.instructure.com/courses/409081';
  const without = (layer: Layer, extra: { text: string; href: string }[]): Layer => ({
    ...layer, next: null, steps: [...layer.steps.filter((s) => s.href !== TALK), ...extra.map((s) => ({ ...s, src: 'canvas' }))],
  });
  seed({
    plusLayer: without(PLUS_LAYER, [{ text: 'Open the course', href: home }]),
    boardLayer: without(BOARD_LAYER, [{ text: 'Open the course', href: `${home}/` }, { text: 'Read the Monday page', href: MONDAY }]),
  });
  assert.equal(await worker.foldSameWork(), null);
  assert.equal(open().length, 3);
});

test('the same talk linked as youtu.be and as youtube.com/watch is the same step', async () => {
  const watch = 'https://www.youtube.com/watch?v=26EburMu1QQ&t=30s';
  seed({ boardLayer: { ...BOARD_LAYER, steps: BOARD_LAYER.steps.map((s) => (s.href === TALK ? { ...s, href: watch } : s)) } });
  assert.ok(await worker.foldSameWork({ only: BOARD.id }));
  assert.deepEqual(open().map((t) => t.id), ['other', PLUS.id]);
});

test('OpenClaw makes one task of the two, and the Canvas lines it leaves out are put back first', async () => {
  seed({ openclaw: true });
  fs.writeFileSync(path.join(root, 'answer.json'), JSON.stringify({
    title: '[Data Context] Watch the danah boyd talk, then post on the board and send the Plus 1',
    notesMarkdown: 'Watch the talk once, then hand in two things.\n\n- **Canvas:** [Our final discussion board for the course](https://rutgers.instructure.com/courses/409081/assignments/4637664)',
    blocks: [],
    summary: 'The Journal folded the two because both need the talk by Dec 11.',
  }));
  const made = await worker.foldSameWork();
  assert.ok(made);
  assert.ok(made.threadId, 'OpenClaw was asked');
  for (let i = 0; i < 200; i++) {
    const thread = chats.readChatThreads(PLUS.id).find((t) => t.id === made.threadId);
    if (thread && !thread.pendingSince) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  const call = JSON.parse(fs.readFileSync(log, 'utf8').trim().split('\n')[0]!);
  assert.match(call.message, /folded them by itself; Adamya did not ask/);
  assert.match(call.message, /ONE piece of work that hands in more than one thing/);
  assert.match(call.message, /Start it with the course label \[Data Context\]/);
  assert.ok(call.message.includes(`${PLUS_LINE}\n${BOARD_LINE}\nThen:`));
  const thread = chats.readChatThreads(PLUS.id).find((t) => t.id === made.threadId)!;
  assert.match(thread.title, /^The Journal folded “\[Data Context\] Our final discussion board for the course” into this task/);
  assert.equal(thread.messages.at(-1)!.text.startsWith('The Journal folded the two'), true);
  const merged = open().find((t) => t.id === PLUS.id)!;
  assert.equal(merged.text, '[Data Context] Watch the danah boyd talk, then post on the board and send the Plus 1');
  assert.equal(merged.notesMarkdown, `${PLUS_LINE}\n${BOARD_LINE}\n\nWatch the talk once, then hand in two things.`);
});
