import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Task } from '../src/lib/types';
import type { ActionCard } from '../src/lib/action-cards/types';

// The one-time move from action cards to far-side tasks (scripts/far-side.ts migrate-cards): the three kinds of card,
// a dry run, a second run, what `converted` means to the card store, and the session index following a converted
// card to its task. Temp data dir only.
const root = mkdtempSync(path.join(tmpdir(), 'agentic-journal-far-migrate-'));
const backend = path.join(root, 'backend');
const tasksDir = path.join(backend, 'tasks');
process.env.BACKEND_DATA_DIR = backend;
process.env.JOB_APPLICATION_JOBS_DIR = path.join(root, 'jobs');
process.env.OPENCLAW_CLI_PATH = path.join(root, 'missing-openclaw-cli.mjs');
process.env.OPENCLAW_COMPASS_DIR = path.join(root, 'no-compass');
process.env.BRIEF_AGENT_DISABLED = '1';
process.env.TASK_WORKER_DISABLED = '1';
process.env.FAR_RANK_DISABLED = '1';

let writer: typeof import('../src/lib/far-side/writer');
let store: typeof import('../src/lib/far-side/store');
let cards: typeof import('../src/lib/action-cards/store');
let today: typeof import('../src/app/api/tasks/today/today-store-utils');
let view: typeof import('../src/lib/session-index/view');

const noon = new Date(2026, 10, 30, 12, 0);
const later = new Date(2026, 11, 1, 9, 0);

const card = (key: string, over: Record<string, unknown> = {}) => ({
  key,
  source: 'tasks',
  evidence: [{ source: 'tasks', text: 'Sat on the horizon for 3 weeks.' }],
  kind: 'Start',
  short: key,
  title: `Card ${key}`,
  what: 'What it is.',
  why: { tone: 'park', label: 'Life', text: 'Why it matters.' },
  next: 'The first step',
  estimate: '≈ 1 h',
  bet: 'life',
  betLabel: 'Life',
  when: 'now',
  weight: 0.6,
  reasons: { agree: ['Yes'], dismiss: ['No', 'Not now'] },
  outcomes: [{ kind: 'task', label: 'Make it a task', detail: 'Wed Dec 2', due: '2026-12-02' }],
  ...over,
});

const list = (listType: 'have-to-do' | 'want-to-do'): Task[] => today.readGeneralTasks(listType).tasks;
const allTasks = () => [...list('have-to-do'), ...list('want-to-do')];
const byKey = (key: string) => cards.readCards().find((c) => c.key === key)!;

function seedTask(listType: 'have-to-do' | 'want-to-do', task: Task) {
  const data = today.readGeneralTasks(listType);
  data.tasks.push(task);
  today.writeGeneralTasks(data, listType);
}

/** The cards: one of each case, plus ones the move leaves alone. */
function seed() {
  seedTask('have-to-do', { id: '11111111-1111-4111-8111-111111111111', text: 'Write the Netic follow-up' });
  seedTask('want-to-do', { id: '22222222-2222-4222-8222-222222222222', text: 'Already OpenClaw\'s' });
  cards.upsertCard(card('jobs:acme-apply', { source: 'jobs', kind: 'Apply' }), noon);
  cards.upsertCard(card('jobs:beta-apply', { source: 'jobs', kind: ' apply ' }), noon);
  const snoozedApply = cards.upsertCard(card('jobs:gamma-apply', { source: 'jobs', kind: 'APPLY' }), noon);
  cards.decide({ id: snoozedApply.id, verdict: 'dismiss', reason: 'Not now', snooze: true }, noon);
  cards.upsertCard(card('jobs:netic-follow-up', {
    source: 'jobs', kind: 'Follow up',
    outcomes: [{ kind: 'hand', label: 'OpenClaw drafts it', taskId: '11111111-1111-4111-8111-111111111111' }],
  }), noon);
  cards.upsertCard(card('tasks:has-origin', {
    outcomes: [{ kind: 'hand', label: 'Hand it', taskId: '22222222-2222-4222-8222-222222222222' }],
  }), noon);
  store.mutateFarSide((d) => {
    d.origin['22222222-2222-4222-8222-222222222222'] = { by: 'openclaw', key: 'tasks:earlier', source: 'tasks', createdAt: '2026-11-01T00:00:00.000Z' };
  });
  cards.upsertCard(card('x:42:7', {
    source: 'x', kind: 'Apply', bookmarkKey: '42:7', evidence: [], title: `Try the ${'very '.repeat(25)}long thing`,
    post: { author: 'Ann', handle: 'ann', avatar: 'https://pbs.twimg.com/a.jpg', text: 'A post\nwith two lines', url: 'https://x.com/i/status/7', publishedAt: '2026-11-01T00:00:00Z' },
    outcomes: [{ kind: 'task', label: 'Make it a task', due: '2026-12-02', listType: 'have-to-do' }],
  }), noon);
  const snoozed = cards.upsertCard(card('jobs:stuck-captcha', {
    source: 'jobs', kind: 'Unblock', link: 'https://jobs.example.com/apply/9',
    outcomes: [{ kind: 'hand', label: 'Hand it', taskId: '99999999-9999-4999-8999-999999999999' }],   // a task that no longer exists
  }), noon);
  cards.decide({ id: snoozed.id, verdict: 'dismiss', reason: 'Not this week', snooze: true }, noon);
  cards.upsertCard(card('compass:cuda'), noon);
  // Left alone: answered, withdrawn and handed cards.
  const handed = cards.upsertCard(card('tasks:handed', { outcomes: [{ kind: 'hand', label: 'Hand it', taskId: '88888888-8888-4888-8888-888888888888' }] }), noon);
  cards.decide({ id: handed.id, verdict: 'agree', reason: 'Do it', outcome: 'hand', handedTaskId: '88888888-8888-4888-8888-888888888888' }, noon);
  const dismissed = cards.upsertCard(card('tasks:dismissed'), noon);
  cards.decide({ id: dismissed.id, verdict: 'dismiss', reason: 'Not useful' }, noon);
  cards.upsertCard(card('tasks:withdrawn'), noon);
  cards.withdraw('tasks:withdrawn', 'resolved', noon);
}

before(async () => {
  writer = await import('../src/lib/far-side/writer');
  store = await import('../src/lib/far-side/store');
  cards = await import('../src/lib/action-cards/store');
  today = await import('../src/app/api/tasks/today/today-store-utils');
  view = await import('../src/lib/session-index/view');
});

after(() => rmSync(root, { recursive: true, force: true }));

beforeEach(() => {
  rmSync(root, { recursive: true, force: true });
  mkdirSync(tasksDir, { recursive: true });
});

describe('migrate-cards', () => {
  test('a dry run reports every case and writes nothing', () => {
    seed();
    const cardsFile = path.join(backend, 'action-cards', 'cards.json');
    const before = { cards: readFileSync(cardsFile, 'utf8'), far: readFileSync(path.join(tasksDir, 'far-side.json'), 'utf8'), tasks: JSON.stringify(allTasks()) };
    const r = writer.migrateCards({ dryRun: true }, later);
    assert.equal(r.dryRun, true);
    assert.deepEqual(r.counts, { 'stays-in-jobs': 3, 'existing-task': 2, 'new-task': 3, skipped: 0, invalid: 0 });
    assert.deepEqual(Object.fromEntries(r.rows.map((x) => [x.key, x.action])), {
      'jobs:acme-apply': 'stays-in-jobs', 'jobs:beta-apply': 'stays-in-jobs', 'jobs:gamma-apply': 'stays-in-jobs',
      'jobs:netic-follow-up': 'existing-task', 'tasks:has-origin': 'existing-task',
      'x:42:7': 'new-task', 'jobs:stuck-captcha': 'new-task', 'compass:cuda': 'new-task',
    });
    assert.equal(readFileSync(cardsFile, 'utf8'), before.cards);
    assert.equal(readFileSync(path.join(tasksDir, 'far-side.json'), 'utf8'), before.far);
    assert.equal(JSON.stringify(allTasks()), before.tasks);
  });

  test('the three cases, then a second run does nothing', () => {
    seed();
    const r = writer.migrateCards({}, later);
    assert.equal(r.dryRun, false);
    assert.deepEqual(r.counts, { 'stays-in-jobs': 3, 'existing-task': 2, 'new-task': 3, skipped: 0, invalid: 0 });
    const at = later.toISOString();

    // (a) Apply cards from Jobs: closed, no task.
    for (const key of ['jobs:acme-apply', 'jobs:beta-apply', 'jobs:gamma-apply']) {
      assert.equal(byKey(key).status, 'converted');
      assert.deepEqual(byKey(key).converted, { at, note: 'stays on the Jobs board' });
    }

    // (b) A card naming an open task: closed onto it. A task with no origin becomes OpenClaw's, already approved; one
    // with an origin keeps it.
    const netic = '11111111-1111-4111-8111-111111111111';
    assert.deepEqual(byKey('jobs:netic-follow-up').converted, { at, taskId: netic });
    const d = store.readFarSide();
    assert.deepEqual(d.origin[netic], {
      by: 'openclaw', key: 'jobs:netic-follow-up', source: 'jobs', cardId: byKey('jobs:netic-follow-up').id, createdAt: at, approvedAt: at,
    });
    assert.equal(d.origin['22222222-2222-4222-8222-222222222222'].key, 'tasks:earlier');
    assert.equal(d.origin['22222222-2222-4222-8222-222222222222'].approvedAt, undefined);
    assert.equal(byKey('tasks:has-origin').converted?.taskId, '22222222-2222-4222-8222-222222222222');

    // (c) Every other card is a new task OpenClaw wrote, not approved, with no due date.
    const made = (key: string) => {
      const c = byKey(key);
      assert.equal(c.status, 'converted');
      const task = allTasks().find((t) => t.id === c.converted?.taskId)!;
      assert.ok(task, `${key} made a task`);
      return { c, task, origin: d.origin[task.id], listType: list('have-to-do').some((t) => t.id === task.id) ? 'have-to-do' : 'want-to-do' };
    };
    const post = made('x:42:7');
    assert.equal(post.listType, 'have-to-do', 'the task outcome\'s list');
    assert.equal(post.task.dueDate, undefined);
    assert.equal(post.task.text.length, 140);
    assert.ok(post.task.text.endsWith('…'));
    assert.deepEqual(post.origin, {
      by: 'openclaw', key: 'x:42:7', source: 'x', post: { author: 'Ann', handle: 'ann', text: 'A post\nwith two lines', url: 'https://x.com/i/status/7' },
      cardId: post.c.id, createdAt: at,
    });
    assert.match(post.task.notesMarkdown!, /^From OpenClaw · Saved on X\n\n\*\*What it is:\*\* What it is\.\n\n\*\*Why:\*\* Why it matters\.\n\n\*\*Next step:\*\* The first step \(≈ 1 h\)\n\n> A post\n> with two lines\n> — Ann \(@ann\) · https:\/\/x\.com\/i\/status\/7\n/);
    const stuck = made('jobs:stuck-captcha');
    assert.equal(stuck.listType, 'have-to-do', 'a jobs card with no task outcome');
    assert.equal(stuck.origin.link, 'https://jobs.example.com/apply/9');
    assert.match(stuck.task.notesMarkdown!, /\*\*Link:\*\* https:\/\/jobs\.example\.com\/apply\/9/);
    const cuda = made('compass:cuda');
    assert.equal(cuda.listType, 'want-to-do');
    assert.match(cuda.task.notesMarkdown!, /\*\*What it read:\*\*\n- Sat on the horizon for 3 weeks\./);
    assert.equal(cuda.task.dueDate, undefined);

    // Left alone.
    assert.equal(byKey('tasks:handed').status, 'handed');
    assert.equal(byKey('tasks:dismissed').status, 'dismissed');
    assert.equal(byKey('tasks:withdrawn').status, 'withdrawn');

    // Five tasks were there or made: 2 seeded + 3 new.
    assert.equal(allTasks().length, 5);
    const again = writer.migrateCards({}, later);
    assert.equal(again.cards, 0);
    assert.deepEqual(again.counts, { 'stays-in-jobs': 0, 'existing-task': 0, 'new-task': 0, skipped: 0, invalid: 0 });
    assert.equal(allTasks().length, 5);

    // What OpenClaw writes next with a converted card's key updates its task, or is skipped for an Apply card.
    const [u, s] = writer.addOpenClawTasks([
      { key: 'compass:cuda', source: 'compass', title: 'x', what: 'w', why: 'y', next: 'n' },
      { key: 'jobs:acme-apply', source: 'jobs', title: 'Apply to Acme', what: 'w', why: 'y', next: 'n' },
    ], later);
    assert.deepEqual([u.action, u.taskId], ['updated', cuda.task.id]);
    assert.equal(s.action, 'skipped');
    assert.match(s.reason!, /stays on the Jobs board/);
  });

  test('a run cut short is finished by the next one without a second task', () => {
    cards.upsertCard(card('compass:cuda'), noon);
    // The task was made, and the run died before the card was closed.
    const [first] = writer.addOpenClawTasks([writer.cardTaskInput(byKey('compass:cuda'))], noon);
    const r = writer.migrateCards({}, later);
    assert.deepEqual(r.rows.map((x) => [x.action, x.taskId]), [['existing-task', first.taskId]]);
    assert.equal(allTasks().length, 1);
    assert.equal(byKey('compass:cuda').converted?.taskId, first.taskId);
    assert.equal(store.readFarSide().origin[first.taskId!].cardId, byKey('compass:cuda').id);
  });
});

describe('converted cards in the card store', () => {
  test('not shown, not answers, not reopened by upsert, nothing to undo or withdraw', () => {
    const c = cards.upsertCard(card('tasks:a'), noon);
    cards.decide({ id: c.id, verdict: 'dismiss', reason: 'Not now', snooze: true }, noon);
    assert.equal(cards.answers().length, 1);
    const converted = cards.convert(c.id, { taskId: 't-1' }, later);
    assert.equal(converted.status, 'converted');
    assert.deepEqual(converted.converted, { at: later.toISOString(), taskId: 't-1' });
    assert.equal(cards.convert(c.id, { taskId: 't-2' }, later).converted?.taskId, 't-1', 'converting again changes nothing');
    assert.deepEqual(cards.farSideView(new Date(2027, 0, 1)).cards, [], 'not even when its snooze runs out');
    assert.deepEqual(cards.answers(), []);
    const updated: ActionCard = cards.upsertCard(card('tasks:a', { short: 'reworded' }), later);
    assert.equal(updated.status, 'converted');
    assert.equal(updated.converted?.taskId, 't-1');
    assert.equal(cards.validateCards([card('tasks:a')])[0].action, 'keep-answered');
    assert.throws(() => cards.undo(c.id, later), /became a task/);
    assert.equal(cards.withdraw('tasks:a', 'resolved', later).status, 'converted');
    assert.throws(() => cards.decide({ id: c.id, verdict: 'dismiss', reason: 'x' }, later), /already has an answer/);
    // Only open and snoozed cards are converted.
    const d = cards.upsertCard(card('tasks:b'), noon);
    cards.decide({ id: d.id, verdict: 'dismiss', reason: 'No' }, noon);
    assert.throws(() => cards.convert(d.id, { note: 'x' }, later), /Only an open or snoozed card/);
  });

  test('the session index follows a converted card to its task', () => {
    const c = cards.upsertCard(card('tasks:a'), noon);
    cards.convert(c.id, { taskId: '33333333-3333-4333-8333-333333333333' }, later);
    const s = cards.upsertCard(card('jobs:apply', { source: 'jobs', kind: 'Apply' }), noon);
    cards.convert(s.id, { note: 'stays on the Jobs board' }, later);
    const { ids, cardTask } = view.journalIds();
    assert.ok(ids.has(c.id));
    assert.equal(cardTask.get(c.id), '33333333-3333-4333-8333-333333333333');
    assert.equal(cardTask.has(s.id), false);
    assert.equal(existsSync(path.join(backend, 'session-index')), false, 'reading ids opens no index');
  });
});
